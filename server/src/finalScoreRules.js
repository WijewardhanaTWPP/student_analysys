const STUDY_REFERENCE_HOURS = 30;
const STUDY_CURVE_EXPONENT = 0.62;

const ACADEMIC_CORE_WEIGHTS = {
  assignments: 0.4,
  quizzes: 0.36,
  midterm: 0.24
};

const BASELINE_WEIGHTS = {
  academicCore: 0.85,
  attendance: 0.11,
  study: 0.04
};

const ENGAGEMENT_WEIGHTS = {
  attendance: 0.78,
  study: 0.22
};

const CORE_ACADEMIC_WEAKNESS_SETTINGS = {
  lowScoreThreshold: 60,
  veryLowScoreThreshold: 50,
  lowCountPenaltyMax: 3.2,
  veryLowCountPenaltyMax: 3.6
};

const MIDTERM_COLLAPSE_SETTINGS = {
  courseworkStrongStart: 76,
  courseworkStrongEnd: 92,
  negativeTrendStart: 14,
  negativeTrendEnd: 36,
  weakMidtermStart: 50,
  weakMidtermEnd: 68,
  gapStart: 20,
  gapEnd: 42,
  maxPenalty: 10
};

const STRONG_ACADEMIC_THRESHOLD = 80;
const WEAK_ACADEMIC_THRESHOLD = 55;
const DEFAULT_EXPLANATION =
  "Final score estimated with advanced rules that prioritize assignments, quizzes, and attendance. " +
  "Midterm performance validates the academic trend, and study hours act only as a capped modifier.";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function toBoundedScore(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return clamp(parsed, 0, 100);
}

function toPositiveNumber(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(parsed, 0);
}

function roundTo(value, digits) {
  return Number(value.toFixed(digits));
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function scaleBetween(value, start, end) {
  if (end <= start) {
    return value >= end ? 1 : 0;
  }

  return clamp01((value - start) / (end - start));
}

function inverseScale(value, start, end) {
  return 1 - scaleBetween(value, start, end);
}

// Early hours matter the most, and the curve gradually flattens as study time rises toward 30 hours.
function normalizeStudyHours(hours) {
  const effectiveHours = clamp(toPositiveNumber(hours), 0, STUDY_REFERENCE_HOURS);
  const normalizedRatio = effectiveHours / STUDY_REFERENCE_HOURS;

  return Math.pow(normalizedRatio, STUDY_CURVE_EXPONENT) * 100;
}

function classifyAcademicBand(value) {
  if (value < 45) return "weak";
  if (value < 60) return "fragile";
  if (value < 75) return "developing";
  if (value < 88) return "strong";
  return "excellent";
}

function classifyAttendanceBand(value) {
  if (value < 55) return "low";
  if (value < 75) return "watch";
  if (value < 90) return "steady";
  return "strong";
}

function classifyStudyBand(value) {
  if (value < 25) return "low";
  if (value < 55) return "limited";
  if (value < 78) return "steady";
  if (value < 92) return "strong";
  return "very-strong";
}

function addReason(reasons, magnitude, text) {
  if (magnitude < 0.35) {
    return;
  }

  reasons.push({ priority: roundTo(magnitude, 4), text });
}

function buildExplanation(reasons) {
  const uniqueReasons = [];

  reasons
    .sort((left, right) => right.priority - left.priority)
    .forEach((reason) => {
      if (!uniqueReasons.includes(reason.text)) {
        uniqueReasons.push(reason.text);
      }
    });

  if (!uniqueReasons.length) {
    return DEFAULT_EXPLANATION;
  }

  return `Final score estimated with advanced rules: ${uniqueReasons.slice(0, 3).join("; ")}.`;
}

function deriveFeatures(performance) {
  const assignmentsAvg = toBoundedScore(performance.assignments_avg);
  const quizzesAvg = toBoundedScore(performance.quizzes_avg);
  const attendancePct = toBoundedScore(performance.attendance_pct);
  const midtermScore = toBoundedScore(performance.midterm_score);
  const rawStudyHours = toPositiveNumber(performance.study_hours_per_week);
  const effectiveStudyHours = clamp(rawStudyHours, 0, STUDY_REFERENCE_HOURS);
  const studyHoursScore = normalizeStudyHours(effectiveStudyHours);

  const academicValues = [assignmentsAvg, quizzesAvg, midtermScore];
  const courseworkAverage = average([assignmentsAvg, quizzesAvg]);
  const academicCore =
    assignmentsAvg * ACADEMIC_CORE_WEIGHTS.assignments +
    quizzesAvg * ACADEMIC_CORE_WEIGHTS.quizzes +
    midtermScore * ACADEMIC_CORE_WEIGHTS.midterm;
  const dominantAcademicAverage = average(academicValues);
  const priorityAverage = average([assignmentsAvg, quizzesAvg, attendancePct]);
  const engagementScore =
    attendancePct * ENGAGEMENT_WEIGHTS.attendance +
    studyHoursScore * ENGAGEMENT_WEIGHTS.study;
  const academicMin = Math.min(...academicValues);
  const academicMax = Math.max(...academicValues);
  const consistencyGap = academicMax - academicMin;
  const trendDelta = midtermScore - courseworkAverage;
  const strongAcademicCount = academicValues.filter(
    (value) => value >= STRONG_ACADEMIC_THRESHOLD
  ).length;
  const weakAcademicCount = academicValues.filter(
    (value) => value <= WEAK_ACADEMIC_THRESHOLD
  ).length;
  const lowCoreAcademicCount = academicValues.filter(
    (value) => value < CORE_ACADEMIC_WEAKNESS_SETTINGS.lowScoreThreshold
  ).length;
  const veryLowCoreAcademicCount = academicValues.filter(
    (value) => value < CORE_ACADEMIC_WEAKNESS_SETTINGS.veryLowScoreThreshold
  ).length;

  return {
    assignmentsAvg,
    quizzesAvg,
    attendancePct,
    midtermScore,
    rawStudyHours,
    effectiveStudyHours,
    studyHoursScore,
    courseworkAverage,
    academicCore,
    dominantAcademicAverage,
    priorityAverage,
    engagementScore,
    academicValues,
    academicMin,
    academicMax,
    consistencyGap,
    trendDelta,
    strongAcademicCount,
    weakAcademicCount,
    lowCoreAcademicCount,
    veryLowCoreAcademicCount,
    academicBand: classifyAcademicBand(academicCore),
    attendanceBand: classifyAttendanceBand(attendancePct),
    studyBand: classifyStudyBand(studyHoursScore)
  };
}

function computeBaselineScore(features) {
  return (
    features.academicCore * BASELINE_WEIGHTS.academicCore +
    features.attendancePct * BASELINE_WEIGHTS.attendance +
    features.studyHoursScore * BASELINE_WEIGHTS.study
  );
}

function computeScenarioModifiers(features, reasons) {
  // Coursework remains the strongest ongoing evidence in the middle of the semester.
  const strongCourseworkBonus = 4.2 * scaleBetween(features.courseworkAverage, 76, 95);
  const weakCourseworkPenalty = 6.4 * inverseScale(features.courseworkAverage, 44, 66);

  // Midterm acts as a recovery/validation signal rather than replacing the coursework trend.
  const midtermRecoveryBonus =
    scaleBetween(features.trendDelta, 5, 24) *
    (1.4 + 2.0 * inverseScale(features.courseworkAverage, 54, 76));
  const midtermWarningPenalty =
    scaleBetween(-features.trendDelta, 5, 24) *
    (1.7 + 2.1 * scaleBetween(features.courseworkAverage, 68, 90));
  // Strong coursework followed by a weak midterm is a separate warning pattern and should pull harder.
  const midtermCollapsePenalty =
    MIDTERM_COLLAPSE_SETTINGS.maxPenalty *
    scaleBetween(
      features.courseworkAverage,
      MIDTERM_COLLAPSE_SETTINGS.courseworkStrongStart,
      MIDTERM_COLLAPSE_SETTINGS.courseworkStrongEnd
    ) *
    scaleBetween(
      -features.trendDelta,
      MIDTERM_COLLAPSE_SETTINGS.negativeTrendStart,
      MIDTERM_COLLAPSE_SETTINGS.negativeTrendEnd
    ) *
    inverseScale(
      features.midtermScore,
      MIDTERM_COLLAPSE_SETTINGS.weakMidtermStart,
      MIDTERM_COLLAPSE_SETTINGS.weakMidtermEnd
    ) *
    scaleBetween(
      features.consistencyGap,
      MIDTERM_COLLAPSE_SETTINGS.gapStart,
      MIDTERM_COLLAPSE_SETTINGS.gapEnd
    );

  // Consistency increases confidence, while split academic signals keep the estimate conservative.
  const alignmentBonus =
    1.8 *
    scaleBetween(features.academicMin, 72, 92) *
    inverseScale(features.consistencyGap, 8, 26);
  const fragilityPenalty =
    2.6 *
    inverseScale(features.academicMin, 42, 66) *
    scaleBetween(features.consistencyGap, 16, 46);
  const extremeSplitPenalty =
    1.35 *
    inverseScale(features.academicMin, 38, 58) *
    scaleBetween(features.academicMax, 82, 100);
  // If one or two core academic scores are weak, pull the estimate down more than before.
  const lowCoreAcademicPenalty =
    CORE_ACADEMIC_WEAKNESS_SETTINGS.lowCountPenaltyMax *
    scaleBetween(features.lowCoreAcademicCount, 0, 2) *
    (0.72 + 0.28 * inverseScale(features.academicMin, 48, 66));
  const veryLowCoreAcademicPenalty =
    CORE_ACADEMIC_WEAKNESS_SETTINGS.veryLowCountPenaltyMax *
    scaleBetween(features.veryLowCoreAcademicCount, 0, 2) *
    (0.68 + 0.32 * inverseScale(features.academicMin, 35, 52));

  // Attendance behaves like a reliability signal, and study hours only provide a small bounded nudge.
  const attendanceSupportBonus =
    1.6 *
    scaleBetween(features.attendancePct, 84, 100) *
    scaleBetween(features.academicCore, 66, 90);
  const attendanceReliabilityPenalty =
    5.0 *
    inverseScale(features.attendancePct, 54, 80) *
    (0.6 + 0.4 * inverseScale(features.academicCore, 70, 90));
  const studyBonus =
    1.35 *
    scaleBetween(features.studyHoursScore, 55, 92) *
    (0.75 + 0.25 * scaleBetween(features.academicCore, 60, 88));
  const studyPenalty =
    1.55 *
    inverseScale(features.studyHoursScore, 18, 44) *
    (0.75 + 0.25 * inverseScale(features.academicCore, 68, 88));

  addReason(
    reasons,
    strongCourseworkBonus,
    "strong assignment and quiz performance anchored the estimate"
  );
  addReason(
    reasons,
    weakCourseworkPenalty,
    "weak assignment and quiz performance kept the estimate conservative"
  );
  addReason(
    reasons,
    midtermRecoveryBonus,
    "the midterm provided a meaningful recovery signal"
  );
  if (midtermCollapsePenalty >= 0.6) {
    addReason(
      reasons,
      midtermCollapsePenalty,
      "strong coursework was moderated because the midterm was a significant warning signal"
    );
  } else {
    addReason(
      reasons,
      midtermWarningPenalty,
      "the midterm trailed the coursework trend and reduced confidence"
    );
  }
  addReason(
    reasons,
    alignmentBonus,
    "the academic measures were well aligned, which improved confidence"
  );
  addReason(
    reasons,
    Math.max(fragilityPenalty, extremeSplitPenalty),
    "mixed academic signals kept the estimate cautious"
  );
  addReason(
    reasons,
    lowCoreAcademicPenalty + veryLowCoreAcademicPenalty,
    "one or more core academic scores were weak and pulled the estimate down"
  );
  addReason(
    reasons,
    attendanceReliabilityPenalty,
    "attendance reduced the estimate as a reliability signal"
  );
  addReason(
    reasons,
    attendanceSupportBonus,
    "strong attendance supported the estimate without dominating it"
  );
  addReason(
    reasons,
    studyBonus,
    "steady study habits added only a small positive adjustment"
  );
  addReason(
    reasons,
    studyPenalty,
    "low study time slightly limited the estimate"
  );

  return (
    strongCourseworkBonus -
    weakCourseworkPenalty +
    midtermRecoveryBonus -
    midtermWarningPenalty +
    -midtermCollapsePenalty +
    alignmentBonus -
    fragilityPenalty -
    extremeSplitPenalty +
    -lowCoreAcademicPenalty +
    -veryLowCoreAcademicPenalty +
    attendanceSupportBonus -
    attendanceReliabilityPenalty +
    studyBonus -
    studyPenalty
  );
}

function applyGuardrails(score, features, reasons) {
  let adjustedScore = score;

  // Strong academic evidence should remain the main driver even if engagement is imperfect.
  const strongEvidenceStrength =
    scaleBetween(features.academicCore, 78, 92) *
    scaleBetween(features.academicMin, 68, 86) *
    (0.7 + 0.15 * Math.max(features.strongAcademicCount - 1, 0));
  const protectionAnchor = features.academicCore * 0.65 + features.academicMin * 0.35;
  const protectedFloor =
    protectionAnchor -
    1.6 -
    3.2 * inverseScale(features.attendancePct, 50, 78) -
    1.2 * inverseScale(features.studyHoursScore, 18, 44);

  if (strongEvidenceStrength > 0 && adjustedScore < protectedFloor) {
    const protectionLift = (protectedFloor - adjustedScore) * strongEvidenceStrength;
    adjustedScore += protectionLift;
    addReason(
      reasons,
      protectionLift + 0.6 * strongEvidenceStrength,
      "strong academic evidence outweighed weaker engagement signals"
    );
  }

  // Engagement can support a weak profile, but it cannot turn weak academic evidence into a strong result.
  const weakEvidenceStrength =
    inverseScale(features.academicCore, 58, 68) *
    inverseScale(features.courseworkAverage, 52, 66) *
    (0.7 + 0.15 * Math.max(features.weakAcademicCount - 1, 0));
  const protectedCeiling =
    features.academicCore +
    4.5 +
    2.6 * scaleBetween(features.trendDelta, 5, 24) +
    1.4 * scaleBetween(features.attendancePct, 84, 100) +
    0.8 * scaleBetween(features.studyHoursScore, 72, 100);

  if (weakEvidenceStrength > 0 && adjustedScore > protectedCeiling) {
    const ceilingDrop = (adjustedScore - protectedCeiling) * weakEvidenceStrength;
    adjustedScore -= ceilingDrop;
    addReason(
      reasons,
      ceilingDrop + 0.6 * weakEvidenceStrength,
      "good attendance and study habits could not fully offset weak academic results"
    );
  }

  return adjustedScore;
}

function estimateFinalScoreDetails(performance) {
  const features = deriveFeatures(performance);
  const reasons = [];

  let predictedFinalScore = computeBaselineScore(features);
  predictedFinalScore += computeScenarioModifiers(features, reasons);
  predictedFinalScore = applyGuardrails(predictedFinalScore, features, reasons);
  predictedFinalScore = roundTo(clamp(predictedFinalScore, 0, 100), 2);

  return {
    predicted_final_score: predictedFinalScore,
    explanation: buildExplanation(reasons)
  };
}

function estimateFinalScore(performance) {
  return estimateFinalScoreDetails(performance).predicted_final_score;
}

module.exports = {
  estimateFinalScore,
  estimateFinalScoreDetails
};
