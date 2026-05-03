import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  average,
  buildAcademicScore,
  buildDistribution,
  buildMetricCards,
  buildRiskBreakdown,
  formatDecimal,
  formatPercent,
  getLatestTerm,
  groupByCourse,
  maxValue
} from "../utils/dashboardAnalytics";
import { groupHighRiskStudents } from "../utils/highRiskStudents";

function buildReportMetricCards(rows, highRiskStudents) {
  const baseCards = buildMetricCards(rows);
  const uniqueStudentCount = new Set(rows.map((row) => row.student_id)).size;
  const highRiskCourseCount = rows.filter((row) => row.predicted_risk_label === "High").length;

  return [
    {
      label: "Students Covered",
      value: uniqueStudentCount.toString(),
      note: "Students with saved performance rows in the latest term"
    },
    baseCards[0],
    {
      label: "High Risk Students",
      value: highRiskStudents.length.toString(),
      note: "Students with at least one High risk course prediction"
    },
    {
      label: "High Risk Courses",
      value: highRiskCourseCount.toString(),
      note: "Course records predicted as High risk in the latest term"
    },
    baseCards[1],
    baseCards[2],
    baseCards[4]
  ];
}

function getRiskToneClass(label) {
  const normalizedLabel = String(label || "").trim().toLowerCase();

  if (normalizedLabel === "high") {
    return "risk-tone-high";
  }

  if (normalizedLabel === "medium") {
    return "risk-tone-medium";
  }

  if (normalizedLabel === "low-medium") {
    return "risk-tone-low-medium";
  }

  return "";
}

export default function LatestTermReportPage() {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadPerformance() {
      setStatus("loading");
      setError("");

      try {
        const response = await fetch("/api/performance");
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to load latest term report");
        }

        setRows(data);
        setStatus("success");
      } catch (requestError) {
        setRows([]);
        setError(requestError.message);
        setStatus("error");
      }
    }

    loadPerformance();
  }, []);

  const latestTerm = getLatestTerm(rows);
  const latestTermRows = latestTerm
    ? rows.filter((row) => String(row.term_id) === String(latestTerm.termId))
    : [];
  const highRiskStudents = groupHighRiskStudents(latestTermRows);
  const metricCards = buildReportMetricCards(latestTermRows, highRiskStudents);
  const courseMetrics = groupByCourse(latestTermRows);
  const distribution = buildDistribution(latestTermRows);
  const riskBreakdown = buildRiskBreakdown(latestTermRows);
  const topCourse = courseMetrics[0] || null;
  const lowestCourse = [...courseMetrics].sort(
    (left, right) => left.academicAverage - right.academicAverage
  )[0] || null;
  const academicScores = latestTermRows.map(buildAcademicScore);
  const attendanceAlertCount = latestTermRows.filter(
    (row) => Number(row.attendance_pct) < 75
  ).length;
  const criticalBand = distribution.find((item) => item.label === "Critical");
  const riskMax = maxValue(riskBreakdown, (item) => item.count);
  const bandMax = maxValue(distribution, (item) => item.count);
  const highRiskDetailsPath = latestTerm
    ? `/students/high-risk?year=${encodeURIComponent(latestTerm.academicYear)}&term=${latestTerm.termId}`
    : "/students/high-risk";

  function handlePrint() {
    window.print();
  }

  return (
    <main className="page-shell report-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Latest Term Report</p>
          <h1>Student Overall Report</h1>
          <p className="hero-copy">
            
          </p>
        </div>
        <div className="header-actions report-actions">
          <button className="secondary-button button-tone-sky" type="button" onClick={handlePrint}>
            Print Report
          </button>
          <Link className="secondary-button button-tone-coral" to={highRiskDetailsPath}>
            High Risk Page
          </Link>
          <Link className="secondary-button button-tone-amber" to="/dashboard">
            Back to Dashboard
          </Link>
        </div>
      </header>

      {status === "error" ? (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">{error}</p>
        </section>
      ) : status === "loading" ? (
        <section className="table-card form-card">
          <p className="status-message form-message">Generating the latest term report...</p>
        </section>
      ) : !latestTerm ? (
        <section className="table-card form-card">
          <p className="status-message form-message">
            No saved performance rows are available yet, so the latest term report cannot be generated.
          </p>
        </section>
      ) : (
        <>
          <section className="table-card report-hero-card">
            <div className="report-hero-grid">
              <div>
                <p className="eyebrow">Generated Scope</p>
                <h2>{latestTerm.label}</h2>
                <p className="summary-text dashboard-hero-copy">
                  This report only uses the newest term in the saved performance dataset so the
                  high-risk list and the supporting analysis stay focused on the most current academic period.
                </p>
                <div className="dashboard-chip-row">
                  <span className="dashboard-chip">{latestTerm.academicYear}</span>
                  <span className="dashboard-chip">{latestTerm.termName}</span>
                  <span className="dashboard-chip">
                    {latestTermRows.length} performance row{latestTermRows.length === 1 ? "" : "s"}
                  </span>
                  <span className="dashboard-chip">
                    {highRiskStudents.length} high-risk student{highRiskStudents.length === 1 ? "" : "s"}
                  </span>
                </div>
              </div>

              <div className="report-highlight-stack">
                <article className="dashboard-spotlight-card">
                  <p className="prediction-label">Top Course</p>
                  <p className="dashboard-spotlight-title">{topCourse ? topCourse.label : "-"}</p>
                  <p className="prediction-subtext">
                    {topCourse
                      ? `${formatDecimal(topCourse.academicAverage)} academic avg and ${formatPercent(
                          topCourse.attendanceAverage
                        )} attendance avg`
                      : "No course data available for this term"}
                  </p>
                </article>

                <article className="dashboard-spotlight-card">
                  <p className="prediction-label">Most Attention Needed</p>
                  <p className="dashboard-spotlight-title">
                    {lowestCourse ? lowestCourse.label : "-"}
                  </p>
                  <p className="prediction-subtext">
                    {lowestCourse
                      ? `${formatDecimal(lowestCourse.academicAverage)} academic avg with ${lowestCourse.highRiskCount} High risk row${
                          lowestCourse.highRiskCount === 1 ? "" : "s"
                        }`
                      : "No course trend available yet"}
                  </p>
                </article>
              </div>
            </div>
          </section>

          <section className="report-metric-grid">
            {metricCards.map((card) => (
              <article key={card.label} className="dashboard-metric-card">
                <p className="prediction-label">{card.label}</p>
                <p className="dashboard-metric-value">{card.value}</p>
                <p className="prediction-subtext">{card.note}</p>
              </article>
            ))}
          </section>

          <section className="report-insight-grid">
            <article className="table-card">
              <div className="table-toolbar">
                <h2>Student Snapshot</h2>
                <span className="pill">
                  {new Set(latestTermRows.map((row) => row.student_id)).size} student
                  {new Set(latestTermRows.map((row) => row.student_id)).size === 1 ? "" : "s"}
                </span>
              </div>
              <p className="chart-meta">
                The latest term average academic score is {formatDecimal(average(academicScores))},
                with {formatPercent(average(latestTermRows.map((row) => Number(row.attendance_pct))))}
                {" "}average attendance across all saved performance rows.
              </p>
            </article>

            <article className="table-card">
              <div className="table-toolbar">
                <h2>Attendance Pressure</h2>
                <span className="pill">{formatPercent((attendanceAlertCount / Math.max(latestTermRows.length, 1)) * 100)}</span>
              </div>
              <p className="chart-meta">
                {attendanceAlertCount} course record{attendanceAlertCount === 1 ? "" : "s"} are below
                the 75% attendance watch line for the latest term.
              </p>
            </article>

            <article className="table-card">
              <div className="table-toolbar">
                <h2>Critical Academic Band</h2>
                <span className="pill risk-tone-high">
                  {criticalBand ? criticalBand.count : 0} row{criticalBand?.count === 1 ? "" : "s"}
                </span>
              </div>
              <p className="chart-meta">
                {criticalBand ? formatPercent(criticalBand.share) : "0.0%"} of latest-term performance
                rows fall into the Critical academic band.
              </p>
            </article>
          </section>

          <section className="dashboard-grid dashboard-grid-wide">
            <section className="table-card">
              <div className="table-toolbar">
                <h2>Prediction Risk Breakdown</h2>
                <span className="pill">{latestTerm.label}</span>
              </div>
              <div className="chart-stack">
                {riskBreakdown.map((bucket) => {
                  const width = riskMax ? `${(bucket.count / riskMax) * 100}%` : "0%";

                  return (
                    <article className="chart-card" key={bucket.label}>
                      <div className="chart-label-row">
                        <strong className={getRiskToneClass(bucket.label)}>{bucket.label}</strong>
                        <span>{bucket.count}</span>
                      </div>
                      <div className="chart-track chart-track-alt">
                        <div className="chart-fill chart-fill-alt" style={{ width }} />
                      </div>
                      <p className="chart-meta">{formatPercent(bucket.share)} of saved predictions</p>
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="table-card">
              <div className="table-toolbar">
                <h2>Performance Bands</h2>
                <span className="pill">{latestTermRows.length} record{latestTermRows.length === 1 ? "" : "s"}</span>
              </div>
              <div className="chart-stack">
                {distribution.map((bucket) => {
                  const width = bandMax ? `${(bucket.count / bandMax) * 100}%` : "0%";

                  return (
                    <article className="chart-card" key={bucket.label}>
                      <div className="chart-label-row">
                        <strong>{bucket.label}</strong>
                        <span>{bucket.count}</span>
                      </div>
                      <div className="chart-track chart-track-alt">
                        <div className="chart-fill chart-fill-alt" style={{ width }} />
                      </div>
                      <p className="chart-meta">{formatPercent(bucket.share)} of course performance rows</p>
                    </article>
                  );
                })}
              </div>
            </section>
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <h2>Course Analysis</h2>
              <span className="pill">
                {courseMetrics.length} course{courseMetrics.length === 1 ? "" : "s"}
              </span>
            </div>

            {courseMetrics.length === 0 ? (
              <p className="status-message form-message">
                No course analysis is available for the latest term yet.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Records</th>
                      <th>Academic Avg</th>
                      <th>Attendance Avg</th>
                      <th>High Risk Rows</th>
                    </tr>
                  </thead>
                  <tbody>
                    {courseMetrics.map((course) => (
                      <tr key={course.key}>
                        <td className="table-cell-strong" data-label="Course">
                          {course.label}
                        </td>
                        <td className="table-cell-numeric" data-label="Records">
                          {course.count}
                        </td>
                        <td className="table-cell-numeric" data-label="Academic Avg">
                          {formatDecimal(course.academicAverage)}
                        </td>
                        <td className="table-cell-numeric" data-label="Attendance Avg">
                          {formatPercent(course.attendanceAverage)}
                        </td>
                        <td className="table-cell-numeric" data-label="High Risk Rows">
                          {course.highRiskCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {false && (
            <section className="table-card">
              <div className="table-toolbar">
                <h2>High Risk Students With Courses</h2>
              <span className="pill risk-tone-high">
                {highRiskStudents.length} student{highRiskStudents.length === 1 ? "" : "s"}
              </span>
            </div>

            {highRiskStudents.length === 0 ? (
              <p className="status-message form-message">
                No High risk students were found in the latest term.
              </p>
            ) : (
              <div className="risk-student-grid">
                {highRiskStudents.map((student) => (
                  <article className="risk-student-card" key={student.studentId}>
                    <div className="risk-student-header">
                      <Link
                        className="risk-student-link"
                        to={`/students/${student.studentId}/profile`}
                      >
                        {student.studentName}
                      </Link>
                      <p className="prediction-subtext">
                        Admission No: {student.admissionNo || "-"} | {student.courseCount} high-risk
                        course{student.courseCount === 1 ? "" : "s"} | Max probability{" "}
                        {formatPercent(student.maxRiskProbability * 100)}
                      </p>
                    </div>

                    <div className="report-course-tag-list">
                      {student.courses.map((course) => (
                        <Link
                          className="report-course-tag"
                          key={course.performanceId}
                          to={`/students/${student.studentId}/profile?courseId=${course.courseId}&year=${encodeURIComponent(
                            course.academicYear
                          )}&term=${course.termId}`}
                          state={{
                            filters: {
                              courseId: String(course.courseId),
                              academicYear: course.academicYear,
                              termId: String(course.termId)
                            }
                          }}
                        >
                          <strong>
                            {course.courseCode} - {course.courseName}
                          </strong>
                          <span>
                            {course.predictedRiskLabel} risk · {formatPercent(course.riskProbability * 100)}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
