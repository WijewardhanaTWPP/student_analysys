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

function estimateFinalScore(performance) {
  const assignmentsAvg = Number(performance.assignments_avg);
  const quizzesAvg = Number(performance.quizzes_avg);
  const attendancePct = Number(performance.attendance_pct);
  const midtermScore = Number(performance.midterm_score);
  const studyHours = Number(performance.study_hours_per_week);
  const studyHoursScore = clamp((studyHours / 20) * 100, 0, 100);
  const weightedScore =
    assignmentsAvg * 0.25 +
    quizzesAvg * 0.2 +
    attendancePct * 0.15 +
    midtermScore * 0.35 +
    studyHoursScore * 0.05;

  return normalizePredictedFinalScore(weightedScore);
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
  const predictedFinalScore = estimateFinalScore(performance);
  const anomalyFlag = attendancePct < 50 || midtermScore < 35;
  const derivedRisk = deriveRiskFromPredictedFinalScore(predictedFinalScore);

  return {
    predicted_final_score: predictedFinalScore,
    predicted_risk_label: derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction: derivedRisk.at_risk_prediction,
    anomaly_flag: anomalyFlag,
    explanation:
      "Risk generated from calibrated local fallback rules because the ML service was unavailable. Final score estimated from the same inputs.",
    model_version: normalizeModelVersion("local-fallback-v2")
  };
}

function normalizePredictionResponse(data, performance) {
  if (!data || typeof data !== "object") {
    throw new Error("ML service returned an invalid response body.");
  }

  const rawPredictedFinalScore =
    data.predicted_final_score ??
    data.estimated_final_score ??
    data.final_score ??
    data.predicted_score ??
    null;
  const predictedFinalScore =
    rawPredictedFinalScore === null || rawPredictedFinalScore === undefined
      ? estimateFinalScore(performance)
      : normalizePredictedFinalScore(rawPredictedFinalScore);
  const derivedRisk = deriveRiskFromPredictedFinalScore(predictedFinalScore);

  return {
    predicted_final_score: predictedFinalScore,
    predicted_risk_label: derivedRisk.predicted_risk_label,
    risk_probability: derivedRisk.risk_probability,
    at_risk_prediction: derivedRisk.at_risk_prediction,
    anomaly_flag: Boolean(data.anomaly_flag ?? data.anomaly ?? false),
    explanation:
      data.explanation ?? data.reason ?? "Risk derived from predicted final score bands.",
    model_version: normalizeModelVersion(data.model_version ?? data.model ?? "final-score-risk-v1")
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
        prediction = normalizePredictionResponse(response.data, performance);
      } catch (_error) {
        prediction = buildPredictionFromScores(performance);
      }

      await connection.query(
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
          performance.performance_id,
          prediction.predicted_final_score,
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
