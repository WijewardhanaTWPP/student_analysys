import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { countHighRiskStudents } from "../utils/highRiskStudents";
import {
  buildDistribution,
  buildMetricCards,
  formatDecimal,
  formatPercent,
  groupByCourse,
  groupByTerm,
  maxValue
} from "../utils/dashboardAnalytics";

function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180;

  return {
    x: centerX + radius * Math.cos(angleInRadians),
    y: centerY + radius * Math.sin(angleInRadians)
  };
}

function describeArc(centerX, centerY, radius, startAngle, endAngle) {
  const start = polarToCartesian(centerX, centerY, radius, endAngle);
  const end = polarToCartesian(centerX, centerY, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";

  return [
    `M ${centerX} ${centerY}`,
    `L ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`,
    "Z"
  ].join(" ");
}

function PieChart({ data, total }) {
  if (!data.length || total === 0) {
    return <div className="empty-chart-state">No distribution data for the current filters.</div>;
  }

  let startAngle = 0;

  return (
    <div className="pie-chart-layout">
      <svg className="pie-chart" viewBox="0 0 220 220" aria-label="Performance bands pie chart">
        <circle cx="110" cy="110" fill="#f4f9ff" r="84" />
        {data.map((segment) => {
          const sliceAngle = (segment.count / total) * 360;
          const endAngle = startAngle + sliceAngle;
          const path = describeArc(110, 110, 84, startAngle, endAngle);
          const slice = (
            <path d={path} fill={segment.color} key={segment.label} stroke="#ffffff" strokeWidth="3" />
          );

          startAngle = endAngle;
          return slice;
        })}
        <circle cx="110" cy="110" fill="#ffffff" r="46" />
        <text className="pie-chart-total" textAnchor="middle" x="110" y="104">
          {total}
        </text>
        <text className="pie-chart-caption" textAnchor="middle" x="110" y="126">
          Records
        </text>
      </svg>

      <div className="pie-chart-legend">
        {data.map((segment) => (
          <div className="pie-legend-row" key={segment.label}>
            <span className="legend-dot" style={{ backgroundColor: segment.color }} />
            <div className="pie-legend-copy">
              <strong>{segment.label}</strong>
              <span>
                {segment.count} rows · {formatPercent(segment.share)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function VerticalBarChart({ data, title }) {
  const chartHeight = 220;
  const chartWidth = 520;
  const barWidth = data.length ? 58 : 0;
  const gap = data.length ? 28 : 0;
  const maxBarValue = maxValue(data, (item) => item.value);
  const leftPadding = 18;

  if (!data.length) {
    return <div className="empty-chart-state">No chart data for the current filters.</div>;
  }

  return (
    <div className="bar-chart-shell">
      <svg
        className="bar-chart-svg"
        viewBox={`0 0 ${chartWidth} ${chartHeight + 52}`}
        aria-label={title}
      >
        <line
          stroke="rgba(58, 134, 209, 0.18)"
          strokeWidth="2"
          x1="0"
          x2={chartWidth}
          y1={chartHeight}
          y2={chartHeight}
        />
        {data.map((item, index) => {
          const height = maxBarValue ? (item.value / maxBarValue) * (chartHeight - 32) : 0;
          const x = leftPadding + index * (barWidth + gap);
          const y = chartHeight - height;

          return (
            <g key={item.label}>
              <rect
                fill="url(#barGradient)"
                height={height}
                rx="14"
                ry="14"
                width={barWidth}
                x={x}
                y={y}
              />
              <text className="bar-chart-value" textAnchor="middle" x={x + barWidth / 2} y={y - 8}>
                {formatDecimal(item.value)}
              </text>
              <text className="bar-chart-label" textAnchor="middle" x={x + barWidth / 2} y={chartHeight + 22}>
                {item.shortLabel}
              </text>
            </g>
          );
        })}
        <defs>
          <linearGradient id="barGradient" x1="0%" x2="0%" y1="0%" y2="100%">
            <stop offset="0%" stopColor="#4e98e0" />
            <stop offset="100%" stopColor="#b8dbff" />
          </linearGradient>
        </defs>
      </svg>

      <div className="bar-chart-legend">
        {data.map((item) => (
          <div className="bar-legend-row" key={item.label}>
            <strong>{item.label}</strong>
            <span>{formatDecimal(item.value)} academic avg</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [selectedTerm, setSelectedTerm] = useState("");

  useEffect(() => {
    async function loadPerformance() {
      setStatus("loading");
      setError("");

      try {
        const response = await fetch("/api/performance");
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to load dashboard analytics");
        }

        setRows(data);
        setStatus("success");
      } catch (requestError) {
        setStatus("error");
        setError(requestError.message);
      }
    }

    loadPerformance();
  }, []);

  const yearOptions = Array.from(new Set(rows.map((row) => row.academic_year))).sort();
  const termOptions = Array.from(
    new Map(
      rows
        .filter((row) => !selectedYear || row.academic_year === selectedYear)
        .map((row) => [row.term_id, { term_id: row.term_id, term_name: row.term_name }])
    ).values()
  );

  const filteredRows = rows.filter((row) => {
    if (selectedYear && row.academic_year !== selectedYear) {
      return false;
    }

    if (selectedTerm && String(row.term_id) !== selectedTerm) {
      return false;
    }

    return true;
  });

  const metricCards = buildMetricCards(filteredRows);
  const highRiskStudentCount = countHighRiskStudents(filteredRows);
  const courseMetrics = groupByCourse(filteredRows).slice(0, 5);
  const termMetrics = groupByTerm(filteredRows);
  const distribution = buildDistribution(filteredRows);
  const detailSearchParams = new URLSearchParams();

  if (selectedYear) {
    detailSearchParams.set("year", selectedYear);
  }

  if (selectedTerm) {
    detailSearchParams.set("term", selectedTerm);
  }

  const highRiskDetailsPath = detailSearchParams.toString()
    ? `/students/high-risk?${detailSearchParams.toString()}`
    : "/students/high-risk";
  const courseBarData = courseMetrics.map((course) => ({
    label: course.label,
    shortLabel: course.courseCode || course.label.slice(0, 8),
    value: course.academicAverage
  }));
  const termBarData = termMetrics.slice(-5).map((term) => ({
    label: term.label,
    shortLabel: term.termName || term.label,
    value: term.academicAverage
  }));
  const topCourse = courseMetrics[0] || null;
  const attendanceLeader =
    [...courseMetrics].sort((left, right) => right.attendanceAverage - left.attendanceAverage)[0] ||
    null;
  const courseMaxAcademic = maxValue(courseMetrics, (item) => item.academicAverage);
  const distributionMax = maxValue(distribution, (item) => item.count);

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Analytics</p>
          <h1>Performance Dashboard</h1>
          <p className="hero-copy">
            Visualize key `student_course_performance` trends across academic quality,
            attendance, study effort, and course-level outcomes.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-sky" to="/dashboard/report">
            Report
          </Link>
          <Link className="secondary-button button-tone-amber" to="/">
            Back to Homepage
          </Link>
        </div>
      </header>

      {status === "error" ? (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">{error}</p>
        </section>
      ) : (
        <>
          <section className="table-card dashboard-hero-card">
            <div className="dashboard-hero-layout">
              <div>
                <p className="eyebrow">Overview</p>
                <h2>Student Course Performance Pulse</h2>
                <p className="summary-text dashboard-hero-copy">
                  Track academic consistency, attendance pressure, and course-level outcomes from
                  the latest `student_course_performance` records.
                </p>

                <div className="dashboard-chip-row">
                  <span className="dashboard-chip">
                    {selectedYear ? `Year: ${selectedYear}` : "All Years"}
                  </span>
                  <span className="dashboard-chip">
                    {selectedTerm
                      ? `Term: ${termOptions.find((term) => String(term.term_id) === selectedTerm)?.term_name || "Selected"}`
                      : "All Terms"}
                  </span>
                  <span className="dashboard-chip">
                    {filteredRows.length} performance row{filteredRows.length === 1 ? "" : "s"}
                  </span>
                </div>
              </div>

              <div className="dashboard-spotlight-grid">
                <article className="dashboard-spotlight-card">
                  <p className="prediction-label">Top Academic Course</p>
                  <p className="dashboard-spotlight-title">{topCourse ? topCourse.label : "-"}</p>
                  <p className="prediction-subtext">
                    {topCourse ? `${formatDecimal(topCourse.academicAverage)} academic average` : "No course data yet"}
                  </p>
                </article>

                <article className="dashboard-spotlight-card">
                  <p className="prediction-label">Best Attendance Course</p>
                  <p className="dashboard-spotlight-title">
                    {attendanceLeader ? attendanceLeader.label : "-"}
                  </p>
                  <p className="prediction-subtext">
                    {attendanceLeader
                      ? `${formatPercent(attendanceLeader.attendanceAverage)} attendance average`
                      : "No attendance trend yet"}
                  </p>
                </article>
              </div>
            </div>
          </section>

          <section className="table-card form-card">
            <div className="form-grid filters-grid">
              <label className="field">
                <span>Academic Year</span>
                <select value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)}>
                  <option value="">All academic years</option>
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Term</span>
                <select value={selectedTerm} onChange={(event) => setSelectedTerm(event.target.value)}>
                  <option value="">All terms</option>
                  {termOptions.map((term) => (
                    <option key={term.term_id} value={term.term_id}>
                      {term.term_name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p className="summary-text filter-note">
              Filter the dashboard by academic year and term to focus the analytics.
            </p>
          </section>

          <section className="dashboard-grid">
            {metricCards.map((card) => (
              <article key={card.label} className="dashboard-metric-card">
                <p className="prediction-label">{card.label}</p>
                <p className="dashboard-metric-value">{card.value}</p>
                <p className="prediction-subtext">{card.note}</p>
              </article>
            ))}
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <h2>High Risk Students</h2>
              <span className="pill risk-tone-high">
                {highRiskStudentCount} student{highRiskStudentCount === 1 ? "" : "s"}
              </span>
            </div>
            <p className="summary-text chart-summary">
              Students in the current filter who have at least one saved course prediction marked
              as High risk.
            </p>
            <p className="dashboard-metric-value">{highRiskStudentCount}</p>
            <div className="form-actions dashboard-link-row">
              <Link className="secondary-button button-tone-coral" to={highRiskDetailsPath}>
                View Student Details
              </Link>
            </div>
          </section>

          <section className="dashboard-grid dashboard-grid-wide">
            <section className="table-card">
              <div className="table-toolbar">
                <h2>Performance Band Split</h2>
                <span className="pill">Pie Chart</span>
              </div>
              <p className="summary-text chart-summary">
                Shows how the filtered performance rows are distributed across Strong, Stable,
                Watch, and Critical academic bands.
              </p>
              <PieChart data={distribution} total={filteredRows.length} />
            </section>

            <section className="table-card">
              <div className="table-toolbar">
                <h2>Top Course Academic Average</h2>
                <span className="pill">Bar Chart</span>
              </div>
              <p className="summary-text chart-summary">
                Compares the academic average of the strongest courses in the current filter set.
              </p>
              <VerticalBarChart data={courseBarData} title="Top course academic average bar chart" />
            </section>
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <h2>Academic Trend by Term</h2>
              <span className="pill">Bar Chart</span>
            </div>
            <p className="summary-text chart-summary">
              Highlights recent term-level academic averages so shifts across the school timeline
              are easier to spot.
            </p>
            <VerticalBarChart data={termBarData} title="Academic trend by term bar chart" />
          </section>

          <section className="dashboard-grid dashboard-grid-wide">
            <section className="table-card">
              <div className="table-toolbar">
                <h2>Course Leaderboard</h2>
                <span className="pill">
                  {topCourse ? `Top: ${topCourse.label}` : "No data"}
                </span>
              </div>

              {courseMetrics.length === 0 ? (
                <p className="status-message form-message">
                  No course analytics are available for the current filters.
                </p>
              ) : (
                <div className="chart-stack">
                  {courseMetrics.map((course) => {
                    const width = courseMaxAcademic
                      ? `${(course.academicAverage / courseMaxAcademic) * 100}%`
                      : "0%";

                    return (
                      <article key={course.key} className="chart-card">
                        <div className="chart-label-row chart-label-row-strong">
                          <div className="chart-heading-group">
                            <span className="chart-rank">{courseMetrics.indexOf(course) + 1}</span>
                            <strong>{course.label}</strong>
                          </div>
                          <span>{formatDecimal(course.academicAverage)}</span>
                        </div>
                        <div className="chart-track">
                          <div className="chart-fill" style={{ width }} />
                        </div>
                        <p className="chart-meta">
                          Avg attendance: {formatPercent(course.attendanceAverage)} | Records: {course.count}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="table-card">
              <div className="table-toolbar">
                <h2>Performance Bands</h2>
                <span className="pill">
                  {filteredRows.length} record{filteredRows.length === 1 ? "" : "s"}
                </span>
              </div>

              {distribution.length === 0 ? null : (
                <div className="chart-stack">
                  {distribution.map((bucket) => {
                    const width = distributionMax
                      ? `${(bucket.count / distributionMax) * 100}%`
                      : "0%";

                    return (
                      <article key={bucket.label} className="chart-card">
                        <div className="chart-label-row">
                          <strong>{bucket.label}</strong>
                          <span>{bucket.count}</span>
                        </div>
                        <div className="chart-track chart-track-alt">
                          <div className="chart-fill chart-fill-alt" style={{ width }} />
                        </div>
                        <p className="chart-meta">{formatPercent(bucket.share)} of filtered performance rows</p>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <h2>Term Trends</h2>
              <span className="pill">
                {termMetrics.length} term{termMetrics.length === 1 ? "" : "s"}
              </span>
            </div>

            {termMetrics.length === 0 ? (
              <p className="status-message form-message">
                No term-level trends are available for the current filters.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Term</th>
                      <th>Records</th>
                      <th>Academic Avg</th>
                      <th>Attendance Avg</th>
                      <th>Study Hours Avg</th>
                    </tr>
                  </thead>
                  <tbody>
                    {termMetrics.map((term) => (
                      <tr key={term.key}>
                        <td className="table-cell-strong" data-label="Term">{term.label}</td>
                        <td className="table-cell-numeric" data-label="Records">{term.count}</td>
                        <td className="table-cell-numeric" data-label="Academic Avg">
                          {formatDecimal(term.academicAverage)}
                        </td>
                        <td className="table-cell-numeric" data-label="Attendance Avg">
                          {formatPercent(term.attendanceAverage)}
                        </td>
                        <td className="table-cell-numeric" data-label="Study Hours Avg">
                          {formatDecimal(term.studyHoursAverage)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
