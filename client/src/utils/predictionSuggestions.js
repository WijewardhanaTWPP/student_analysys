// Advanced rule-based suggestion engine.
// Goals: maximum accuracy via multi-signal reasoning, deep personalization
// using the student's own history + peer context, and a warm, human tone.

const METRIC_CONFIG = {
  assignments_avg: {
    key: "assignments_avg",
    label: "Assignments",
    shortLabel: "assignments",
    target: 70,
    strong: 82,
    critical: 45,
    low: 60,
    watch: 70,
    weight: 1.0,
    riskImpact: 0.9,
    max: 100,
    unit: "%",
    family: "coursework"
  },
  quizzes_avg: {
    key: "quizzes_avg",
    label: "Quizzes",
    shortLabel: "quizzes",
    target: 70,
    strong: 82,
    critical: 45,
    low: 60,
    watch: 70,
    weight: 1.05,
    riskImpact: 1.0,
    max: 100,
    unit: "%",
    family: "coursework"
  },
  attendance_pct: {
    key: "attendance_pct",
    label: "Attendance",
    shortLabel: "attendance",
    target: 80,
    strong: 90,
    critical: 55,
    low: 70,
    watch: 80,
    weight: 1.2,
    riskImpact: 1.1,
    max: 100,
    unit: "%",
    family: "engagement"
  },
  midterm_score: {
    key: "midterm_score",
    label: "Midterm",
    shortLabel: "midterm",
    target: 68,
    strong: 80,
    critical: 45,
    low: 58,
    watch: 68,
    weight: 1.25,
    riskImpact: 1.3,
    max: 100,
    unit: "%",
    family: "exam"
  },
  study_hours_per_week: {
    key: "study_hours_per_week",
    label: "Study Hours",
    shortLabel: "study hours",
    target: 10,
    strong: 14,
    critical: 5,
    low: 8,
    watch: 10,
    weight: 0.8,
    riskImpact: 0.6,
    max: 40,
    unit: "h/week",
    family: "engagement"
  }
};

const RISK_RANK = { low: 0, "low-medium": 1, medium: 2, high: 3 };
const RISK_LABEL_ORDER = ["low", "low-medium", "medium", "high"];

const ENCOURAGE_OPENERS = {
  high: [
    "I won't sugar-coat it — the picture is tough this term, but it is fixable",
    "Stay with me — the numbers are heavy, but the lever to move them is clear"
  ],
  medium: [
    "Here's the honest read",
    "Let's break it down together"
  ],
  "low-medium": [
    "You're closer to safe ground than the label suggests",
    "Good news — you're nearly out of the warning zone"
  ],
  low: [
    "Strong term overall",
    "You're in a good spot"
  ]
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
  if (value === null || value === undefined) return "-";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatMetricValue(metricKey, value) {
  if (metricKey === "study_hours_per_week") return `${formatNumber(value)}h/week`;
  return `${formatNumber(value)}%`;
}

function formatPointGap(metricKey, gap) {
  const rounded = Math.max(1, Math.round(gap));
  if (metricKey === "study_hours_per_week") {
    return `${rounded} more hour${rounded === 1 ? "" : "s"} per week`;
  }
  return `${rounded} point${rounded === 1 ? "" : "s"}`;
}

function getBand(config, value) {
  if (value === null) return "unknown";
  if (value < config.critical) return "critical";
  if (value < config.low) return "low";
  if (value < config.watch) return "watch";
  if (value >= config.strong) return "strong";
  return "stable";
}

function getNextBandThreshold(config, value) {
  if (value === null) return null;
  if (value < config.critical) return { name: "low", threshold: config.critical };
  if (value < config.low) return { name: "watch", threshold: config.low };
  if (value < config.watch) return { name: "stable", threshold: config.watch };
  if (value < config.strong) return { name: "strong", threshold: config.strong };
  return null;
}

function pickEncourager(riskLabel, seed = 0) {
  const list = ENCOURAGE_OPENERS[riskLabel] || ENCOURAGE_OPENERS.medium;
  return list[seed % list.length];
}

function getNamePrefix(studentName) {
  const trimmed = String(studentName || "").trim();
  return trimmed ? `${trimmed}, ` : "";
}

function capitalizeFirst(text) {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function joinMetricLabels(states) {
  const labels = states.map((item) => item.shortLabel);
  if (!labels.length) return "";
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

function isWeak(state) {
  return state.band === "critical" || state.band === "low" || state.band === "watch";
}

function isStrong(state) {
  return state.band === "strong" || state.band === "stable";
}

// ---------- Historical & peer signals ----------

function buildHistoricalSeries(performanceData, historicalRows) {
  if (!Array.isArray(historicalRows) || !historicalRows.length) return null;
  const courseId = performanceData.course_id;
  const currentTermSort = `${performanceData.academic_year || ""}-${performanceData.term_id || ""}`;
  const sameCourse = historicalRows
    .filter((row) => {
      if (row.performance_id === performanceData.performance_id) return false;
      if (courseId && row.course_id !== courseId) return false;
      const rowSort = `${row.academic_year || ""}-${row.term_id || ""}`;
      return rowSort < currentTermSort;
    })
    .sort((left, right) => {
      const leftSort = `${left.academic_year || ""}-${left.term_id || ""}`;
      const rightSort = `${right.academic_year || ""}-${right.term_id || ""}`;
      return rightSort.localeCompare(leftSort);
    });
  return sameCourse.length ? sameCourse : null;
}

function linearSlope(values) {
  // values are ordered most-recent-first; reverse for time-ascending regression.
  if (!values || values.length < 2) return 0;
  const ascending = [...values].reverse();
  const n = ascending.length;
  const meanX = (n - 1) / 2;
  const meanY = ascending.reduce((sum, value) => sum + value, 0) / n;
  let numerator = 0;
  let denominator = 0;
  ascending.forEach((value, index) => {
    numerator += (index - meanX) * (value - meanY);
    denominator += (index - meanX) ** 2;
  });
  return denominator === 0 ? 0 : numerator / denominator;
}

function variance(values) {
  if (!values || values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
}

function analyzeMetricTrend(metricKey, currentValue, historicalSeries) {
  if (currentValue === null || !historicalSeries) return null;
  const values = historicalSeries
    .map((row) => toNumber(row[metricKey]))
    .filter((value) => value !== null);
  if (!values.length) return null;

  const previous = values[0];
  const delta = currentValue - previous;
  const fullSeries = [currentValue, ...values];
  const slope = linearSlope(fullSeries);
  const volatility = Math.sqrt(variance(fullSeries));
  const longRunStagnant =
    values.length >= 2 &&
    values.slice(0, 2).every((value) => Math.abs(value - currentValue) <= 5);

  let direction = "flat";
  if (delta >= 6) direction = "up";
  else if (delta <= -6) direction = "down";

  return { previous, delta, direction, history: values, slope, volatility, longRunStagnant };
}

function buildPeerSummary(performanceData, peerRows) {
  if (!Array.isArray(peerRows) || !peerRows.length) return null;
  const courseId = performanceData.course_id;
  const peers = peerRows.filter((row) => row.course_id !== courseId);
  if (!peers.length) return null;

  const summary = {};
  Object.keys(METRIC_CONFIG).forEach((metricKey) => {
    const values = peers
      .map((row) => toNumber(row[metricKey]))
      .filter((value) => value !== null);
    if (values.length) {
      const sorted = [...values].sort((left, right) => left - right);
      summary[metricKey] = {
        average: values.reduce((sum, value) => sum + value, 0) / values.length,
        median: sorted[Math.floor(sorted.length / 2)],
        min: sorted[0],
        max: sorted[sorted.length - 1],
        count: values.length
      };
    }
  });

  const riskCounts = peers.reduce((accumulator, row) => {
    const label = normalizeRiskLabel(row.predicted_risk_label);
    if (label) accumulator[label] = (accumulator[label] || 0) + 1;
    return accumulator;
  }, {});

  return { peers, metrics: summary, riskCounts, courseCount: peers.length };
}

// ---------- Composite indices ----------

function performanceIndex(states) {
  // Weighted average of metrics scaled to 0-100 against each metric's "strong" threshold.
  let weightedSum = 0;
  let weightTotal = 0;
  Object.values(states).forEach((state) => {
    if (state.value === null) return;
    const ceiling = Math.max(state.strong, 1);
    const normalized = clamp((state.value / ceiling) * 100, 0, 120);
    weightedSum += normalized * state.weight;
    weightTotal += state.weight;
  });
  return weightTotal === 0 ? null : weightedSum / weightTotal;
}

function projectRiskAfterLift(states, lifts) {
  // Returns the projected performance index if specified metric values were raised.
  const adjusted = { ...states };
  Object.entries(lifts).forEach(([metricKey, newValue]) => {
    if (!adjusted[metricKey]) return;
    adjusted[metricKey] = { ...adjusted[metricKey], value: newValue };
  });
  return performanceIndex(adjusted);
}

function buildMetricState(metricKey, performanceData) {
  const config = METRIC_CONFIG[metricKey];
  const value = toNumber(performanceData[metricKey]);
  const band = getBand(config, value);
  const gap = value === null ? 0 : Math.max(0, config.target - value);
  const bandBoost =
    band === "critical" ? 22 : band === "low" ? 13 : band === "watch" ? 6 : 0;
  return {
    ...config,
    value,
    band,
    gap,
    // Driver score = how much this metric is dragging predicted outcome down.
    driverScore: gap * config.riskImpact + bandBoost,
    priority: gap * config.weight + bandBoost
  };
}

function buildSuggestion(id, priority, text, category = "general", tone = "neutral") {
  return { id, priority, text, category, tone };
}

function addSuggestion(suggestions, suggestion) {
  if (!suggestion || suggestions.some((item) => item.id === suggestion.id)) return;
  suggestions.push(suggestion);
}

// ---------- Suggestion builders ----------

function buildRiskNarrative(
  performanceData,
  riskLabel,
  riskProbability,
  weakStates,
  strongestState,
  namePrefix,
  previousRow,
  perfIndex
) {
  const opener = pickEncourager(riskLabel, Math.floor((riskProbability || 0) * 10));
  const probText =
    riskProbability > 0
      ? ` (model confidence ${Math.round(riskProbability * 100)}%)`
      : "";

  const courseLabel = performanceData.course_code || "this course";
  const riskWord =
    riskLabel === "high"
      ? "high-risk"
      : riskLabel === "medium"
      ? "medium-risk"
      : riskLabel === "low-medium"
      ? "low-medium"
      : riskLabel === "low"
      ? "low-risk"
      : "monitored";

  let deltaPhrase = "";
  if (previousRow && previousRow.predicted_risk_label) {
    const previousLabel = normalizeRiskLabel(previousRow.predicted_risk_label);
    const currentRank = RISK_RANK[riskLabel];
    const previousRank = RISK_RANK[previousLabel];
    if (currentRank !== undefined && previousRank !== undefined && previousLabel !== riskLabel) {
      if (currentRank > previousRank) {
        deltaPhrase = ` Risk has slipped from ${previousLabel} last term to ${riskLabel} this term — let's treat that as something to bounce back from quickly, not as a verdict.`;
      } else if (currentRank < previousRank) {
        deltaPhrase = ` Risk has improved from ${previousLabel} last term to ${riskLabel} now — that's real progress, keep the momentum going.`;
      }
    } else if (previousLabel === riskLabel && (riskLabel === "high" || riskLabel === "medium")) {
      deltaPhrase = ` This is the second term in the ${riskLabel}-risk band — the current routine isn't shifting the number, so the plan needs a real change rather than just more hours.`;
    }
  }

  let focusPhrase = "";
  if (weakStates.length >= 2) {
    focusPhrase = ` The biggest weight on the prediction is coming from ${joinMetricLabels(weakStates.slice(0, 2))}.`;
  } else if (weakStates.length === 1) {
    focusPhrase = ` The single thing pulling the prediction down is ${weakStates[0].shortLabel} at ${formatMetricValue(
      weakStates[0].key,
      weakStates[0].value
    )}.`;
  } else if (strongestState && isStrong(strongestState)) {
    focusPhrase = ` ${capitalizeFirst(strongestState.shortLabel)} is your standout strength at ${formatMetricValue(
      strongestState.key,
      strongestState.value
    )} — that's worth protecting.`;
  }

  const indexPhrase =
    perfIndex !== null
      ? ` Your weighted performance index for this course is around ${Math.round(perfIndex)}/100.`
      : "";

  return buildSuggestion(
    "narrative",
    240,
    `${opener}${namePrefix ? ` — ${namePrefix.replace(/, $/, "")}` : ""}: you're tracking ${riskWord}${probText} for ${courseLabel} this term.${focusPhrase}${deltaPhrase}${indexPhrase}`,
    "narrative",
    riskLabel === "high" ? "critical" : riskLabel === "medium" ? "warn" : riskLabel === "low-medium" ? "warn" : "info"
  );
}

function buildTopDriverSuggestion(states, weakStates, namePrefix) {
  if (!weakStates.length) return null;
  // Rank by driverScore, not just gap, so heavy-impact metrics surface first.
  const ranked = [...weakStates].sort((left, right) => right.driverScore - left.driverScore);
  const top = ranked[0];
  if (!top) return null;

  const next = getNextBandThreshold(top, top.value);
  const lift = next ? next.threshold - top.value : Math.max(5, top.gap);
  const projectedValue = top.value + lift;

  const before = performanceIndex(states);
  const after = projectRiskAfterLift(states, { [top.key]: projectedValue });
  const indexJump =
    before !== null && after !== null ? Math.max(0, Math.round(after - before)) : 0;
  const projectionText =
    indexJump > 0
      ? ` Lifting this one metric to ${formatMetricValue(top.key, projectedValue)} alone would raise your index by roughly ${indexJump} points — usually enough to nudge the predicted band.`
      : "";

  return buildSuggestion(
    "top-driver",
    175,
    `${namePrefix}the highest-leverage move right now is ${top.shortLabel}: it has the largest pull on your predicted outcome. Going from ${formatMetricValue(
      top.key,
      top.value
    )} to ${formatMetricValue(top.key, projectedValue)} (${formatPointGap(top.key, lift)}) is the single change with the biggest payoff.${projectionText}`,
    "target",
    top.band === "critical" ? "critical" : "warn"
  );
}

function buildTrendSuggestion(state, trend, namePrefix) {
  if (!trend) return null;
  const labelLower = state.shortLabel;

  // Slope-based: multi-term decline beats single-term noise.
  if (trend.history.length >= 2 && trend.slope <= -3 && state.band !== "strong") {
    return buildSuggestion(
      `trend-slope-down-${state.key}`,
      160,
      `${capitalizeFirst(labelLower)} has been sliding for several terms (about ${Math.abs(
        Math.round(trend.slope)
      )} points down each term). This isn't a one-off — the underlying habit needs a real reset, not just one good week.`,
      "trend",
      "critical"
    );
  }

  if (trend.history.length >= 2 && trend.slope >= 3 && state.band !== "strong") {
    return buildSuggestion(
      `trend-slope-up-${state.key}`,
      125,
      `${capitalizeFirst(labelLower)} is on a steady multi-term climb (about +${Math.round(
        trend.slope
      )} points per term) — whatever you changed is working. Resist the urge to add new tactics on top; let the current routine compound.`,
      "trend",
      "success"
    );
  }

  if (trend.direction === "down" && Math.abs(trend.delta) >= 8) {
    const dropPoints = Math.round(Math.abs(trend.delta));
    return buildSuggestion(
      `trend-down-${state.key}`,
      155,
      `${capitalizeFirst(labelLower)} fell from ${formatMetricValue(state.key, trend.previous)} last term to ${formatMetricValue(
        state.key,
        state.value
      )} — a ${dropPoints}-point drop. Before adding more work, take 15 minutes to write down what changed (workload, schedule, sleep, study method) — that diagnosis is more useful than extra effort right now.`,
      "trend",
      "critical"
    );
  }

  if (trend.direction === "up" && trend.delta >= 8 && state.band !== "strong") {
    return buildSuggestion(
      `trend-up-${state.key}`,
      120,
      `${capitalizeFirst(labelLower)} climbed from ${formatMetricValue(
        state.key,
        trend.previous
      )} to ${formatMetricValue(state.key, state.value)} — momentum is working. Hold the same routine for two more weeks before changing anything.`,
      "trend",
      "success"
    );
  }

  if (trend.longRunStagnant && (state.band === "critical" || state.band === "low")) {
    return buildSuggestion(
      `trend-stagnant-${state.key}`,
      140,
      `${capitalizeFirst(
        labelLower
      )} has hovered near ${formatMetricValue(state.key, state.value)} for two terms. The current method is not moving it — switch tactic (active recall, past papers, a fixed daily slot) rather than adding hours of the same approach.`,
      "trend",
      "warn"
    );
  }

  if (trend.volatility >= 12 && state.value !== null) {
    return buildSuggestion(
      `trend-volatile-${state.key}`,
      105,
      `${capitalizeFirst(labelLower)} swings a lot term to term (±${Math.round(
        trend.volatility
      )} points). Consistency, not peak effort, is what raises the average — pick one habit you can repeat every single week and protect it.`,
      "trend",
      "info"
    );
  }

  return null;
}

function buildQuantifiedTarget(state) {
  if (state.value === null || state.band === "strong") return null;
  const next = getNextBandThreshold(state, state.value);
  if (!next) return null;
  const gap = next.threshold - state.value;
  if (gap <= 0) return null;

  const bandWord =
    state.band === "critical"
      ? "critical"
      : state.band === "low"
      ? "low"
      : state.band === "watch"
      ? "watch"
      : "stable";
  const tone = state.band === "critical" ? "critical" : state.band === "low" ? "warn" : "info";

  return buildSuggestion(
    `target-${state.key}`,
    125 + (state.band === "critical" ? 10 : 0),
    `Concrete target — ${state.shortLabel}: lift it by ${formatPointGap(state.key, gap)} (from ${formatMetricValue(
      state.key,
      state.value
    )} to ${formatMetricValue(state.key, next.threshold)}) to clear the ${bandWord} band.`,
    "target",
    tone
  );
}

function buildCrossCourseSuggestion(state, peerSummary) {
  if (!peerSummary) return null;
  const peerMetric = peerSummary.metrics[state.key];
  if (!peerMetric || state.value === null) return null;
  const peerAvg = peerMetric.average;
  const diff = peerAvg - state.value;

  if (diff >= 12 && (state.band === "critical" || state.band === "low" || state.band === "watch")) {
    return buildSuggestion(
      `pattern-courseSpecific-${state.key}`,
      130,
      `Your ${state.shortLabel} averages ${formatMetricValue(
        state.key,
        peerAvg
      )} across your other ${peerMetric.count} course${peerMetric.count === 1 ? "" : "s"} this term but only ${formatMetricValue(
        state.key,
        state.value
      )} here — so this isn't a "you" problem, it's specific to this subject. Compare the schedule, workload, and teaching style here against a course where you're doing well.`,
      "pattern",
      "warn"
    );
  }

  if (diff <= -12 && state.band === "strong") {
    return buildSuggestion(
      `pattern-courseStrength-${state.key}`,
      90,
      `${capitalizeFirst(state.shortLabel)} is noticeably stronger here (${formatMetricValue(
        state.key,
        state.value
      )}) than your other-course average (${formatMetricValue(state.key, peerAvg)}). Whatever's working on this course — copy it as a template into the weaker ones.`,
      "strength",
      "success"
    );
  }

  return null;
}

function buildSystemicPatternSuggestion(states, peerSummary) {
  if (!peerSummary) return null;
  const systemic = Object.values(states).filter((state) => {
    if (state.value === null || isStrong(state)) return false;
    const peerMetric = peerSummary.metrics[state.key];
    if (!peerMetric) return false;
    return Math.abs(peerMetric.average - state.value) <= 8 && peerMetric.average < state.target;
  });
  if (systemic.length < 2) return null;
  return buildSuggestion(
    "pattern-systemic",
    122,
    `${capitalizeFirst(joinMetricLabels(systemic.slice(0, 2)))} ${
      systemic.length === 1 ? "is" : "are"
    } weak across your other courses too, not just here — that points to a study-method gap rather than a subject gap. Switch from passive review (reading, highlighting) to active recall (flashcards, timed past questions, teaching the topic out loud) for two weeks and re-measure.`,
    "pattern",
    "warn"
  );
}

function buildExamVsCourseworkPattern(states, namePrefix) {
  const midterm = states.midterm_score;
  const assignments = states.assignments_avg;
  const quizzes = states.quizzes_avg;
  if (!midterm || midterm.value === null) return null;
  if (!assignments || !quizzes) return null;
  if (assignments.value === null && quizzes.value === null) return null;

  const courseworkAvg =
    assignments.value !== null && quizzes.value !== null
      ? (assignments.value + quizzes.value) / 2
      : assignments.value ?? quizzes.value;

  const gap = courseworkAvg - midterm.value;

  if (gap >= 15 && midterm.band !== "strong") {
    return buildSuggestion(
      "pattern-exam-gap",
      138,
      `${namePrefix}your coursework averages around ${formatNumber(courseworkAvg)}% but the midterm came in at ${formatMetricValue(
        midterm.key,
        midterm.value
      )} — a ${Math.round(gap)}-point gap. This pattern usually points to exam-specific issues (timing, anxiety, recall under pressure), not the content itself. Two timed past papers under exam conditions — and reviewing only the wrong answers — will move this faster than re-reading notes.`,
      "pattern",
      "warn"
    );
  }

  if (gap <= -15 && (assignments.band === "critical" || assignments.band === "low" || quizzes.band === "critical" || quizzes.band === "low")) {
    return buildSuggestion(
      "pattern-coursework-gap",
      135,
      `Interesting pattern — your midterm (${formatMetricValue(
        midterm.key,
        midterm.value
      )}) is well above your coursework (~${formatNumber(courseworkAvg)}%). You clearly understand the material; the drag is consistency on weekly work. A single fixed 30-minute slot per day for the next assignment or quiz will likely close most of this gap.`,
      "pattern",
      "info"
    );
  }

  return null;
}

function buildEffortVsOutcomePattern(states, namePrefix) {
  const studyHours = states.study_hours_per_week;
  const quizzes = states.quizzes_avg;
  const midterm = states.midterm_score;
  if (!studyHours || studyHours.value === null) return null;
  const outcomeBand =
    (quizzes && quizzes.band) === "critical" ||
    (quizzes && quizzes.band) === "low" ||
    (midterm && midterm.band) === "critical" ||
    (midterm && midterm.band) === "low";

  if (studyHours.band === "strong" && outcomeBand) {
    return buildSuggestion(
      "pattern-effort-mismatch",
      142,
      `${namePrefix}you're putting in solid hours (${formatMetricValue(
        "study_hours_per_week",
        studyHours.value
      )}) but the results aren't reflecting the effort. That's frustrating, and almost always a method problem rather than a time problem — your hours are likely going into re-reading rather than retrieving. Replace one of your study sessions each week with a closed-book practice quiz, then review only the questions you got wrong.`,
      "pattern",
      "warn"
    );
  }

  if (studyHours.band === "critical" && (quizzes?.band === "strong" || midterm?.band === "strong")) {
    return buildSuggestion(
      "pattern-efficient",
      88,
      `You're getting strong outcomes on very limited study time (${formatMetricValue(
        "study_hours_per_week",
        studyHours.value
      )}) — that's efficient learning. But the buffer is thin: any unexpected week (illness, deadlines elsewhere) will hit your grade hard. Adding even 2 protected hours a week is cheap insurance.`,
      "strength",
      "info"
    );
  }

  return null;
}

function buildAttendanceCausalPattern(states, namePrefix) {
  const attendance = states.attendance_pct;
  const quizzes = states.quizzes_avg;
  const midterm = states.midterm_score;
  if (!attendance || attendance.value === null) return null;
  if (attendance.band !== "critical" && attendance.band !== "low") return null;

  const otherWeak = [quizzes, midterm].filter((state) => state && (state.band === "critical" || state.band === "low"));
  if (!otherWeak.length) return null;

  return buildSuggestion(
    "pattern-attendance-causal",
    150,
    `${namePrefix}attendance at ${formatMetricValue(
      attendance.key,
      attendance.value
    )} is almost certainly driving the dip in ${joinMetricLabels(
      otherWeak
    )} — missed lectures compound week over week because each topic builds on the last. Fixing attendance first usually pulls the others up without separate effort. Aim for zero misses for the next two weeks and reassess.`,
    "pattern",
    "critical"
  );
}

function buildCompoundRiskSuggestion(states, riskLabel) {
  const criticals = Object.values(states).filter((state) => state.band === "critical");
  if (criticals.length < 2) return null;
  const sorted = [...criticals].sort((left, right) => right.driverScore - left.driverScore);
  const leverage = sorted[0];
  if (riskLabel === "high" || criticals.length >= 3) {
    return buildSuggestion(
      "compound-risk",
      150,
      `${criticals.length} of 5 metrics are in the critical band — and these compound during the term, they don't just add up. Fixing them all at once is unrealistic, so put your first two weeks of effort into ${leverage.shortLabel} (highest impact on the predicted outcome) before broadening focus.`,
      "warning",
      "critical"
    );
  }
  return null;
}

function buildSmartActionPlan(weakStates, riskLabel, namePrefix, states) {
  if (!weakStates.length) return null;
  const ranked = [...weakStates].sort((left, right) => right.driverScore - left.driverScore);
  const top = ranked[0];
  const second = ranked[1];

  const weekOneByMetric = {
    assignments_avg: `list every outstanding assignment, sort by due date, and finish the next two by Friday using two 45-minute focused blocks (phone in another room)`,
    quizzes_avg: `solve 5 past quiz questions per day in a fixed 30-minute block — write the textbook section number next to every wrong answer`,
    attendance_pct: `attend every scheduled class this week without exception, and copy any missed notes from a peer within 48 hours`,
    midterm_score: `rebuild a one-page summary of the two weakest chapters and bring three specific questions to your lecturer or tutor`,
    study_hours_per_week: `block two fixed 60-minute study sessions on your calendar this week and protect them like classes`
  };

  const weekTwoByMetric = {
    assignments_avg: `take the feedback from your latest submission and turn the corrections into a one-page checklist for the next task`,
    quizzes_avg: `do one full timed self-test on the toughest topic and review only the questions you got wrong, not the ones you got right`,
    attendance_pct: `talk to your lecturer about any class you genuinely cannot attend and arrange the catch-up material in advance`,
    midterm_score: `complete one full past midterm under exam conditions and grade it strictly against the marking scheme`,
    study_hours_per_week: `add a third 60-minute session and reserve one fixed slot every week for revisiting your weakest topic`
  };

  const week1 = weekOneByMetric[top.key];
  const week2 = second ? weekTwoByMetric[second.key] : weekTwoByMetric[top.key];
  if (!week1) return null;

  const urgencyTone = riskLabel === "high" ? "critical" : riskLabel === "medium" ? "warn" : "info";

  // Quantified expected outcome from the plan, rule-based.
  const proj = {};
  if (top.value !== null) {
    const next = getNextBandThreshold(top, top.value);
    if (next) proj[top.key] = Math.min(top.strong, next.threshold);
  }
  if (second && second.value !== null) {
    const next2 = getNextBandThreshold(second, second.value);
    if (next2) proj[second.key] = Math.min(second.strong, next2.threshold);
  }
  const before = performanceIndex(states);
  const after = projectRiskAfterLift(states, proj);
  const expectation =
    before !== null && after !== null && after - before >= 3
      ? ` If both stick, your performance index moves from about ${Math.round(before)} to ~${Math.round(
          after
        )} — usually enough to drop one risk band.`
      : "";

  return buildSuggestion(
    "action-smart",
    115,
    `${namePrefix}two-week plan — week 1: ${week1}. Week 2: ${week2}. Re-check the numbers at the end of week 2 before changing anything else.${expectation}`,
    "action",
    urgencyTone
  );
}

function buildGoalProjection(states, riskLabel, namePrefix) {
  if (riskLabel === "low") return null;
  const targetLabelIndex = Math.max(0, RISK_RANK[riskLabel] - 1);
  const targetLabel = RISK_LABEL_ORDER[targetLabelIndex];
  if (!targetLabel) return null;

  const before = performanceIndex(states);
  if (before === null) return null;

  const ranked = Object.values(states)
    .filter((state) => state.value !== null && !isStrong(state))
    .sort((left, right) => right.driverScore - left.driverScore)
    .slice(0, 2);
  if (!ranked.length) return null;

  const lifts = {};
  ranked.forEach((state) => {
    const next = getNextBandThreshold(state, state.value);
    if (next) lifts[state.key] = next.threshold;
  });
  const after = projectRiskAfterLift(states, lifts);
  if (after === null || after - before < 3) return null;

  const liftDescriptions = ranked
    .map((state) => {
      const next = getNextBandThreshold(state, state.value);
      if (!next) return null;
      return `${state.shortLabel} to ${formatMetricValue(state.key, next.threshold)}`;
    })
    .filter(Boolean)
    .join(" and ");

  return buildSuggestion(
    "goal-projection",
    132,
    `${namePrefix}goal for next term — to move from ${riskLabel} risk into the ${targetLabel} band, the realistic path is lifting ${liftDescriptions}. That single combination would raise your weighted index from ~${Math.round(
      before
    )} to ~${Math.round(after)}, which is the typical threshold for that band shift.`,
    "target",
    "info"
  );
}

function buildStrengthLeverageSuggestion(states, weakStates) {
  if (!weakStates.length) return null;
  const stateList = Object.values(states);
  const strong = stateList.filter((state) => state.band === "strong");
  if (!strong.length) return null;
  const studyHoursStrong = states.study_hours_per_week.band === "strong";
  const attendanceStrong = states.attendance_pct.band === "strong";
  const focus = weakStates[0].shortLabel;

  if (studyHoursStrong) {
    return buildSuggestion(
      "strength-hours",
      94,
      `Your study time (${formatMetricValue(
        "study_hours_per_week",
        states.study_hours_per_week.value
      )}) is already above target — you don't need more hours. Redirect the strongest 2 hours each week specifically into ${focus}, and don't dilute them across topics.`,
      "strength",
      "success"
    );
  }
  if (attendanceStrong) {
    return buildSuggestion(
      "strength-attendance",
      92,
      `Attendance is a real strength — you're already in the room, that's the hard part. Convert each lecture into 5 active recall questions the same evening, weighted toward ${focus}.`,
      "strength",
      "success"
    );
  }
  return buildSuggestion(
    "strength-general",
    82,
    `${capitalizeFirst(strong[0].shortLabel)} is your anchor here — keep that routine intact while you redirect any new effort into ${focus}.`,
    "strength",
    "success"
  );
}

function buildPositiveLockIn(states, weakStates, riskLabel, namePrefix) {
  if (weakStates.length || riskLabel === "high" || riskLabel === "medium") return null;
  const stateList = Object.values(states);
  const standout =
    stateList
      .filter((state) => state.value !== null)
      .sort((left, right) => (right.value / right.max) - (left.value / left.max))[0] || null;
  return buildSuggestion(
    "positive-lockin",
    80,
    `${namePrefix}every metric is at or above target here${
      standout ? `, with ${standout.shortLabel} leading at ${formatMetricValue(standout.key, standout.value)}` : ""
    }. Lock in the routine for two more weeks before changing anything — consistency is what turns a good term into a habit.`,
    "strength",
    "success"
  );
}

function buildClosingNote(riskLabel, weakStates, namePrefix) {
  if (riskLabel === "high") {
    return buildSuggestion(
      "closing-note",
      40,
      `${namePrefix}one more thing — high-risk doesn't mean failing, it means the trajectory needs a deliberate change now. Pick one item from above this week, not all of them. Small, repeated wins beat heroic catch-up.`,
      "general",
      "info"
    );
  }
  if (riskLabel === "medium" || riskLabel === "low-medium") {
    return buildSuggestion(
      "closing-note",
      35,
      `${namePrefix}you're closer to safe ground than the label suggests. Treat the two weeks ahead as a deliberate experiment — change one thing, measure, then decide.`,
      "general",
      "info"
    );
  }
  if (riskLabel === "low" && !weakStates.length) {
    return buildSuggestion(
      "closing-note",
      30,
      `${namePrefix}nice work this term — protect what's already working before chasing improvements you don't need yet.`,
      "general",
      "success"
    );
  }
  return null;
}

// ---------- Entry point ----------

export function generateSuggestions(performanceData, riskProbability, riskLevel, context = {}) {
  if (!performanceData || !riskLevel) return [];

  const studentName = (context.studentName || "").trim();
  const namePrefix = getNamePrefix(studentName);
  const historicalSeries = buildHistoricalSeries(performanceData, context.historicalRows);
  const peerSummary = buildPeerSummary(performanceData, context.peerRows);
  const previousRow = historicalSeries ? historicalSeries[0] : null;

  const normalizedRiskLabel = normalizeRiskLabel(riskLevel);
  const normalizedRiskProbability = normalizeRiskProbability(riskProbability);

  const states = Object.keys(METRIC_CONFIG).reduce((accumulator, metricKey) => {
    accumulator[metricKey] = buildMetricState(metricKey, performanceData);
    return accumulator;
  }, {});
  const stateList = Object.values(states);
  const weakStates = stateList
    .filter(isWeak)
    .sort((left, right) => right.driverScore - left.driverScore);
  const strongestState =
    [...stateList]
      .filter((state) => state.value !== null)
      .sort((left, right) => {
        if (right.band === "strong" && left.band !== "strong") return 1;
        if (left.band === "strong" && right.band !== "strong") return -1;
        return (right.value / right.max) - (left.value / left.max);
      })[0] || states.assignments_avg;

  const perfIndex = performanceIndex(states);
  const suggestions = [];

  addSuggestion(
    suggestions,
    buildRiskNarrative(
      performanceData,
      normalizedRiskLabel,
      normalizedRiskProbability,
      weakStates,
      strongestState,
      namePrefix,
      previousRow,
      perfIndex
    )
  );

  addSuggestion(suggestions, buildCompoundRiskSuggestion(states, normalizedRiskLabel));
  addSuggestion(suggestions, buildTopDriverSuggestion(states, weakStates, namePrefix));
  addSuggestion(suggestions, buildAttendanceCausalPattern(states, namePrefix));
  addSuggestion(suggestions, buildExamVsCourseworkPattern(states, namePrefix));
  addSuggestion(suggestions, buildEffortVsOutcomePattern(states, namePrefix));

  weakStates.slice(0, 3).forEach((state) => {
    const trend = analyzeMetricTrend(state.key, state.value, historicalSeries);
    addSuggestion(suggestions, buildTrendSuggestion(state, trend, namePrefix));
  });

  weakStates.slice(0, 2).forEach((state) => {
    addSuggestion(suggestions, buildQuantifiedTarget(state));
  });

  weakStates.slice(0, 2).forEach((state) => {
    addSuggestion(suggestions, buildCrossCourseSuggestion(state, peerSummary));
  });

  addSuggestion(suggestions, buildSystemicPatternSuggestion(states, peerSummary));
  addSuggestion(suggestions, buildGoalProjection(states, normalizedRiskLabel, namePrefix));
  addSuggestion(suggestions, buildSmartActionPlan(weakStates, normalizedRiskLabel, namePrefix, states));
  addSuggestion(suggestions, buildStrengthLeverageSuggestion(states, weakStates));
  addSuggestion(suggestions, buildPositiveLockIn(states, weakStates, normalizedRiskLabel, namePrefix));

  Object.values(states).filter(isStrong).slice(0, 1).forEach((state) => {
    addSuggestion(suggestions, buildCrossCourseSuggestion(state, peerSummary));
  });

  addSuggestion(suggestions, buildClosingNote(normalizedRiskLabel, weakStates, namePrefix));

  // Adaptive cap: more depth for higher risk, but never overwhelming.
  const maxSuggestions =
    normalizedRiskLabel === "high" || normalizedRiskProbability >= 0.7
      ? 7
      : normalizedRiskLabel === "medium" || normalizedRiskProbability >= 0.45
      ? 6
      : normalizedRiskLabel === "low-medium" || normalizedRiskProbability >= 0.2
      ? 5
      : weakStates.length <= 1
      ? 3
      : 4;

  // Diversify by category so the user doesn't get 5 trend lines or 5 targets.
  const sorted = suggestions.sort((left, right) => right.priority - left.priority);
  const narrative = sorted.find((item) => item.category === "narrative");
  const closing = sorted.find((item) => item.id === "closing-note");
  const middle = sorted.filter(
    (item) => item.category !== "narrative" && item.id !== "closing-note"
  );

  const seenCategoryCount = {};
  const diversified = [];
  middle.forEach((item) => {
    const limit = item.category === "trend" ? 2 : item.category === "target" ? 2 : 3;
    seenCategoryCount[item.category] = seenCategoryCount[item.category] || 0;
    if (seenCategoryCount[item.category] < limit) {
      diversified.push(item);
      seenCategoryCount[item.category] += 1;
    }
  });

  const reservedForNarrative = narrative ? 1 : 0;
  const reservedForClosing = closing ? 1 : 0;
  const middleSlots = Math.max(0, maxSuggestions - reservedForNarrative - reservedForClosing);
  const finalMiddle = diversified.slice(0, middleSlots);

  const finalList = [
    ...(narrative ? [narrative] : []),
    ...finalMiddle,
    ...(closing ? [closing] : [])
  ];

  return finalList.map((item) => ({
    text: item.text,
    category: item.category,
    tone: item.tone
  }));
}
