const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const pool = require("./db");
const { estimateFinalScore, estimateFinalScoreDetails } = require("./finalScoreRules");
const {
  isValidEmail,
  sendHighRiskAlert,
  fetchHighRiskCoursesForStudent,
  fetchStudentById,
  getLastAlertSentAt
} = require("./emailService");
const { hashPassword, verifyPassword, signToken, requireAuth } = require("./auth");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const ML_SERVICE_URL = process.env.ML_SERVICE_URL;
const clientDistPath = path.join(__dirname, "..", "..", "client", "dist");
const hasClientBuild = fs.existsSync(path.join(clientDistPath, "index.html"));

app.use(cors());
app.use(express.json());

// --- Authentication gate -------------------------------------------------
// Every /api route requires a valid session except the login endpoint itself.
const PUBLIC_API_PATHS = new Set(["/auth/login", "/auth/lecturer/set-password"]);

app.use("/api", (req, res, next) => {
  if (req.method === "OPTIONS") return next();
  if (PUBLIC_API_PATHS.has(req.path)) return next();
  return requireAuth(req, res, next);
});

// Paths a lecturer may write to. Course-ownership (the lecturer may only touch
// courses they teach) is enforced inside each handler via assertLecturerOwnsCourse.
function isLecturerWritablePath(path) {
  return (
    path === "/performance" ||
    /^\/performance\/\d+$/.test(path) ||
    path === "/performance/check-bulk-score" ||
    path === "/performance/bulk-score" ||
    /^\/predictions\/\d+$/.test(path)
  );
}

// Role-based authorization (defense-in-depth; the client also routes by role):
//   admin    — full access
//   lecturer — read everything; write only performance/predictions for own courses
//   student  — read-only, scoped to their own record plus shared reference lists
app.use("/api", (req, res, next) => {
  if (PUBLIC_API_PATHS.has(req.path)) return next();
  if (req.path === "/auth/me" || req.path === "/auth/logout") return next();
  if (!req.user) return next();

  if (req.user.role === "admin") return next();

  if (req.user.role === "lecturer") {
    if (req.method === "GET") return next(); // may view students, scores, courses, etc.
    if (isLecturerWritablePath(req.path)) return next(); // ownership checked in handler
    return res.status(403).json({
      message:
        "Lecturers can view data and manage scores for their own courses, but cannot perform this action."
    });
  }

  if (req.user.role === "student") {
    if (req.method !== "GET") {
      return res.status(403).json({ message: "Students have read-only access." });
    }
    const studentId = String(req.user.student_id ?? "");
    const ownRecord = studentId && new RegExp(`^/students/${studentId}(?:/|$)`).test(req.path);
    if (ownRecord || req.path === "/courses" || req.path === "/terms") {
      return next();
    }
    return res.status(403).json({ message: "You can only view your own student record." });
  }

  return res.status(403).json({ message: "Your account role has no access." });
});

// Course-ownership guard for lecturers. Returns true (and sends a 403) when the
// signed-in lecturer does NOT teach the given course; returns false otherwise.
// For admins (or any non-lecturer) it is a no-op that allows the action.
async function assertLecturerOwnsCourse(req, res, courseId) {
  if (!req.user || req.user.role !== "lecturer") return false;
  if (!req.user.lecturer_id) {
    res.status(403).json({ message: "Your account is not linked to a lecturer profile." });
    return true;
  }
  const [rows] = await pool.execute(
    "SELECT 1 FROM lecturer_courses WHERE lecturer_id = ? AND course_id = ? LIMIT 1",
    [req.user.lecturer_id, courseId]
  );
  if (!rows[0]) {
    res.status(403).json({ message: "You can only manage scores for courses you teach." });
    return true;
  }
  return false;
}

// --- Authentication endpoints --------------------------------------------
// Builds the safe, client-facing user object (never includes the password hash)
// and enriches it with a display name from the linked admin/student row.
async function loadUserProfile(userRow) {
  const profile = {
    user_id: userRow.user_id,
    email: userRow.email,
    role: userRow.role,
    student_id: userRow.student_id ?? null,
    lecturer_id: userRow.lecturer_id ?? null,
    name: userRow.email
  };

  try {
    if ((userRow.role === "admin" || userRow.role === "lecturer") && userRow.lecturer_id) {
      const [rows] = await pool.execute(
        "SELECT first_name, last_name, department FROM lecturers WHERE lecturer_id = ?",
        [userRow.lecturer_id]
      );
      if (rows[0]) {
        profile.name = `${rows[0].first_name} ${rows[0].last_name}`.trim() || userRow.email;
        profile.department = rows[0].department || null;
      }
    } else if (userRow.role === "student" && userRow.student_id) {
      const [rows] = await pool.execute(
        "SELECT first_name, last_name, grade_level FROM students WHERE student_id = ?",
        [userRow.student_id]
      );
      if (rows[0]) {
        profile.name = `${rows[0].first_name} ${rows[0].last_name}`.trim() || userRow.email;
        profile.grade_level = rows[0].grade_level || null;
      }
    }
  } catch (_error) {
    // Non-fatal: fall back to the email as the display name.
  }

  return profile;
}

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};

  if (isMissing(email) || isMissing(password)) {
    return res.status(400).json({ message: "Email and password are required." });
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  try {
    const [rows] = await pool.execute(
      `SELECT user_id, email, password_hash, role, student_id, lecturer_id, is_active
         FROM users WHERE email = ? LIMIT 1`,
      [normalizedEmail]
    );

    const userRow = rows[0];
    // One generic message so we never reveal which emails are registered.
    const rejectInvalid = () => res.status(401).json({ message: "Invalid email or password." });

    if (!userRow) {
      return rejectInvalid();
    }

    const passwordOk = await verifyPassword(password, userRow.password_hash);
    if (!passwordOk) {
      return rejectInvalid();
    }

    if (!userRow.is_active) {
      return res
        .status(403)
        .json({ message: "This account is deactivated. Please contact an administrator." });
    }

    await pool.execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE user_id = ?", [
      userRow.user_id
    ]);

    const token = signToken(userRow);
    const user = await loadUserProfile(userRow);

    return res.json({ token, user });
  } catch (error) {
    return res.status(500).json({ message: "Login failed.", error: error.message });
  }
});

app.get("/api/auth/me", async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT user_id, email, role, student_id, lecturer_id, is_active
         FROM users WHERE user_id = ? LIMIT 1`,
      [req.user.sub]
    );

    const userRow = rows[0];
    if (!userRow || !userRow.is_active) {
      return res.status(401).json({ message: "Session is no longer valid." });
    }

    const user = await loadUserProfile(userRow);
    return res.json({ user });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load session.", error: error.message });
  }
});

app.post("/api/auth/logout", (_req, res) => {
  // Tokens are stateless; the client simply discards it. This endpoint exists
  // for client symmetry and as a hook for future server-side revocation.
  return res.json({ message: "Logged out." });
});

// Public: a lecturer activates their account by setting a password on first sign-in.
// Allowed only when a lecturer account exists for the email and has no password yet
// (the admin created the lecturer, which provisioned a pending account).
app.post("/api/auth/lecturer/set-password", async (req, res) => {
  const { email, password } = req.body || {};

  if (isMissing(email) || isMissing(password)) {
    return res.status(400).json({ message: "Email and a new password are required." });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ message: "Password must be at least 8 characters." });
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  try {
    const [rows] = await pool.execute(
      "SELECT user_id, password_hash, is_active FROM users WHERE email = ? AND role = 'lecturer' LIMIT 1",
      [normalizedEmail]
    );
    const user = rows[0];

    if (!user) {
      return res
        .status(404)
        .json({ message: "No lecturer account found for this email. Ask your admin to add you first." });
    }
    if (user.password_hash) {
      return res
        .status(409)
        .json({ message: "Your password is already set. Please sign in instead." });
    }
    if (!user.is_active) {
      return res
        .status(403)
        .json({ message: "This account is deactivated. Please contact an administrator." });
    }

    const passwordHash = await hashPassword(password);
    await pool.execute("UPDATE users SET password_hash = ? WHERE user_id = ?", [
      passwordHash,
      user.user_id
    ]);

    return res.json({ message: "Password set. You can now sign in." });
  } catch (error) {
    return res.status(500).json({ message: "Failed to set password.", error: error.message });
  }
});

function isMissing(value) {
  return value === undefined || value === null || value === "";
}

function validateRequiredFields(body, fields) {
  const missingFields = fields.filter((field) => isMissing(body[field]));
  return {
    isValid: missingFields.length === 0,
    missingFields
  };
}

function toNumber(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeRiskProbability(rawProbability) {
  return Number(clamp(Number(rawProbability), 0, 1).toFixed(4));
}

function normalizePredictedFinalScore(rawScore) {
  const parsedScore = Number(rawScore);

  if (!Number.isFinite(parsedScore)) {
    return null;
  }

  return Number(clamp(parsedScore, 0, 100).toFixed(2));
}

function normalizeModelVersion(rawValue, fallback = "unknown-model") {
  const candidate = String(rawValue ?? fallback).trim() || fallback;
  return candidate.slice(0, 50);
}

function deriveRiskFromPredictedFinalScore(rawScore) {
  const predictedFinalScore = normalizePredictedFinalScore(rawScore) ?? 0;
  let predictedRiskLabel = "Low";
  let riskProbability = 0.12;

  if (predictedFinalScore < 50) {
    predictedRiskLabel = "High";
    riskProbability = 0.7 + ((50 - predictedFinalScore) / 50) * 0.3;
  } else if (predictedFinalScore < 69) {
    predictedRiskLabel = "Medium";
    riskProbability = 0.35 + ((69 - predictedFinalScore) / 19) * 0.34;
  } else {
    predictedRiskLabel = "Low";
    riskProbability = 0.05 + ((100 - predictedFinalScore) / 31) * 0.29;
  }

  return {
    predicted_risk_label: predictedRiskLabel,
    risk_probability: normalizeRiskProbability(riskProbability),
    at_risk_prediction: predictedFinalScore < 69
  };
}

function buildPredictionFromScores(performance) {
  const attendancePct = Number(performance.attendance_pct);
  const midtermScore = Number(performance.midterm_score);
  const finalScoreDetails = estimateFinalScoreDetails(performance);
  const anomalyFlag = attendancePct < 50 || midtermScore < 35;
  const derivedRisk = deriveRiskFromPredictedFinalScore(finalScoreDetails.predicted_final_score);

  return {
    predicted_final_score: finalScoreDetails.predicted_final_score,
    predicted_risk_label: derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction: derivedRisk.at_risk_prediction,
    anomaly_flag: anomalyFlag,
    explanation:
      "Risk generated from calibrated local fallback rules because the ML service was unavailable. " +
      finalScoreDetails.explanation,
    model_version: normalizeModelVersion("local-fallback-v3")
  };
}

function normalizePredictionResponse(data, performance) {
  if (!data || typeof data !== "object") {
    return null;
  }

  const finalScoreDetails = estimateFinalScoreDetails(performance);
  const rawPredictedFinalScore =
    data.predicted_final_score ??
    data.estimated_final_score ??
    data.final_score ??
    data.predicted_score ??
    null;
  const anomalyFlag = data.anomaly_flag ?? data.anomaly ?? false;
  const explanation = data.explanation ?? data.reason ?? finalScoreDetails.explanation;
  const modelVersion = normalizeModelVersion(
    data.model_version ?? data.model ?? "final-score-risk-v1"
  );
  const predictedFinalScore =
    rawPredictedFinalScore === null || rawPredictedFinalScore === undefined
      ? finalScoreDetails.predicted_final_score
      : normalizePredictedFinalScore(rawPredictedFinalScore);
  const derivedRisk = deriveRiskFromPredictedFinalScore(predictedFinalScore);

  return {
    predicted_final_score: predictedFinalScore,
    predicted_risk_label: derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction: derivedRisk.at_risk_prediction,
    anomaly_flag: Boolean(anomalyFlag),
    explanation,
    model_version: modelVersion
  };
}

async function fetchPerformanceById(performanceId) {
  const [rows] = await pool.execute(
    `
      SELECT
        p.*,
        e.student_id,
        e.course_id,
        e.term_id,
        e.slot_no,
        e.enrollment_status,
        s.admission_no,
        s.first_name,
        s.last_name,
        s.grade_level,
        s.section,
        c.course_code,
        c.course_name,
        t.academic_year,
        t.term_name,
        pr.prediction_id,
        pr.predicted_final_score,
        pr.predicted_risk_label,
        pr.risk_probability,
        pr.anomaly_flag,
        pr.explanation,
        pr.model_version,
        pr.predicted_at
      FROM student_course_performance p
      INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
      INNER JOIN students s ON e.student_id = s.student_id
      INNER JOIN courses c ON e.course_id = c.course_id
      INNER JOIN academic_terms t ON e.term_id = t.term_id
      LEFT JOIN predictions pr ON pr.performance_id = p.performance_id
      WHERE p.performance_id = ?
    `,
    [performanceId]
  );

  return rows[0] || null;
}

async function fetchStudentPerformanceRows(studentId) {
  const [rows] = await pool.execute(
    `
      SELECT
        p.*,
        e.student_id,
        e.course_id,
        e.term_id,
        e.slot_no,
        e.enrollment_status,
        c.course_code,
        c.course_name,
        t.academic_year,
        t.term_name,
        pr.prediction_id,
        pr.predicted_final_score,
        pr.predicted_risk_label,
        pr.risk_probability,
        pr.anomaly_flag,
        pr.explanation,
        pr.model_version,
        pr.predicted_at
      FROM student_course_performance p
      INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
      INNER JOIN courses c ON e.course_id = c.course_id
      INNER JOIN academic_terms t ON e.term_id = t.term_id
      LEFT JOIN predictions pr ON pr.performance_id = p.performance_id
      WHERE e.student_id = ?
      ORDER BY p.created_at DESC, p.performance_id DESC
    `,
    [studentId]
  );

  return rows;
}

async function fetchAllPerformanceRows() {
  const [rows] = await pool.execute(
    `
      SELECT
        p.*,
        e.student_id,
        e.course_id,
        e.term_id,
        e.slot_no,
        s.admission_no,
        CONCAT(s.first_name, ' ', s.last_name) AS student_name,
        c.course_code,
        c.course_name,
        t.academic_year,
        t.term_name,
        pr.prediction_id,
        pr.predicted_final_score,
        pr.predicted_risk_label,
        pr.risk_probability,
        pr.anomaly_flag,
        pr.explanation,
        pr.model_version,
        pr.predicted_at
      FROM student_course_performance p
      INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
      INNER JOIN students s ON e.student_id = s.student_id
      INNER JOIN courses c ON e.course_id = c.course_id
      INNER JOIN academic_terms t ON e.term_id = t.term_id
      LEFT JOIN predictions pr ON pr.performance_id = p.performance_id
      ORDER BY p.created_at DESC, p.performance_id DESC
    `
  );

  return rows;
}

async function requestPredictionForPerformance(performance) {
  const mlPayload = {
    performance_id: performance.performance_id,
    enrollment_id: performance.enrollment_id,
    student_id: performance.student_id,
    course_id: performance.course_id,
    term_id: performance.term_id,
    assignments_avg: Number(performance.assignments_avg),
    quizzes_avg: Number(performance.quizzes_avg),
    attendance_pct: Number(performance.attendance_pct),
    midterm_score: Number(performance.midterm_score),
    study_hours_per_week: Number(performance.study_hours_per_week)
  };

  if (ML_SERVICE_URL) {
    try {
      const response = await axios.post(`${ML_SERVICE_URL}/predict`, mlPayload, {
        timeout: 10000
      });
      const normalizedPrediction = normalizePredictionResponse(response.data, performance);
      if (normalizedPrediction) {
        return normalizedPrediction;
      }
    } catch (_error) {
      // Fall back to local rules when the ML service is unavailable or malformed.
    }
  }

  return buildPredictionFromScores(performance);
}

async function savePrediction(performanceId, prediction) {
  const [[existing]] = await pool.execute(
    "SELECT predicted_risk_label FROM predictions WHERE performance_id = ?",
    [performanceId]
  );
  const previousLabel = existing ? String(existing.predicted_risk_label).toLowerCase() : null;

  await pool.execute(
    `
      INSERT INTO predictions
        (
          performance_id,
          predicted_final_score,
          predicted_risk_label,
          risk_probability,
          anomaly_flag,
          explanation,
          model_version
        )
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        predicted_final_score = VALUES(predicted_final_score),
        predicted_risk_label = VALUES(predicted_risk_label),
        risk_probability = VALUES(risk_probability),
        anomaly_flag = VALUES(anomaly_flag),
        explanation = VALUES(explanation),
        model_version = VALUES(model_version),
        predicted_at = CURRENT_TIMESTAMP
    `,
    [
      performanceId,
      prediction.predicted_final_score,
      prediction.predicted_risk_label,
      prediction.risk_probability,
      prediction.anomaly_flag,
      prediction.explanation,
      prediction.model_version
    ]
  );

  const newLabel = String(prediction.predicted_risk_label).toLowerCase();
  if (newLabel === "high" && previousLabel !== "high") {
    triggerHighRiskAlert(performanceId).catch(() => {});
  }
}

async function triggerHighRiskAlert(performanceId) {
  const [rows] = await pool.execute(
    `SELECT s.student_id
     FROM student_course_performance p
     INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
     INNER JOIN students s ON e.student_id = s.student_id
     WHERE p.performance_id = ?`,
    [performanceId]
  );

  const studentId = rows[0]?.student_id;
  if (!studentId) return;

  const student = await fetchStudentById(studentId);
  if (!student || !isValidEmail(student.email)) return;

  const highRiskCourses = await fetchHighRiskCoursesForStudent(studentId);
  if (highRiskCourses.length === 0) return;

  await sendHighRiskAlert({ student, highRiskCourses, performanceId });
}

async function ensurePredictedFinalScoreColumn() {
  const [rows] = await pool.execute(
    `
      SELECT COUNT(*) AS column_count
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'predictions'
        AND COLUMN_NAME = 'predicted_final_score'
    `
  );

  if (Number(rows[0]?.column_count) > 0) {
    return;
  }

  await pool.execute(
    `
      ALTER TABLE predictions
      ADD COLUMN predicted_final_score DECIMAL(5,2) NULL AFTER performance_id
    `
  );
}

async function ensurePredictionForPerformance(performance) {
  if (!performance) {
    return performance;
  }

  if (
    performance.prediction_id &&
    performance.predicted_final_score !== null &&
    performance.predicted_final_score !== undefined
  ) {
    return performance;
  }

  const prediction = await requestPredictionForPerformance(performance);
  await savePrediction(performance.performance_id, prediction);

  return fetchPerformanceById(performance.performance_id);
}

async function ensurePredictionsForPerformanceRows(rows, refetchRows) {
  const rowsMissingPredictions = rows.filter(
    (row) => !row.prediction_id || row.predicted_final_score === null || row.predicted_final_score === undefined
  );

  if (!rowsMissingPredictions.length) {
    return rows;
  }

  await Promise.all(
    rowsMissingPredictions.map(async (row) => {
      const prediction = await requestPredictionForPerformance(row);
      await savePrediction(row.performance_id, prediction);
    })
  );

  return refetchRows();
}

app.get("/api/students", async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      "SELECT * FROM students ORDER BY created_at DESC, student_id DESC"
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch students", error: error.message });
  }
});

app.get("/api/students/:studentId", async (req, res) => {
  const studentId = Number(req.params.studentId);

  if (!Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ message: "studentId must be a valid positive integer" });
  }

  try {
    const [rows] = await pool.execute("SELECT * FROM students WHERE student_id = ?", [studentId]);

    if (!rows[0]) {
      return res.status(404).json({ message: "Student not found" });
    }

    res.json(rows[0]);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch student", error: error.message });
  }
});

app.get("/api/students/:studentId/enrollments", async (req, res) => {
  const studentId = Number(req.params.studentId);

  if (!Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ message: "studentId must be a valid positive integer" });
  }

  try {
    const [rows] = await pool.execute(
      `
        SELECT
          e.*,
          c.course_code,
          c.course_name,
          t.academic_year,
          t.term_name,
          p.performance_id
        FROM enrollments e
        INNER JOIN courses c ON e.course_id = c.course_id
        INNER JOIN academic_terms t ON e.term_id = t.term_id
        LEFT JOIN student_course_performance p ON e.enrollment_id = p.enrollment_id
        WHERE e.student_id = ?
        ORDER BY e.enrollment_date DESC, e.enrollment_id DESC
      `,
      [studentId]
    );

    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch student enrollments", error: error.message });
  }
});

app.get("/api/students/:studentId/performance", async (req, res) => {
  const studentId = Number(req.params.studentId);

  if (!Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ message: "studentId must be a valid positive integer" });
  }

  try {
    const rows = await fetchStudentPerformanceRows(studentId);
    const rowsWithPredictions = await ensurePredictionsForPerformanceRows(rows, () =>
      fetchStudentPerformanceRows(studentId)
    );

    res.json(rowsWithPredictions);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch student performance", error: error.message });
  }
});

app.post("/api/students", async (req, res) => {
  const required = ["admission_no", "first_name", "last_name", "grade_level"];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required student fields",
      missingFields: validation.missingFields
    });
  }

  const {
    admission_no,
    first_name,
    last_name,
    gender = null,
    date_of_birth = null,
    grade_level,
    section = null,
    email = null,
    status = "Active"
  } = req.body;

  const normalizedEmail = email ? String(email).trim() : null;
  if (normalizedEmail && !isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: "email must be a valid email address" });
  }

  try {
    const [result] = await pool.execute(
      `
        INSERT INTO students
          (admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, email, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, normalizedEmail, status]
    );

    const [rows] = await pool.execute("SELECT * FROM students WHERE student_id = ?", [
      result.insertId
    ]);

    res.status(201).json(rows[0]);
  } catch (error) {
    const statusCode = error.code === "ER_DUP_ENTRY" ? 409 : 500;
    res.status(statusCode).json({
      message: "Failed to create student",
      error: error.message
    });
  }
});

app.post("/api/students/check-admission-nos", async (req, res) => {
  const { admissionNos } = req.body;

  if (!Array.isArray(admissionNos) || admissionNos.length === 0) {
    return res.json({ existing: [] });
  }

  const capped = admissionNos.slice(0, 500);
  const placeholders = capped.map(() => "?").join(", ");

  try {
    const [rows] = await pool.execute(
      `SELECT admission_no FROM students WHERE admission_no IN (${placeholders})`,
      capped
    );
    res.json({ existing: rows.map((r) => r.admission_no) });
  } catch (error) {
    res.status(500).json({ message: "Failed to check admission numbers", error: error.message });
  }
});

app.post("/api/students/bulk", async (req, res) => {
  const { students } = req.body;

  if (!Array.isArray(students) || students.length === 0) {
    return res.status(400).json({ message: "students must be a non-empty array" });
  }

  if (students.length > 500) {
    return res.status(400).json({ message: "Maximum 500 students per batch" });
  }

  const inserted = [];
  const failed = [];

  for (const [index, student] of students.entries()) {
    const {
      admission_no,
      first_name,
      last_name,
      gender = null,
      date_of_birth = null,
      grade_level,
      section = null,
      email = null,
      status = "Active"
    } = student;

    const required = ["admission_no", "first_name", "last_name", "grade_level"];
    const missing = required.filter((f) => isMissing(student[f]));

    if (missing.length > 0) {
      failed.push({
        rowIndex: index,
        admission_no: admission_no || "",
        first_name: first_name || "",
        last_name: last_name || "",
        reason: `Missing required fields: ${missing.join(", ")}`
      });
      continue;
    }

    const normalizedEmail = email ? String(email).trim() : null;
    if (normalizedEmail && !isValidEmail(normalizedEmail)) {
      failed.push({
        rowIndex: index,
        admission_no,
        first_name,
        last_name,
        reason: `Email "${normalizedEmail}" is not a valid email address`
      });
      continue;
    }

    try {
      const [result] = await pool.execute(
        `INSERT INTO students
          (admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, email, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, normalizedEmail, status]
      );

      const [rows] = await pool.execute("SELECT * FROM students WHERE student_id = ?", [
        result.insertId
      ]);

      inserted.push({ rowIndex: index, student: rows[0] });
    } catch (error) {
      const reason =
        error.code === "ER_DUP_ENTRY"
          ? `Admission No "${admission_no}" already exists in the database`
          : error.message;
      failed.push({ rowIndex: index, admission_no, first_name, last_name, reason });
    }
  }

  res.status(207).json({ inserted, failed });
});

app.get("/api/courses", async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      "SELECT * FROM courses ORDER BY created_at DESC, course_id DESC"
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch courses", error: error.message });
  }
});

app.get("/api/terms", async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      `
        SELECT *
        FROM academic_terms
        ORDER BY academic_year DESC, term_name ASC, term_id DESC
      `
    );
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch academic terms", error: error.message });
  }
});

app.post("/api/terms", async (req, res) => {
  const required = ["academic_year", "term_name"];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required academic term fields",
      missingFields: validation.missingFields
    });
  }

  const {
    academic_year,
    term_name,
    start_date = null,
    end_date = null
  } = req.body;

  try {
    const [result] = await pool.execute(
      `
        INSERT INTO academic_terms (academic_year, term_name, start_date, end_date)
        VALUES (?, ?, ?, ?)
      `,
      [academic_year, term_name, start_date, end_date]
    );

    const [rows] = await pool.execute("SELECT * FROM academic_terms WHERE term_id = ?", [
      result.insertId
    ]);

    res.status(201).json(rows[0]);
  } catch (error) {
    res.status(500).json({
      message: "Failed to create academic term",
      error: error.message
    });
  }
});

app.post("/api/courses", async (req, res) => {
  const required = ["course_code", "course_name"];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required course fields",
      missingFields: validation.missingFields
    });
  }

  const {
    course_code,
    course_name,
    description = null,
    credit_hours = null,
    status = "Active"
  } = req.body;

  const normalizedCreditHours = toNumber(credit_hours);
  if (Number.isNaN(normalizedCreditHours)) {
    return res.status(400).json({ message: "credit_hours must be a valid number" });
  }

  try {
    const [result] = await pool.execute(
      `
        INSERT INTO courses (course_code, course_name, description, credit_hours, status)
        VALUES (?, ?, ?, ?, ?)
      `,
      [course_code, course_name, description, normalizedCreditHours, status]
    );

    const [rows] = await pool.execute("SELECT * FROM courses WHERE course_id = ?", [
      result.insertId
    ]);

    res.status(201).json(rows[0]);
  } catch (error) {
    const statusCode = error.code === "ER_DUP_ENTRY" ? 409 : 500;
    res.status(statusCode).json({
      message: "Failed to create course",
      error: error.message
    });
  }
});

// --- Lecturers (teaching staff) -------------------------------------------
// Admin-only by virtue of the role gate above: students are never allowed on
// /api/lecturers. A lecturer can be assigned many courses (many-to-many via
// the lecturer_courses table).
const LECTURER_STATUSES = new Set(["Active", "Inactive"]);

// Turns a raw course_ids payload into a clean, deduped list of positive ints.
function normalizeCourseIds(rawCourseIds) {
  if (!Array.isArray(rawCourseIds)) return [];
  const seen = new Set();
  for (const value of rawCourseIds) {
    const id = Number(value);
    if (Number.isInteger(id) && id > 0) seen.add(id);
  }
  return [...seen];
}

// Loads the courses currently assigned to a single lecturer.
async function fetchCoursesForLecturer(lecturerId) {
  const [rows] = await pool.execute(
    `SELECT c.course_id, c.course_code, c.course_name, c.status
       FROM lecturer_courses lc
       JOIN courses c ON c.course_id = lc.course_id
      WHERE lc.lecturer_id = ?
      ORDER BY c.course_code ASC`,
    [lecturerId]
  );
  return rows;
}

// Returns a single lecturer enriched with its assigned courses and login-account
// status, or null when the lecturer does not exist.
async function fetchLecturerWithCourses(lecturerId) {
  const [rows] = await pool.execute("SELECT * FROM lecturers WHERE lecturer_id = ?", [lecturerId]);
  if (!rows[0]) return null;
  const courses = await fetchCoursesForLecturer(lecturerId);
  const [accounts] = await pool.execute(
    "SELECT email, role, is_active, (password_hash IS NOT NULL) AS password_set FROM users WHERE lecturer_id = ? LIMIT 1",
    [lecturerId]
  );
  const account = accounts[0] || null;
  return {
    ...rows[0],
    courses,
    has_account: Boolean(account),
    account_email: account ? account.email : null,
    account_role: account ? account.role : null,
    account_password_set: account ? Boolean(account.password_set) : false
  };
}

// Best-effort: provision a pending login (no password) for a lecturer so they can
// activate it themselves on first sign-in. Skips silently if the lecturer already
// has an account or the email is taken by another user.
async function ensurePendingLecturerAccount(lecturerId, email) {
  try {
    const [existing] = await pool.execute(
      "SELECT user_id FROM users WHERE lecturer_id = ? LIMIT 1",
      [lecturerId]
    );
    if (existing[0]) return;
    await pool.execute(
      "INSERT INTO users (email, password_hash, role, lecturer_id, is_active) VALUES (?, NULL, 'lecturer', ?, 1)",
      [String(email).trim().toLowerCase(), lecturerId]
    );
  } catch (_error) {
    // Email already used by another account, etc. — admin can resolve from the edit page.
  }
}

// Validates that every requested course id exists; returns the invalid ones.
async function findMissingCourseIds(courseIds) {
  if (courseIds.length === 0) return [];
  const placeholders = courseIds.map(() => "?").join(", ");
  const [rows] = await pool.execute(
    `SELECT course_id FROM courses WHERE course_id IN (${placeholders})`,
    courseIds
  );
  const existing = new Set(rows.map((r) => Number(r.course_id)));
  return courseIds.filter((id) => !existing.has(id));
}

app.get("/api/lecturers", async (_req, res) => {
  try {
    const [lecturers] = await pool.execute(
      "SELECT * FROM lecturers ORDER BY created_at DESC, lecturer_id DESC"
    );

    // One extra query gathers every assignment, then we group them in memory.
    const [assignments] = await pool.execute(
      `SELECT lc.lecturer_id, c.course_id, c.course_code, c.course_name, c.status
         FROM lecturer_courses lc
         JOIN courses c ON c.course_id = lc.course_id
        ORDER BY c.course_code ASC`
    );

    // Which lecturers have a login account (and of what role / activation state).
    const [accounts] = await pool.execute(
      "SELECT lecturer_id, email, role, is_active, (password_hash IS NOT NULL) AS password_set FROM users WHERE lecturer_id IS NOT NULL"
    );
    const accountByLecturer = new Map(accounts.map((a) => [a.lecturer_id, a]));

    const coursesByLecturer = new Map();
    for (const row of assignments) {
      const list = coursesByLecturer.get(row.lecturer_id) || [];
      list.push({
        course_id: row.course_id,
        course_code: row.course_code,
        course_name: row.course_name,
        status: row.status
      });
      coursesByLecturer.set(row.lecturer_id, list);
    }

    const withCourses = lecturers.map((lecturer) => {
      const courses = coursesByLecturer.get(lecturer.lecturer_id) || [];
      const account = accountByLecturer.get(lecturer.lecturer_id) || null;
      return {
        ...lecturer,
        courses,
        course_count: courses.length,
        has_account: Boolean(account),
        account_email: account ? account.email : null,
        account_role: account ? account.role : null,
        account_password_set: account ? Boolean(account.password_set) : false
      };
    });

    res.json(withCourses);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch lecturers", error: error.message });
  }
});

app.get("/api/lecturers/:lecturerId", async (req, res) => {
  const lecturerId = Number(req.params.lecturerId);

  if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
    return res.status(400).json({ message: "lecturerId must be a valid positive integer" });
  }

  try {
    const lecturer = await fetchLecturerWithCourses(lecturerId);
    if (!lecturer) {
      return res.status(404).json({ message: "Lecturer not found" });
    }
    res.json(lecturer);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch lecturer", error: error.message });
  }
});

app.post("/api/lecturers", async (req, res) => {
  const required = ["employee_no", "first_name", "last_name", "email"];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required lecturer fields",
      missingFields: validation.missingFields
    });
  }

  const {
    employee_no,
    first_name,
    last_name,
    title = null,
    email,
    phone = null,
    department = null,
    specialization = null,
    hire_date = null,
    status = "Active"
  } = req.body;

  const normalizedEmail = String(email).trim();
  if (!isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: "email must be a valid email address" });
  }
  if (!LECTURER_STATUSES.has(status)) {
    return res.status(400).json({ message: "status must be 'Active' or 'Inactive'" });
  }

  const courseIds = normalizeCourseIds(req.body.course_ids);

  let connection;
  try {
    const missing = await findMissingCourseIds(courseIds);
    if (missing.length > 0) {
      return res
        .status(400)
        .json({ message: `Unknown course id(s): ${missing.join(", ")}`, invalidCourseIds: missing });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [result] = await connection.execute(
      `INSERT INTO lecturers
        (employee_no, first_name, last_name, title, email, phone, department, specialization, hire_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        employee_no,
        first_name,
        last_name,
        title || null,
        normalizedEmail,
        phone || null,
        department || null,
        specialization || null,
        hire_date || null,
        status
      ]
    );

    const lecturerId = result.insertId;

    for (const courseId of courseIds) {
      await connection.execute(
        "INSERT INTO lecturer_courses (lecturer_id, course_id) VALUES (?, ?)",
        [lecturerId, courseId]
      );
    }

    await connection.commit();

    // Adding a lecturer (with an email) provisions a pending login they activate
    // themselves at the lecturer login by setting a password.
    await ensurePendingLecturerAccount(lecturerId, normalizedEmail);

    const lecturer = await fetchLecturerWithCourses(lecturerId);
    res.status(201).json(lecturer);
  } catch (error) {
    if (connection) await connection.rollback();
    const statusCode = error.code === "ER_DUP_ENTRY" ? 409 : 500;
    const message =
      error.code === "ER_DUP_ENTRY"
        ? "A lecturer with that employee number or email already exists."
        : "Failed to create lecturer";
    res.status(statusCode).json({ message, error: error.message });
  } finally {
    if (connection) connection.release();
  }
});

app.put("/api/lecturers/:lecturerId", async (req, res) => {
  const lecturerId = Number(req.params.lecturerId);

  if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
    return res.status(400).json({ message: "lecturerId must be a valid positive integer" });
  }

  const required = ["employee_no", "first_name", "last_name", "email"];
  const validation = validateRequiredFields(req.body, required);
  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required lecturer fields",
      missingFields: validation.missingFields
    });
  }

  const {
    employee_no,
    first_name,
    last_name,
    title = null,
    email,
    phone = null,
    department = null,
    specialization = null,
    hire_date = null,
    status = "Active"
  } = req.body;

  const normalizedEmail = String(email).trim();
  if (!isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: "email must be a valid email address" });
  }
  if (!LECTURER_STATUSES.has(status)) {
    return res.status(400).json({ message: "status must be 'Active' or 'Inactive'" });
  }

  // Only touch course assignments when the client actually sends a list.
  const hasCourseUpdate = Array.isArray(req.body.course_ids);
  const courseIds = normalizeCourseIds(req.body.course_ids);

  let connection;
  try {
    const [existing] = await pool.execute(
      "SELECT lecturer_id FROM lecturers WHERE lecturer_id = ?",
      [lecturerId]
    );
    if (!existing[0]) {
      return res.status(404).json({ message: "Lecturer not found" });
    }

    if (hasCourseUpdate) {
      const missing = await findMissingCourseIds(courseIds);
      if (missing.length > 0) {
        return res
          .status(400)
          .json({ message: `Unknown course id(s): ${missing.join(", ")}`, invalidCourseIds: missing });
      }
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    await connection.execute(
      `UPDATE lecturers
          SET employee_no = ?, first_name = ?, last_name = ?, title = ?, email = ?,
              phone = ?, department = ?, specialization = ?, hire_date = ?, status = ?
        WHERE lecturer_id = ?`,
      [
        employee_no,
        first_name,
        last_name,
        title || null,
        normalizedEmail,
        phone || null,
        department || null,
        specialization || null,
        hire_date || null,
        status,
        lecturerId
      ]
    );

    if (hasCourseUpdate) {
      // Replace the whole set: clear then re-insert the requested courses.
      await connection.execute("DELETE FROM lecturer_courses WHERE lecturer_id = ?", [lecturerId]);
      for (const courseId of courseIds) {
        await connection.execute(
          "INSERT INTO lecturer_courses (lecturer_id, course_id) VALUES (?, ?)",
          [lecturerId, courseId]
        );
      }
    }

    await connection.commit();

    const lecturer = await fetchLecturerWithCourses(lecturerId);
    res.json(lecturer);
  } catch (error) {
    if (connection) await connection.rollback();
    const statusCode = error.code === "ER_DUP_ENTRY" ? 409 : 500;
    const message =
      error.code === "ER_DUP_ENTRY"
        ? "A lecturer with that employee number or email already exists."
        : "Failed to update lecturer";
    res.status(statusCode).json({ message, error: error.message });
  } finally {
    if (connection) connection.release();
  }
});

app.delete("/api/lecturers/:lecturerId", async (req, res) => {
  const lecturerId = Number(req.params.lecturerId);

  if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
    return res.status(400).json({ message: "lecturerId must be a valid positive integer" });
  }

  try {
    const [existing] = await pool.execute(
      "SELECT lecturer_id FROM lecturers WHERE lecturer_id = ?",
      [lecturerId]
    );
    if (!existing[0]) {
      return res.status(404).json({ message: "Lecturer not found" });
    }

    // Guard: only block when an ADMIN account is linked to this lecturer — the
    // users.lecturer_id FK cascades, so deleting would also delete that admin
    // login. A plain lecturer login is expected to be removed along with the
    // lecturer, so it cascades freely.
    const [linkedAdmins] = await pool.execute(
      "SELECT user_id, email FROM users WHERE lecturer_id = ? AND role <> 'lecturer'",
      [lecturerId]
    );
    if (linkedAdmins[0]) {
      return res.status(409).json({
        message: `This lecturer is linked to the admin account "${linkedAdmins[0].email}". Remove or reassign that account before deleting the lecturer.`
      });
    }

    // ON DELETE CASCADE cleans up the lecturer's course assignments and any
    // pending/active lecturer login automatically.
    await pool.execute("DELETE FROM lecturers WHERE lecturer_id = ?", [lecturerId]);
    res.json({ message: "Lecturer deleted", lecturer_id: lecturerId });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete lecturer", error: error.message });
  }
});

// Enable a login for a lecturer (admin-only). This creates a PENDING account
// (no password); the lecturer sets their own password on first sign-in at the
// lecturer login. Lecturers created via POST /api/lecturers already get one
// automatically — this is mainly for lecturers added before the feature existed.
app.post("/api/lecturers/:lecturerId/account", async (req, res) => {
  const lecturerId = Number(req.params.lecturerId);

  if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
    return res.status(400).json({ message: "lecturerId must be a valid positive integer" });
  }

  try {
    const [lecturers] = await pool.execute(
      "SELECT lecturer_id, email FROM lecturers WHERE lecturer_id = ?",
      [lecturerId]
    );
    const lecturer = lecturers[0];
    if (!lecturer) {
      return res.status(404).json({ message: "Lecturer not found" });
    }

    // One login per lecturer.
    const [linked] = await pool.execute(
      "SELECT user_id FROM users WHERE lecturer_id = ? LIMIT 1",
      [lecturerId]
    );
    if (linked[0]) {
      return res.status(409).json({ message: "This lecturer already has a login account." });
    }

    const email = String(lecturer.email || "").trim().toLowerCase();
    if (!isValidEmail(email)) {
      return res
        .status(400)
        .json({ message: "This lecturer needs a valid email before a login can be enabled." });
    }

    await pool.execute(
      `INSERT INTO users (email, password_hash, role, lecturer_id, is_active)
       VALUES (?, NULL, 'lecturer', ?, 1)`,
      [email, lecturerId]
    );

    res.status(201).json({
      message: "Login enabled. The lecturer can set their password at the lecturer login.",
      email,
      status: "pending"
    });
  } catch (error) {
    const statusCode = error.code === "ER_DUP_ENTRY" ? 409 : 500;
    const message =
      error.code === "ER_DUP_ENTRY"
        ? "That email is already used by another account."
        : "Failed to enable login";
    res.status(statusCode).json({ message, error: error.message });
  }
});

// Remove a lecturer's login account (admin-only). Only removes 'lecturer' logins,
// never an admin account.
app.delete("/api/lecturers/:lecturerId/account", async (req, res) => {
  const lecturerId = Number(req.params.lecturerId);

  if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
    return res.status(400).json({ message: "lecturerId must be a valid positive integer" });
  }

  try {
    const [result] = await pool.execute(
      "DELETE FROM users WHERE lecturer_id = ? AND role = 'lecturer'",
      [lecturerId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "No lecturer login account found to remove." });
    }
    res.json({ message: "Login account removed.", lecturer_id: lecturerId });
  } catch (error) {
    res.status(500).json({ message: "Failed to remove login account", error: error.message });
  }
});

// Reset a lecturer's password back to pending (admin-only). They set a new one at
// the lecturer login. Only affects 'lecturer' logins.
app.post("/api/lecturers/:lecturerId/account/reset", async (req, res) => {
  const lecturerId = Number(req.params.lecturerId);

  if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
    return res.status(400).json({ message: "lecturerId must be a valid positive integer" });
  }

  try {
    const [result] = await pool.execute(
      "UPDATE users SET password_hash = NULL WHERE lecturer_id = ? AND role = 'lecturer'",
      [lecturerId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "No lecturer login account found to reset." });
    }
    res.json({
      message: "Password reset. The lecturer can set a new password at the lecturer login.",
      lecturer_id: lecturerId
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to reset password", error: error.message });
  }
});

app.get("/api/enrollments", async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      `
        SELECT
          e.*,
          s.admission_no,
          CONCAT(s.first_name, ' ', s.last_name) AS student_name,
          c.course_code,
          c.course_name,
          t.academic_year,
          t.term_name
        FROM enrollments e
        INNER JOIN students s ON e.student_id = s.student_id
        INNER JOIN courses c ON e.course_id = c.course_id
        INNER JOIN academic_terms t ON e.term_id = t.term_id
        ORDER BY e.enrollment_date DESC, e.enrollment_id DESC
      `
    );

    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch enrollments", error: error.message });
  }
});

app.post("/api/enrollments/check-bulk", async (req, res) => {
  const { course_id, term_id, slot_no, admissionNos } = req.body;

  if (!course_id || !term_id || !slot_no) {
    return res.status(400).json({ message: "course_id, term_id, and slot_no are required" });
  }

  if (!Array.isArray(admissionNos) || admissionNos.length === 0) {
    return res.json({ results: [] });
  }

  const capped = admissionNos.slice(0, 500);

  try {
    const placeholders = capped.map(() => "?").join(", ");
    const [students] = await pool.execute(
      `SELECT student_id, admission_no, first_name, last_name, grade_level, section
       FROM students WHERE admission_no IN (${placeholders})`,
      capped
    );

    const studentMap = new Map(students.map((s) => [s.admission_no.toLowerCase(), s]));
    const foundStudentIds = students.map((s) => s.student_id);

    let enrollmentRows = [];
    if (foundStudentIds.length > 0) {
      const idPlaceholders = foundStudentIds.map(() => "?").join(", ");
      const [rows] = await pool.execute(
        `SELECT student_id, course_id, slot_no FROM enrollments
         WHERE student_id IN (${idPlaceholders}) AND term_id = ?`,
        [...foundStudentIds, term_id]
      );
      enrollmentRows = rows;
    }

    const conflictMap = new Map();
    for (const row of enrollmentRows) {
      const sid = row.student_id;
      if (!conflictMap.has(sid)) conflictMap.set(sid, { hasSlot: false, hasCourse: false });
      const entry = conflictMap.get(sid);
      if (String(row.slot_no) === String(slot_no)) entry.hasSlot = true;
      if (String(row.course_id) === String(course_id)) entry.hasCourse = true;
    }

    const results = capped.map((admNo) => {
      const student = studentMap.get(admNo.toLowerCase());
      if (!student) {
        return { admission_no: admNo, found: false, student: null, conflicts: [] };
      }

      const conflicts = [];
      const conflict = conflictMap.get(student.student_id);
      if (conflict?.hasCourse) conflicts.push("Already enrolled in this course for the selected term");
      if (conflict?.hasSlot) conflicts.push(`Slot ${slot_no} is already used for the selected term`);

      return {
        admission_no: admNo,
        found: true,
        student: {
          student_id: student.student_id,
          admission_no: student.admission_no,
          first_name: student.first_name,
          last_name: student.last_name,
          grade_level: student.grade_level,
          section: student.section
        },
        conflicts
      };
    });

    res.json({ results });
  } catch (error) {
    res.status(500).json({ message: "Failed to check enrollments", error: error.message });
  }
});

app.post("/api/enrollments/bulk", async (req, res) => {
  const {
    course_id,
    term_id,
    slot_no,
    enrollment_date,
    enrollment_status = "Enrolled",
    studentIds
  } = req.body;

  if (!course_id || !term_id || !slot_no || !enrollment_date) {
    return res.status(400).json({
      message: "course_id, term_id, slot_no, and enrollment_date are required"
    });
  }

  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    return res.status(400).json({ message: "studentIds must be a non-empty array" });
  }

  const inserted = [];
  const failed = [];

  for (const studentId of studentIds) {
    try {
      const [existing] = await pool.execute(
        `SELECT enrollment_id, course_id, slot_no FROM enrollments
         WHERE student_id = ? AND term_id = ? AND (slot_no = ? OR course_id = ?)`,
        [studentId, term_id, slot_no, course_id]
      );

      const courseConflict = existing.find((e) => String(e.course_id) === String(course_id));
      const slotConflict = existing.find((e) => String(e.slot_no) === String(slot_no));

      if (courseConflict || slotConflict) {
        const [[s]] = await pool.execute(
          "SELECT admission_no, first_name, last_name FROM students WHERE student_id = ?",
          [studentId]
        );
        const reason = courseConflict
          ? "Already enrolled in this course for the selected term"
          : `Slot ${slot_no} is already used for the selected term`;
        failed.push({
          student_id: studentId,
          admission_no: s?.admission_no,
          student_name: s ? `${s.first_name} ${s.last_name}` : "Unknown",
          reason
        });
        continue;
      }

      const [result] = await pool.execute(
        `INSERT INTO enrollments (student_id, course_id, term_id, slot_no, enrollment_date, enrollment_status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [studentId, course_id, term_id, slot_no, enrollment_date, enrollment_status]
      );

      const [rows] = await pool.execute(
        `SELECT e.*, s.admission_no, CONCAT(s.first_name, ' ', s.last_name) AS student_name,
                c.course_code, c.course_name, t.academic_year, t.term_name
         FROM enrollments e
         INNER JOIN students s ON e.student_id = s.student_id
         INNER JOIN courses c ON e.course_id = c.course_id
         INNER JOIN academic_terms t ON e.term_id = t.term_id
         WHERE e.enrollment_id = ?`,
        [result.insertId]
      );

      inserted.push(rows[0]);
    } catch (error) {
      const reason =
        error.code === "ER_DUP_ENTRY" ? "Duplicate enrollment detected" : error.message;
      failed.push({ student_id: studentId, reason });
    }
  }

  res.status(207).json({ inserted, failed });
});

app.post("/api/enrollments", async (req, res) => {
  const required = ["student_id", "course_id", "term_id", "slot_no", "enrollment_date"];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required enrollment fields",
      missingFields: validation.missingFields
    });
  }

  const {
    student_id,
    course_id,
    term_id,
    slot_no,
    enrollment_date,
    enrollment_status = "Enrolled"
  } = req.body;

  try {
    const [existingEnrollments] = await pool.execute(
      `
        SELECT
          e.enrollment_id,
          e.course_id,
          e.slot_no,
          c.course_name,
          t.academic_year,
          t.term_name
        FROM enrollments e
        INNER JOIN courses c ON e.course_id = c.course_id
        INNER JOIN academic_terms t ON e.term_id = t.term_id
        WHERE e.student_id = ? AND e.term_id = ? AND (e.slot_no = ? OR e.course_id = ?)
      `,
      [student_id, term_id, slot_no, course_id]
    );

    const existingSlotEnrollment = existingEnrollments.find(
      (enrollment) => Number(enrollment.slot_no) === Number(slot_no)
    );
    const existingCourseEnrollment = existingEnrollments.find(
      (enrollment) => Number(enrollment.course_id) === Number(course_id)
    );

    if (existingSlotEnrollment) {
      return res.status(400).json({
        message: `Slot ${slot_no} is already used for ${existingSlotEnrollment.academic_year} ${existingSlotEnrollment.term_name}. Choose the other slot for this term.`
      });
    }

    if (existingCourseEnrollment) {
      return res.status(400).json({
        message: `${existingCourseEnrollment.course_name} is already assigned to this student for ${existingCourseEnrollment.academic_year} ${existingCourseEnrollment.term_name}.`
      });
    }

    const [result] = await pool.execute(
      `
        INSERT INTO enrollments
          (student_id, course_id, term_id, slot_no, enrollment_date, enrollment_status)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      [student_id, course_id, term_id, slot_no, enrollment_date, enrollment_status]
    );

    const [rows] = await pool.execute(
      `
        SELECT
          e.*,
          s.admission_no,
          CONCAT(s.first_name, ' ', s.last_name) AS student_name,
          c.course_code,
          c.course_name,
          t.academic_year,
          t.term_name
        FROM enrollments e
        INNER JOIN students s ON e.student_id = s.student_id
        INNER JOIN courses c ON e.course_id = c.course_id
        INNER JOIN academic_terms t ON e.term_id = t.term_id
        WHERE e.enrollment_id = ?
      `,
      [result.insertId]
    );

    res.status(201).json(rows[0]);
  } catch (error) {
    const statusCode =
      error.code === "ER_DUP_ENTRY" || error.code === "ER_NO_REFERENCED_ROW_2" ? 400 : 500;
    let errorMessage = error.message;

    if (error.code === "ER_DUP_ENTRY") {
      if (error.message.includes("uq_student_term_slot")) {
        errorMessage = `This student already has an enrollment in slot ${slot_no} for the selected term. Choose a different slot.`;
      } else if (error.message.includes("uq_student_term_course")) {
        errorMessage = "This student is already enrolled in that course for the selected term.";
      }
    }

    res.status(statusCode).json({
      message: "Failed to create enrollment",
      error: errorMessage
    });
  }
});

app.get("/api/performance", async (_req, res) => {
  try {
    const rows = await fetchAllPerformanceRows();
    const rowsWithPredictions = await ensurePredictionsForPerformanceRows(
      rows,
      fetchAllPerformanceRows
    );

    res.json(rowsWithPredictions);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch performance records", error: error.message });
  }
});

app.get("/api/performance/:performanceId", async (req, res) => {
  const performanceId = Number(req.params.performanceId);

  if (!Number.isInteger(performanceId) || performanceId <= 0) {
    return res.status(400).json({ message: "performanceId must be a valid positive integer" });
  }

  try {
    const performance = await fetchPerformanceById(performanceId);

    if (!performance) {
      return res.status(404).json({ message: "Performance record not found" });
    }

    const performanceWithPrediction = await ensurePredictionForPerformance(performance);
    res.json(performanceWithPrediction);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch performance record", error: error.message });
  }
});

app.post("/api/performance", async (req, res) => {
  const required = [
    "enrollment_id",
    "assignments_avg",
    "quizzes_avg",
    "attendance_pct",
    "midterm_score",
    "study_hours_per_week"
  ];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required performance fields",
      missingFields: validation.missingFields
    });
  }

  const payload = {
    enrollment_id: req.body.enrollment_id,
    assignments_avg: toNumber(req.body.assignments_avg),
    quizzes_avg: toNumber(req.body.quizzes_avg),
    attendance_pct: toNumber(req.body.attendance_pct),
    midterm_score: toNumber(req.body.midterm_score),
    study_hours_per_week: toNumber(req.body.study_hours_per_week)
  };

  const invalidField = Object.entries(payload).find(([, value]) => Number.isNaN(value));
  if (invalidField) {
    return res
      .status(400)
      .json({ message: `${invalidField[0]} must be a valid numeric value` });
  }

  try {
    // Lecturers may only record scores for students in courses they teach.
    if (req.user.role === "lecturer") {
      const [[enrollment]] = await pool.execute(
        "SELECT course_id FROM enrollments WHERE enrollment_id = ?",
        [payload.enrollment_id]
      );
      if (!enrollment) {
        return res.status(404).json({ message: "Enrollment not found" });
      }
      if (await assertLecturerOwnsCourse(req, res, enrollment.course_id)) return;
    }

    const [result] = await pool.execute(
      `
        INSERT INTO student_course_performance
          (enrollment_id, assignments_avg, quizzes_avg, attendance_pct, midterm_score, study_hours_per_week)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      [
        payload.enrollment_id,
        payload.assignments_avg,
        payload.quizzes_avg,
        payload.attendance_pct,
        payload.midterm_score,
        payload.study_hours_per_week
      ]
    );

    const createdRecord = await fetchPerformanceById(result.insertId);
    const createdRecordWithPrediction = await ensurePredictionForPerformance(createdRecord);

    res.status(201).json(createdRecordWithPrediction);
  } catch (error) {
    const statusCode =
      error.code === "ER_DUP_ENTRY" || error.code === "ER_NO_REFERENCED_ROW_2" ? 400 : 500;
    res.status(statusCode).json({
      message: "Failed to create performance record",
      error: error.message
    });
  }
});

app.post("/api/performance/check-bulk-score", async (req, res) => {
  const { course_id, term_id, admissionNos } = req.body;

  if (!course_id || !term_id) {
    return res.status(400).json({ message: "course_id and term_id are required" });
  }

  if (!Array.isArray(admissionNos) || admissionNos.length === 0) {
    return res.json({ results: [] });
  }

  const capped = admissionNos.slice(0, 500);

  try {
    if (await assertLecturerOwnsCourse(req, res, course_id)) return;

    const placeholders = capped.map(() => "?").join(", ");
    const [students] = await pool.execute(
      `SELECT student_id, admission_no, first_name, last_name, grade_level, section
       FROM students WHERE admission_no IN (${placeholders})`,
      capped
    );

    const studentMap = new Map(students.map((s) => [s.admission_no.toLowerCase(), s]));
    const foundStudentIds = students.map((s) => s.student_id);

    let enrollmentRows = [];
    if (foundStudentIds.length > 0) {
      const idPlaceholders = foundStudentIds.map(() => "?").join(", ");
      const [rows] = await pool.execute(
        `SELECT e.enrollment_id, e.student_id, p.performance_id
         FROM enrollments e
         LEFT JOIN student_course_performance p ON e.enrollment_id = p.enrollment_id
         WHERE e.student_id IN (${idPlaceholders}) AND e.course_id = ? AND e.term_id = ?`,
        [...foundStudentIds, course_id, term_id]
      );
      enrollmentRows = rows;
    }

    const enrollmentMap = new Map(enrollmentRows.map((e) => [e.student_id, e]));

    const results = capped.map((admNo) => {
      const student = studentMap.get(admNo.toLowerCase());
      if (!student) {
        return { admission_no: admNo, found: false, enrolled: false, hasExistingRecord: false, student: null, conflicts: [] };
      }

      const enrollment = enrollmentMap.get(student.student_id);
      if (!enrollment) {
        return {
          admission_no: admNo,
          found: true,
          enrolled: false,
          hasExistingRecord: false,
          student: { student_id: student.student_id, admission_no: student.admission_no, first_name: student.first_name, last_name: student.last_name, grade_level: student.grade_level, section: student.section },
          conflicts: ["Not enrolled in this course for the selected term"]
        };
      }

      return {
        admission_no: admNo,
        found: true,
        enrolled: true,
        hasExistingRecord: !!enrollment.performance_id,
        enrollmentId: enrollment.enrollment_id,
        student: { student_id: student.student_id, admission_no: student.admission_no, first_name: student.first_name, last_name: student.last_name, grade_level: student.grade_level, section: student.section },
        conflicts: []
      };
    });

    res.json({ results });
  } catch (error) {
    res.status(500).json({ message: "Failed to check students", error: error.message });
  }
});

app.post("/api/performance/bulk-score", async (req, res) => {
  const VALID_SCORE_TYPES = ["assignments_avg", "quizzes_avg", "attendance_pct", "midterm_score", "study_hours_per_week"];
  const { score_type, course_id, term_id, rows } = req.body;

  if (!score_type || !VALID_SCORE_TYPES.includes(score_type)) {
    return res.status(400).json({ message: `score_type must be one of: ${VALID_SCORE_TYPES.join(", ")}` });
  }

  if (!course_id || !term_id) {
    return res.status(400).json({ message: "course_id and term_id are required" });
  }

  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ message: "rows must be a non-empty array" });
  }

  if (rows.length > 500) {
    return res.status(400).json({ message: "Maximum 500 rows per batch" });
  }

  // Lecturers may only push bulk scores for a course they teach.
  try {
    if (await assertLecturerOwnsCourse(req, res, course_id)) return;
  } catch (error) {
    return res.status(500).json({ message: "Failed to verify course access", error: error.message });
  }

  const updated = [];
  const inserted = [];
  const failed = [];

  for (const row of rows) {
    const { admission_no, score } = row;
    const scoreNum = toNumber(score);

    if (!admission_no) {
      failed.push({ admission_no: "", reason: "Admission No is required" });
      continue;
    }

    if (scoreNum === null || Number.isNaN(scoreNum)) {
      failed.push({ admission_no, reason: "Score is not a valid number" });
      continue;
    }

    try {
      const [[student]] = await pool.execute(
        "SELECT student_id, admission_no, first_name, last_name FROM students WHERE admission_no = ?",
        [admission_no]
      );

      if (!student) {
        failed.push({ admission_no, reason: `Student with Admission No "${admission_no}" not found` });
        continue;
      }

      const [[enrollment]] = await pool.execute(
        `SELECT e.enrollment_id, p.performance_id
         FROM enrollments e
         LEFT JOIN student_course_performance p ON e.enrollment_id = p.enrollment_id
         WHERE e.student_id = ? AND e.course_id = ? AND e.term_id = ?`,
        [student.student_id, course_id, term_id]
      );

      if (!enrollment) {
        failed.push({
          admission_no,
          student_name: `${student.first_name} ${student.last_name}`,
          reason: "Not enrolled in this course for the selected term"
        });
        continue;
      }

      let performanceId;

      if (enrollment.performance_id) {
        await pool.execute(
          `UPDATE student_course_performance SET ${score_type} = ? WHERE performance_id = ?`,
          [scoreNum, enrollment.performance_id]
        );
        performanceId = enrollment.performance_id;

        const updatedRecord = await fetchPerformanceById(performanceId);
        const prediction = await requestPredictionForPerformance(updatedRecord);
        await savePrediction(performanceId, prediction);

        updated.push({
          performance_id: performanceId,
          admission_no: student.admission_no,
          student_name: `${student.first_name} ${student.last_name}`,
          score: scoreNum
        });
      } else {
        const defaults = { assignments_avg: 0, quizzes_avg: 0, attendance_pct: 0, midterm_score: 0, study_hours_per_week: 0 };
        defaults[score_type] = scoreNum;

        const [result] = await pool.execute(
          `INSERT INTO student_course_performance
             (enrollment_id, assignments_avg, quizzes_avg, attendance_pct, midterm_score, study_hours_per_week)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [enrollment.enrollment_id, defaults.assignments_avg, defaults.quizzes_avg, defaults.attendance_pct, defaults.midterm_score, defaults.study_hours_per_week]
        );

        performanceId = result.insertId;
        const createdRecord = await fetchPerformanceById(performanceId);
        const prediction = await requestPredictionForPerformance(createdRecord);
        await savePrediction(performanceId, prediction);

        inserted.push({
          performance_id: performanceId,
          admission_no: student.admission_no,
          student_name: `${student.first_name} ${student.last_name}`,
          score: scoreNum
        });
      }
    } catch (error) {
      failed.push({
        admission_no,
        reason: error.code === "ER_DUP_ENTRY" ? "Performance record already exists (duplicate key)" : error.message
      });
    }
  }

  res.status(207).json({ updated, inserted, failed });
});

app.put("/api/performance/:performanceId", async (req, res) => {
  const performanceId = Number(req.params.performanceId);

  if (!Number.isInteger(performanceId) || performanceId <= 0) {
    return res.status(400).json({ message: "performanceId must be a valid positive integer" });
  }

  const required = [
    "assignments_avg",
    "quizzes_avg",
    "attendance_pct",
    "midterm_score",
    "study_hours_per_week"
  ];
  const validation = validateRequiredFields(req.body, required);

  if (!validation.isValid) {
    return res.status(400).json({
      message: "Missing required performance fields",
      missingFields: validation.missingFields
    });
  }

  const payload = {
    assignments_avg: toNumber(req.body.assignments_avg),
    quizzes_avg: toNumber(req.body.quizzes_avg),
    attendance_pct: toNumber(req.body.attendance_pct),
    midterm_score: toNumber(req.body.midterm_score),
    study_hours_per_week: toNumber(req.body.study_hours_per_week)
  };

  const invalidField = Object.entries(payload).find(([, value]) => Number.isNaN(value));
  if (invalidField) {
    return res
      .status(400)
      .json({ message: `${invalidField[0]} must be a valid numeric value` });
  }

  try {
    const existingPerformance = await fetchPerformanceById(performanceId);

    if (!existingPerformance) {
      return res.status(404).json({ message: "Performance record not found" });
    }

    if (await assertLecturerOwnsCourse(req, res, existingPerformance.course_id)) return;

    await pool.execute(
      `
        UPDATE student_course_performance
        SET
          assignments_avg = ?,
          quizzes_avg = ?,
          attendance_pct = ?,
          midterm_score = ?,
          study_hours_per_week = ?
        WHERE performance_id = ?
      `,
      [
        payload.assignments_avg,
        payload.quizzes_avg,
        payload.attendance_pct,
        payload.midterm_score,
        payload.study_hours_per_week,
        performanceId
      ]
    );

    const updatedRecord = await fetchPerformanceById(performanceId);
    const prediction = await requestPredictionForPerformance(updatedRecord);
    await savePrediction(performanceId, prediction);
    const updatedRecordWithPrediction = await fetchPerformanceById(performanceId);

    res.json(updatedRecordWithPrediction);
  } catch (error) {
    const statusCode =
      error.code === "ER_DUP_ENTRY" || error.code === "ER_NO_REFERENCED_ROW_2" ? 400 : 500;
    res.status(statusCode).json({
      message: "Failed to update performance record",
      error: error.message
    });
  }
});

app.post("/api/predictions/:performanceId", async (req, res) => {
  const performanceId = Number(req.params.performanceId);

  if (!Number.isInteger(performanceId) || performanceId <= 0) {
    return res.status(400).json({ message: "performanceId must be a valid positive integer" });
  }

  try {
    const performance = await fetchPerformanceById(performanceId);

    if (!performance) {
      return res.status(404).json({ message: "Performance record not found" });
    }

    if (await assertLecturerOwnsCourse(req, res, performance.course_id)) return;

    const prediction = await requestPredictionForPerformance(performance);
    await savePrediction(performanceId, prediction);

    const [rows] = await pool.execute(
      `
        SELECT
          pr.*,
          p.enrollment_id,
          s.student_id,
          s.admission_no,
          CONCAT(s.first_name, ' ', s.last_name) AS student_name,
          c.course_code,
          c.course_name
        FROM predictions pr
        INNER JOIN student_course_performance p ON pr.performance_id = p.performance_id
        INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
        INNER JOIN students s ON e.student_id = s.student_id
        INNER JOIN courses c ON e.course_id = c.course_id
        WHERE pr.performance_id = ?
      `,
      [performanceId]
    );

    res.status(201).json(rows[0]);
  } catch (error) {
    res.status(500).json({
      message: "Failed to generate prediction",
      error: error.message
    });
  }
});

app.post("/api/alerts/bulk-send-high-risk", async (req, res) => {
  const { year = null, term = null, force = false } = req.body ?? {};

  try {
    const [studentIdRows] = await pool.execute(
      `SELECT DISTINCT s.student_id
       FROM students s
       INNER JOIN enrollments e ON e.student_id = s.student_id
       INNER JOIN student_course_performance p ON p.enrollment_id = e.enrollment_id
       INNER JOIN predictions pr ON pr.performance_id = p.performance_id
       INNER JOIN academic_terms t ON e.term_id = t.term_id
       WHERE pr.predicted_risk_label = 'High'
         AND (? IS NULL OR t.academic_year = ?)
         AND (? IS NULL OR t.term_id = ?)`,
      [year, year, term, term]
    );

    const summary = { sent: [], skipped: [], failed: [] };

    for (const { student_id } of studentIdRows) {
      const student = await fetchStudentById(student_id);
      if (!student) continue;

      const studentLabel = {
        student_id,
        admission_no: student.admission_no,
        student_name: `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim(),
        email: student.email || null
      };

      if (!isValidEmail(student.email)) {
        summary.skipped.push({ ...studentLabel, reason: "missing_email" });
        continue;
      }

      let highRiskCourses = await fetchHighRiskCoursesForStudent(student_id);
      if (year) {
        highRiskCourses = highRiskCourses.filter((c) => c.academic_year === year);
      }
      if (term) {
        highRiskCourses = highRiskCourses.filter((c) => String(c.term_id) === String(term));
      }

      if (highRiskCourses.length === 0) {
        summary.skipped.push({ ...studentLabel, reason: "no_high_risk_courses" });
        continue;
      }

      const result = await sendHighRiskAlert({
        student,
        highRiskCourses,
        force: Boolean(force)
      });

      if (result.ok) {
        summary.sent.push(studentLabel);
      } else if (result.skipped) {
        summary.skipped.push({ ...studentLabel, reason: result.reason });
      } else {
        summary.failed.push({ ...studentLabel, reason: result.reason, error: result.error });
      }
    }

    res.json({
      total_candidates: studentIdRows.length,
      sent_count: summary.sent.length,
      skipped_count: summary.skipped.length,
      failed_count: summary.failed.length,
      ...summary
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to send bulk high-risk alerts", error: error.message });
  }
});

app.get("/api/students/:studentId/high-risk-subjects", async (req, res) => {
  const studentId = Number(req.params.studentId);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ message: "studentId must be a valid positive integer" });
  }

  try {
    const student = await fetchStudentById(studentId);
    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    const highRiskCourses = await fetchHighRiskCoursesForStudent(studentId);
    const lastAlertSentAt = await getLastAlertSentAt(studentId);

    res.json({ student, highRiskCourses, lastAlertSentAt });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch high-risk subjects", error: error.message });
  }
});

app.delete("/api/students/:studentId", async (req, res) => {
  const studentId = Number(req.params.studentId);

  if (!Number.isInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ message: "studentId must be a valid positive integer" });
  }

  try {
    const [students] = await pool.execute("SELECT student_id FROM students WHERE student_id = ?", [studentId]);

    if (!students[0]) {
      return res.status(404).json({ message: "Student not found" });
    }

    await pool.execute(
      `DELETE pr FROM predictions pr
       INNER JOIN student_course_performance scp ON pr.performance_id = scp.performance_id
       INNER JOIN enrollments e ON scp.enrollment_id = e.enrollment_id
       WHERE e.student_id = ?`,
      [studentId]
    );

    await pool.execute(
      `DELETE scp FROM student_course_performance scp
       INNER JOIN enrollments e ON scp.enrollment_id = e.enrollment_id
       WHERE e.student_id = ?`,
      [studentId]
    );

    await pool.execute("DELETE FROM enrollments WHERE student_id = ?", [studentId]);
    await pool.execute("DELETE FROM students WHERE student_id = ?", [studentId]);

    res.json({ message: "Student and all related data deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete student", error: error.message });
  }
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (error) {
    res.status(500).json({ status: "error", error: error.message });
  }
});

if (hasClientBuild) {
  app.use(express.static(clientDistPath));

  app.get(/^(?!\/api|\/health).*/, (_req, res) => {
    res.sendFile(path.join(clientDistPath, "index.html"));
  });
}

app.use((req, res) => {
  if (!req.path.startsWith("/api") && hasClientBuild) {
    return res.sendFile(path.join(clientDistPath, "index.html"));
  }

  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

async function startServer() {
  try {
    await ensurePredictedFinalScoreColumn();

    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
}

startServer();
