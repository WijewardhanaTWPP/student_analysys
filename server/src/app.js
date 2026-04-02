const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const pool = require("./db");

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

function deriveRiskFromProbability(rawProbability) {
  const riskProbability = normalizeRiskProbability(rawProbability);

  let predictedRiskLabel = "Low";
  if (riskProbability >= 0.65) predictedRiskLabel = "High";
  else if (riskProbability >= 0.35) predictedRiskLabel = "Medium";

  return {
    predicted_risk_label: predictedRiskLabel,
    risk_probability: riskProbability,
    at_risk_prediction: riskProbability >= 0.5
  };
}

function buildPredictionFromScores(performance) {
  const assignmentsAvg = Number(performance.assignments_avg);
  const quizzesAvg = Number(performance.quizzes_avg);
  const attendancePct = Number(performance.attendance_pct);
  const midtermScore = Number(performance.midterm_score);
  const studyHours = Number(performance.study_hours_per_week);
  const assessmentAverage = (assignmentsAvg + quizzesAvg + midtermScore) / 3;
  const weakSignals = [
    assignmentsAvg < 55,
    quizzesAvg < 55,
    attendancePct < 65,
    midtermScore < 50,
    studyHours < 8
  ].filter(Boolean).length;
  const anomalyFlag = attendancePct < 50 || midtermScore < 35;
  let riskProbability = 0.08;

  if (assignmentsAvg < 40) riskProbability += 0.16;
  else if (assignmentsAvg < 55) riskProbability += 0.1;
  else if (assignmentsAvg < 70) riskProbability += 0.04;

  if (quizzesAvg < 40) riskProbability += 0.2;
  else if (quizzesAvg < 55) riskProbability += 0.12;
  else if (quizzesAvg < 70) riskProbability += 0.06;

  if (attendancePct < 50) riskProbability += 0.28;
  else if (attendancePct < 65) riskProbability += 0.16;
  else if (attendancePct < 75) riskProbability += 0.08;

  if (midtermScore < 35) riskProbability += 0.34;
  else if (midtermScore < 50) riskProbability += 0.25;
  else if (midtermScore < 65) riskProbability += 0.1;

  if (assessmentAverage < 55) riskProbability += 0.08;
  else if (assessmentAverage < 65) riskProbability += 0.04;

  if (weakSignals >= 3) riskProbability += 0.14;
  else if (weakSignals >= 2) riskProbability += 0.08;

  if (midtermScore < 45 && quizzesAvg < 55) riskProbability += 0.12;
  if (attendancePct < 65 && (quizzesAvg < 60 || midtermScore < 55)) {
    riskProbability += 0.08;
  }

  if (studyHours < 5) riskProbability += 0.12;
  else if (studyHours < 8) riskProbability += 0.06;
  else if (studyHours >= 18) riskProbability -= 0.03;

  if (anomalyFlag) riskProbability += 0.08;

  const derivedRisk = deriveRiskFromProbability(riskProbability);

  return {
    predicted_risk_label: derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction: derivedRisk.at_risk_prediction,
    anomaly_flag: anomalyFlag,
    explanation:
      "Generated from calibrated local fallback rules because the ML service was unavailable.",
    model_version: "local-classifier-fallback-v2"
  };
}

function normalizePredictionResponse(data) {
  if (!data || typeof data !== "object") {
    return null;
  }

  const rawRiskProbability =
    data.risk_probability ??
    data.probability ??
    data.at_risk_probability ??
    data.predicted_probability ??
    null;
  const anomalyFlag = data.anomaly_flag ?? data.anomaly ?? false;
  const explanation = data.explanation ?? data.reason ?? null;
  const modelVersion = data.model_version ?? data.model ?? "ml-service-onnx-classifier-v1";

  if (rawRiskProbability === null || rawRiskProbability === undefined) {
    return null;
  }

  const riskProbability = Number(rawRiskProbability);
  if (!Number.isFinite(riskProbability)) {
    return null;
  }

  const derivedRisk = deriveRiskFromProbability(riskProbability);

  return {
    predicted_risk_label:
      data.predicted_risk_label || data.risk_label || data.label || derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction:
      data.at_risk_prediction ?? data.predicted_class ?? derivedRisk.at_risk_prediction,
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
        c.course_code,
        c.course_name,
        t.academic_year,
        t.term_name,
        pr.prediction_id,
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
      const normalizedPrediction = normalizePredictionResponse(response.data);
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
          predicted_risk_label,
          risk_probability,
          anomaly_flag,
          explanation,
          model_version
        )
      VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        predicted_risk_label = VALUES(predicted_risk_label),
        risk_probability = VALUES(risk_probability),
        anomaly_flag = VALUES(anomaly_flag),
        explanation = VALUES(explanation),
        model_version = VALUES(model_version),
        predicted_at = CURRENT_TIMESTAMP
    `,
    [
      performanceId,
      prediction.predicted_risk_label,
      prediction.risk_probability,
      prediction.anomaly_flag,
      prediction.explanation,
      prediction.model_version
    ]
  );
}

async function ensurePredictionForPerformance(performance) {
  if (!performance || performance.prediction_id) {
    return performance;
  }

  const prediction = await requestPredictionForPerformance(performance);
  await savePrediction(performance.performance_id, prediction);

  return fetchPerformanceById(performance.performance_id);
}

async function ensurePredictionsForPerformanceRows(rows, refetchRows) {
  const rowsMissingPredictions = rows.filter((row) => !row.prediction_id);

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

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
