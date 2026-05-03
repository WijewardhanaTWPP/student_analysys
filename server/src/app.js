const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const pool = require("./db");
const { estimateFinalScore, estimateFinalScoreDetails } = require("./finalScoreRules");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const ML_SERVICE_URL = process.env.ML_SERVICE_URL;
const clientDistPath = path.join(__dirname, "..", "..", "client", "dist");
const hasClientBuild = fs.existsSync(path.join(clientDistPath, "index.html"));

app.use(cors());
app.use(express.json());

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
    status = "Active"
  } = req.body;

  try {
    const [result] = await pool.execute(
      `
        INSERT INTO students
          (admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, status]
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

    try {
      const [result] = await pool.execute(
        `INSERT INTO students
          (admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [admission_no, first_name, last_name, gender, date_of_birth, grade_level, section, status]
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
