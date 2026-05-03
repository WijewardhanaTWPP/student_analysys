const BAND_COLORS = ["#16a34a", "#3f86eb", "#d97706", "#dc2626"];

function compareAcademicYears(leftYear, rightYear) {
  const leftNumber = Number.parseInt(String(leftYear), 10);
  const rightNumber = Number.parseInt(String(rightYear), 10);

  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }

  return String(leftYear).localeCompare(String(rightYear), undefined, {
    numeric: true,
    sensitivity: "base"
  });
}

function compareTerms(left, right) {
  const yearComparison = compareAcademicYears(left.academicYear, right.academicYear);
  if (yearComparison !== 0) {
    return yearComparison;
  }

  return Number(left.termId) - Number(right.termId);
}

export function formatDecimal(value) {
  return Number.isFinite(value) ? value.toFixed(2) : "-";
}

export function formatPercent(value) {
  return Number.isFinite(value) ? `${value.toFixed(1)}%` : "-";
}

export function average(values) {
  if (!values.length) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function buildAcademicScore(row) {
  return average([
    Number(row.assignments_avg),
    Number(row.quizzes_avg),
    Number(row.midterm_score)
  ]);
}

export function buildMetricCards(rows) {
  const academicScores = rows.map(buildAcademicScore);
  const attendanceValues = rows.map((row) => Number(row.attendance_pct));
  const studyHoursValues = rows.map((row) => Number(row.study_hours_per_week));
  const alertCount = rows.filter((row) => Number(row.attendance_pct) < 75).length;

  return [
    {
      label: "Performance Records",
      value: rows.length.toString(),
      note: "Saved rows in student_course_performance"
    },
    {
      label: "Average Academic Score",
      value: formatDecimal(average(academicScores)),
      note: "Mean of assignments, quizzes, and midterm"
    },
    {
      label: "Average Attendance",
      value: formatPercent(average(attendanceValues)),
      note: "Based on attendance_pct"
    },
    {
      label: "Attendance Alert Rate",
      value: rows.length ? formatPercent((alertCount / rows.length) * 100) : "-",
      note: "Share of records with attendance below 75%"
    },
    {
      label: "Average Study Hours",
      value: formatDecimal(average(studyHoursValues)),
      note: "Average study hours per week"
    }
  ];
}

export function groupByCourse(rows) {
  const grouped = new Map();

  rows.forEach((row) => {
    const key = row.course_id;
    const current = grouped.get(key) || {
      key,
      courseCode: row.course_code,
      courseName: row.course_name,
      label: `${row.course_code} - ${row.course_name}`,
      totalAcademic: 0,
      totalAttendance: 0,
      count: 0,
      highRiskCount: 0
    };

    current.totalAcademic += buildAcademicScore(row);
    current.totalAttendance += Number(row.attendance_pct);
    current.count += 1;
    if (row.predicted_risk_label === "High") {
      current.highRiskCount += 1;
    }

    grouped.set(key, current);
  });

  return Array.from(grouped.values())
    .map((item) => ({
      ...item,
      academicAverage: item.totalAcademic / item.count,
      attendanceAverage: item.totalAttendance / item.count
    }))
    .sort((left, right) => right.academicAverage - left.academicAverage);
}

export function groupByTerm(rows) {
  const grouped = new Map();

  rows.forEach((row) => {
    const key = `${row.academic_year}-${row.term_id}`;
    const current = grouped.get(key) || {
      key,
      academicYear: row.academic_year,
      termId: row.term_id,
      label: `${row.academic_year} ${row.term_name}`,
      termName: row.term_name,
      totalAcademic: 0,
      totalAttendance: 0,
      totalStudyHours: 0,
      count: 0
    };

    current.totalAcademic += buildAcademicScore(row);
    current.totalAttendance += Number(row.attendance_pct);
    current.totalStudyHours += Number(row.study_hours_per_week);
    current.count += 1;
    grouped.set(key, current);
  });

  return Array.from(grouped.values())
    .map((item) => ({
      ...item,
      academicAverage: item.totalAcademic / item.count,
      attendanceAverage: item.totalAttendance / item.count,
      studyHoursAverage: item.totalStudyHours / item.count
    }))
    .sort(compareTerms);
}

export function buildDistribution(rows) {
  const buckets = [
    { label: "Strong", min: 75, max: Infinity, count: 0, color: BAND_COLORS[0] },
    { label: "Stable", min: 60, max: 75, count: 0, color: BAND_COLORS[1] },
    { label: "Watch", min: 45, max: 60, count: 0, color: BAND_COLORS[2] },
    { label: "Critical", min: -Infinity, max: 45, count: 0, color: BAND_COLORS[3] }
  ];

  rows.forEach((row) => {
    const score = buildAcademicScore(row);
    const bucket = buckets.find((item) => score >= item.min && score < item.max);
    if (bucket) {
      bucket.count += 1;
    }
  });

  return buckets.map((bucket) => ({
    ...bucket,
    share: rows.length ? (bucket.count / rows.length) * 100 : 0
  }));
}

export function buildRiskBreakdown(rows) {
  const categories = [
    { label: "High", count: 0 },
    { label: "Medium", count: 0 },
    { label: "Low-Medium", count: 0 },
    { label: "Low", count: 0 },
    { label: "Unrated", count: 0 }
  ];
  const categoryMap = new Map(categories.map((item) => [item.label, item]));

  rows.forEach((row) => {
    const label = row.predicted_risk_label || "Unrated";
    const category = categoryMap.get(label) || categoryMap.get("Unrated");
    category.count += 1;
  });

  return categories.map((category) => ({
    ...category,
    share: rows.length ? (category.count / rows.length) * 100 : 0
  }));
}

export function getLatestTerm(rows) {
  if (!rows.length) {
    return null;
  }

  const terms = Array.from(
    new Map(
      rows.map((row) => [
        `${row.academic_year}-${row.term_id}`,
        {
          academicYear: row.academic_year,
          termId: row.term_id,
          termName: row.term_name,
          label: `${row.academic_year} ${row.term_name}`
        }
      ])
    ).values()
  );

  return [...terms].sort((left, right) => compareTerms(right, left))[0] || null;
}

export function maxValue(items, accessor) {
  if (!items.length) {
    return 0;
  }

  return Math.max(...items.map(accessor), 0);
}
