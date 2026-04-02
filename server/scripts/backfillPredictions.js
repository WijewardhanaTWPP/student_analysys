const axios = require("axios");
const mysql = require("mysql2/promise");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:8000";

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
    throw new Error("ML service returned an invalid response body.");
  }

  const rawRiskProbability =
    data.risk_probability ??
    data.probability ??
    data.at_risk_probability ??
    data.predicted_probability ??
    null;

  if (rawRiskProbability === null || rawRiskProbability === undefined) {
    throw new Error("ML service response did not include risk_probability.");
  }

  const riskProbability = Number(rawRiskProbability);
  if (!Number.isFinite(riskProbability)) {
    throw new Error("ML service returned a non-numeric risk_probability.");
  }

  const derivedRisk = deriveRiskFromProbability(riskProbability);

  return {
    predicted_risk_label:
      data.predicted_risk_label || data.risk_label || data.label || derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction:
      data.at_risk_prediction ?? data.predicted_class ?? derivedRisk.at_risk_prediction,
    anomaly_flag: Boolean(data.anomaly_flag ?? data.anomaly ?? false),
    explanation:
      data.explanation ?? data.reason ?? "Predicted using the ONNX at-risk classifier.",
    model_version: data.model_version ?? data.model ?? "ml-service-onnx-classifier-v1"
  };
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
  });

  try {
    const [performanceRows] = await connection.query(`
      SELECT
        p.performance_id,
        p.enrollment_id,
        p.assignments_avg,
        p.quizzes_avg,
        p.attendance_pct,
        p.midterm_score,
        p.study_hours_per_week,
        e.student_id,
        e.course_id,
        e.term_id
      FROM student_course_performance p
      INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
      ORDER BY p.performance_id ASC
    `);

    let updatedCount = 0;

    for (const performance of performanceRows) {
      let prediction;
      try {
        const response = await axios.post(`${ML_SERVICE_URL}/predict`, performance, {
          timeout: 10000
        });
        prediction = normalizePredictionResponse(response.data);
      } catch (_error) {
        prediction = buildPredictionFromScores(performance);
      }

      await connection.query(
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
          performance.performance_id,
          prediction.predicted_risk_label,
          prediction.risk_probability,
          prediction.anomaly_flag,
          prediction.explanation,
          prediction.model_version
        ]
      );

      updatedCount += 1;
    }

    console.log(
      JSON.stringify({
        totalPerformanceRows: performanceRows.length,
        predictionsUpdated: updatedCount,
        mlServiceUrl: ML_SERVICE_URL
      })
    );
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
