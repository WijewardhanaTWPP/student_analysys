const METRIC_CONFIG = {
  assignments_avg: {
    key: "assignments_avg",
    label: "Assignments",
    target: 70,
    strong: 82,
    critical: 45,
    low: 60,
    watch: 70,
    weight: 1
  },
  quizzes_avg: {
    key: "quizzes_avg",
    label: "Quizzes",
    target: 70,
    strong: 82,
    critical: 45,
    low: 60,
    watch: 70,
    weight: 1.05
  },
  attendance_pct: {
    key: "attendance_pct",
    label: "Attendance",
    target: 80,
    strong: 90,
    critical: 55,
    low: 70,
    watch: 80,
    weight: 1.2
  },
  midterm_score: {
    key: "midterm_score",
    label: "Midterm",
    target: 68,
    strong: 80,
    critical: 45,
    low: 58,
    watch: 68,
    weight: 1.25
  },
  study_hours_per_week: {
    key: "study_hours_per_week",
    label: "Study Hours",
    target: 10,
    strong: 14,
    critical: 5,
    low: 8,
    watch: 10,
    weight: 0.8
  }
};

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeRiskProbability(riskProbability) {
  const parsed = toNumber(riskProbability);
  return parsed === null ? 0 : clamp(parsed, 0, 1);
}

function normalizeRiskLabel(riskLevel) {
  return String(riskLevel || "").trim().toLowerCase();
}

function formatNumber(value) {
  if (value === null) {
    return "-";
  }

  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatMetricValue(metricKey, value) {
  if (metricKey === "study_hours_per_week") {
    return `${formatNumber(value)}h/week`;
  }

  return `${formatNumber(value)}%`;
}

function getBand(config, value) {
  if (value === null) {
    return "unknown";
  }

  if (value < config.critical) {
    return "critical";
  }

  if (value < config.low) {
    return "low";
  }

  if (value < config.watch) {
    return "watch";
  }

  if (value >= config.strong) {
    return "strong";
  }

  return "stable";
}

function buildMetricState(metricKey, performanceData) {
  const config = METRIC_CONFIG[metricKey];
  const value = toNumber(performanceData[metricKey]);
  const band = getBand(config, value);
  const gap = value === null ? 0 : Math.max(0, config.target - value);
  const bandBoost =
    band === "critical" ? 20 : band === "low" ? 12 : band === "watch" ? 5 : 0;

  return {
    ...config,
    value,
    band,
    gap,
    priority: gap * config.weight + bandBoost
  };
}

function buildSuggestion(id, priority, text) {
  return { id, priority, text };
}

function addSuggestion(suggestions, suggestion) {
  if (!suggestion || suggestions.some((item) => item.id === suggestion.id)) {
    return;
  }

  suggestions.push(suggestion);
}

function joinMetricLabels(states) {
  if (!states.length) {
    return "";
  }

  if (states.length === 1) {
    return states[0].label.toLowerCase();
  }

  if (states.length === 2) {
    return `${states[0].label.toLowerCase()} and ${states[1].label.toLowerCase()}`;
  }

  return `${states[0].label.toLowerCase()}, ${states[1].label.toLowerCase()}, and ${states[2].label.toLowerCase()}`;
}

function buildPrioritySuggestion(weakStates, riskLabel) {
  if (!weakStates.length) {
    return null;
  }

  const topFocusAreas = weakStates.slice(0, 3);
  const focusText = joinMetricLabels(topFocusAreas);

  if (riskLabel === "high") {
    return buildSuggestion(
      "priority-high",
      140,
      `Priority this term: improve ${focusText} first because they are driving the current high risk.`
    );
  }

  if (riskLabel === "medium" && weakStates.length >= 2) {
    return buildSuggestion(
      "priority-medium",
      118,
      `The fastest improvement should come from lifting ${joinMetricLabels(
        weakStates.slice(0, 2)
      )} first.`
    );
  }

  if (riskLabel === "low-medium" && weakStates.length >= 2) {
    return buildSuggestion(
      "priority-low-medium",
      102,
      `A small lift in ${joinMetricLabels(
        weakStates.slice(0, 2)
      )} would help keep this course from moving into the medium-risk range.`
    );
  }

  return null;
}

function buildCombinationSuggestions(stateMap, riskLabel) {
  const suggestions = [];
  const assignments = stateMap.assignments_avg;
  const quizzes = stateMap.quizzes_avg;
  const attendance = stateMap.attendance_pct;
  const midterm = stateMap.midterm_score;
  const studyHours = stateMap.study_hours_per_week;
  const academicWeakCount = [assignments, quizzes, midterm].filter(
    (item) => item.band === "critical" || item.band === "low"
  ).length;

  if (
    (attendance.band === "critical" || attendance.band === "low") &&
    (quizzes.band === "critical" || quizzes.band === "low")
  ) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "attendance-quizzes",
        132,
        `Attendance and quizzes are both under pressure, so catch up missed lecture content quickly and practice 5 to 10 quiz questions after each class.`
      )
    );
  }

  if (
    (attendance.band === "critical" || attendance.band === "low") &&
    (midterm.band === "critical" || midterm.band === "low")
  ) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "attendance-midterm",
        134,
        `Low attendance and midterm results suggest missed core topics, so review each missed lecture and ask your lecturer or tutor about unclear chapters.`
      )
    );
  }

  if (
    (assignments.band === "critical" || assignments.band === "low") &&
    (studyHours.band === "critical" || studyHours.band === "low")
  ) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "assignments-study",
        126,
        `Your assignment work and study time are both low, so schedule two fixed study blocks before each deadline and finish tasks in smaller steps.`
      )
    );
  }

  if (
    (quizzes.band === "critical" || quizzes.band === "low") &&
    (midterm.band === "critical" || midterm.band === "low")
  ) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "quizzes-midterm",
        136,
        `Quizzes and midterm are both weak, so switch from passive reading to timed practice, past questions, and chapter-by-chapter correction.`
      )
    );
  }

  if (assignments.band === "strong" && (quizzes.band === "critical" || quizzes.band === "low")) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "assignments-strong-quizzes-weak",
        112,
        `Assignments are stronger than quizzes, so turn each assignment topic into short self-tests before the next quiz.`
      )
    );
  }

  if (quizzes.band === "strong" && (midterm.band === "critical" || midterm.band === "low")) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "quizzes-strong-midterm-weak",
        112,
        `Your quiz work is stronger than the midterm, so focus revision on longer exam-style questions instead of only short practice.`
      )
    );
  }

  if (studyHours.band === "strong" && academicWeakCount >= 2) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "hours-strong-results-weak",
        108,
        `You are already studying regularly, so make that time more active with feedback review, past questions, and targeted correction.`
      )
    );
  }

  if (attendance.band === "strong" && academicWeakCount >= 2) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "attendance-strong-results-weak",
        104,
        `Attendance is a strength, so use class notes and lecturer examples more actively during revision to lift marks.`
      )
    );
  }

  if (riskLabel === "high" && academicWeakCount >= 3) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "high-risk-multi-area",
        130,
        `Do not try to fix everything at once; focus on the two weakest areas first and track improvement each week.`
      )
    );
  }

  return suggestions;
}

function buildAssignmentsSuggestion(assignments, quizzes) {
  if (assignments.band === "strong" || assignments.band === "stable") {
    return null;
  }

  if (assignments.band === "critical") {
    return buildSuggestion(
      "assignments-critical",
      116,
      `Assignments are at ${formatMetricValue(
        assignments.key,
        assignments.value
      )}, so start earlier, submit every task on time, and use feedback before the next submission.`
    );
  }

  if (quizzes.value !== null && assignments.value !== null && quizzes.value > assignments.value + 10) {
    return buildSuggestion(
      "assignments-lower-than-quizzes",
      98,
      `Assignments are lower than your quizzes, so turn feedback into a short checklist before you begin the next task.`
    );
  }

  return buildSuggestion(
    "assignments-general",
    94,
    `Assignments are at ${formatMetricValue(
      assignments.key,
      assignments.value
    )}, so improve completion, submit on time, and review feedback for repeated mistakes.`
  );
}

function buildQuizzesSuggestion(quizzes, assignments) {
  if (quizzes.band === "strong" || quizzes.band === "stable") {
    return null;
  }

  if (quizzes.band === "critical") {
    return buildSuggestion(
      "quizzes-critical",
      118,
      `Quizzes are at ${formatMetricValue(
        quizzes.key,
        quizzes.value
      )}, so do short timed practice every week, revise weak topics, and use past questions.`
    );
  }

  if (assignments.band === "strong" || assignments.band === "stable") {
    return buildSuggestion(
      "quizzes-lower-than-assignments",
      96,
      `Quizzes are weaker than your assignments, so convert each completed topic into a quick self-test before the next quiz.`
    );
  }

  return buildSuggestion(
    "quizzes-general",
    94,
    `Quizzes are at ${formatMetricValue(
      quizzes.key,
      quizzes.value
    )}, so add more quiz practice, revise weak topics, and review mistakes after each test.`
  );
}

function buildAttendanceSuggestion(attendance) {
  if (attendance.band === "strong" || attendance.band === "stable") {
    return null;
  }

  if (attendance.band === "critical") {
    return buildSuggestion(
      "attendance-critical",
      122,
      `Attendance is ${formatMetricValue(
        attendance.key,
        attendance.value
      )}, so aim for at least 75% and catch up any missed lecture before the next class.`
    );
  }

  return buildSuggestion(
    "attendance-general",
    108,
    `Attendance is ${formatMetricValue(
      attendance.key,
      attendance.value
    )}, so attend classes more regularly and avoid missing lectures that carry key examples.`
  );
}

function buildMidtermSuggestion(midterm, quizzes) {
  if (midterm.band === "strong" || midterm.band === "stable") {
    return null;
  }

  if (midterm.band === "critical") {
    return buildSuggestion(
      "midterm-critical",
      124,
      `Midterm is at ${formatMetricValue(
        midterm.key,
        midterm.value
      )}, so revise the weakest chapters first and get help from your lecturer or tutor early.`
    );
  }

  if (quizzes.band === "strong" || quizzes.band === "stable") {
    return buildSuggestion(
      "midterm-lower-than-quizzes",
      102,
      `Midterm is weaker than your quizzes, so spend revision on longer written problems and weak chapters, not only short recall practice.`
    );
  }

  return buildSuggestion(
    "midterm-general",
    100,
    `Midterm is at ${formatMetricValue(
      midterm.key,
      midterm.value
    )}, so revise weak chapters and ask for support on the topics you keep missing.`
  );
}

function buildStudyHoursSuggestion(studyHours, academicAverage) {
  if (studyHours.band === "strong" || studyHours.band === "stable") {
    return null;
  }

  const recommendedIncrease = Math.min(
    4,
    Math.max(2, Math.ceil((studyHours.target - (studyHours.value ?? 0)) / 2) * 2)
  );

  if (academicAverage >= 70 && studyHours.band === "watch") {
    return buildSuggestion(
      "study-hours-maintain",
      84,
      `Study time is ${formatMetricValue(
        studyHours.key,
        studyHours.value
      )}, so add ${recommendedIncrease} more hours to protect your current progress.`
    );
  }

  return buildSuggestion(
    "study-hours-general",
    90,
    `Study time is ${formatMetricValue(
      studyHours.key,
      studyHours.value
    )}, so add about ${recommendedIncrease} more hours each week with a fixed study schedule.`
  );
}

function buildPositiveSuggestions(states, weakStates, strongestState, riskLabel) {
  const suggestions = [];

  if (riskLabel === "low") {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "positive-low-risk",
        88,
        `You are doing well overall in this course, especially in ${strongestState.label.toLowerCase()}.`
      )
    );
  }

  if (!weakStates.length) {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "positive-all-strong",
        84,
        `Keep your current routine steady and continue reviewing feedback so these strong results stay consistent.`
      )
    );
  }

  const studyHours = states.study_hours_per_week;
  const attendance = states.attendance_pct;

  if (attendance.band === "strong") {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "positive-attendance",
        78,
        `Your attendance is a strength, so keep that routine and use class explanations as part of your weekly revision.`
      )
    );
  }

  if (studyHours.band === "strong") {
    addSuggestion(
      suggestions,
      buildSuggestion(
        "positive-hours",
        76,
        `Your study routine is already solid, so keep it structured and focused on the topics that are least secure.`
      )
    );
  }

  return suggestions;
}

export function generateSuggestions(performanceData, riskProbability, riskLevel) {
  if (!performanceData || !riskLevel) {
    return [];
  }

  const normalizedRiskLabel = normalizeRiskLabel(riskLevel);
  const normalizedRiskProbability = normalizeRiskProbability(riskProbability);
  const states = Object.keys(METRIC_CONFIG).reduce((accumulator, metricKey) => {
    accumulator[metricKey] = buildMetricState(metricKey, performanceData);
    return accumulator;
  }, {});
  const stateList = Object.values(states);
  const weakStates = [...stateList]
    .filter((item) => item.band === "critical" || item.band === "low" || item.band === "watch")
    .sort((left, right) => right.priority - left.priority);
  const strongestState =
    [...stateList]
      .filter((item) => item.value !== null)
      .sort((left, right) => {
        if (right.band === "strong" && left.band !== "strong") {
          return 1;
        }

        if (left.band === "strong" && right.band !== "strong") {
          return -1;
        }

        return right.value - left.value;
      })[0] || states.assignments_avg;
  const academicValues = [
    states.assignments_avg.value,
    states.quizzes_avg.value,
    states.midterm_score.value
  ].filter((value) => value !== null);
  const academicAverage = academicValues.length
    ? academicValues.reduce((sum, value) => sum + value, 0) / academicValues.length
    : 0;
  const suggestions = [];

  addSuggestion(suggestions, buildPrioritySuggestion(weakStates, normalizedRiskLabel));

  buildCombinationSuggestions(states, normalizedRiskLabel).forEach((suggestion) => {
    addSuggestion(suggestions, suggestion);
  });

  [
    buildMidtermSuggestion(states.midterm_score, states.quizzes_avg),
    buildAttendanceSuggestion(states.attendance_pct),
    buildQuizzesSuggestion(states.quizzes_avg, states.assignments_avg),
    buildAssignmentsSuggestion(states.assignments_avg, states.quizzes_avg),
    buildStudyHoursSuggestion(states.study_hours_per_week, academicAverage)
  ].forEach((suggestion) => {
    addSuggestion(suggestions, suggestion);
  });

  buildPositiveSuggestions(states, weakStates, strongestState, normalizedRiskLabel).forEach(
    (suggestion) => {
      addSuggestion(suggestions, suggestion);
    }
  );

  const maxSuggestions =
    normalizedRiskLabel === "high" || normalizedRiskProbability >= 0.7
      ? 4
      : normalizedRiskLabel === "medium" || normalizedRiskProbability >= 0.45
      ? 3
      : normalizedRiskLabel === "low-medium" || normalizedRiskProbability >= 0.2
      ? 2
      : weakStates.length <= 1
      ? 3
      : 2;

  return suggestions
    .sort((left, right) => right.priority - left.priority)
    .slice(0, maxSuggestions)
    .map((item) => item.text);
}
