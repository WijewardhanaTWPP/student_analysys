import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function riskTone(label) {
  const value = String(label ?? "").toLowerCase();
  if (value === "high") return "risk-tone-high";
  if (value === "medium") return "risk-tone-medium";
  if (value === "low-medium") return "risk-tone-low-medium";
  return "";
}

function toNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function average(values) {
  const nums = values.map(toNum).filter((n) => n !== null);
  if (nums.length === 0) return null;
  return nums.reduce((sum, n) => sum + n, 0) / nums.length;
}

function fmt(value, digits = 1) {
  return value === null || value === undefined ? "—" : Number(value).toFixed(digits);
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

// Escapes a value for a CSV cell.
function csvCell(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadReportCsv(rows, lecturerName) {
  const headers = [
    "Course Code", "Course", "Student", "Admission No", "Term",
    "Assignments", "Quizzes", "Attendance %", "Midterm", "Study Hrs/Wk",
    "Predicted Final", "Risk"
  ];
  const lines = [headers.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.course_code, r.course_name, r.student_name, r.admission_no,
        `${r.academic_year ?? ""} ${r.term_name ?? ""}`.trim(),
        r.assignments_avg, r.quizzes_avg, r.attendance_pct, r.midterm_score,
        r.study_hours_per_week, r.predicted_final_score ?? "", r.predicted_risk_label ?? ""
      ].map(csvCell).join(",")
    );
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = String(lecturerName || "lecturer").replace(/\s+/g, "_").toLowerCase();
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `course-report_${safeName}_${stamp}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const RISK_SEGMENTS = [
  { key: "High", cls: "risk-seg-high", label: "High" },
  { key: "Medium", cls: "risk-seg-medium", label: "Medium" },
  { key: "Low-Medium", cls: "risk-seg-low-medium", label: "Low-Medium" },
  { key: "Low", cls: "risk-seg-low", label: "Low" }
];

export default function LecturerDashboardPage() {
  const { user } = useAuth();
  const lecturerId = user?.lecturer_id ?? null;

  const [lecturer, setLecturer] = useState(null);
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!lecturerId) {
      setStatus("no-profile");
      return;
    }
    let active = true;
    (async () => {
      setStatus("loading");
      setError("");
      try {
        const [lecturerRes, perfRes] = await Promise.all([
          fetch(`/api/lecturers/${lecturerId}`),
          fetch("/api/performance")
        ]);
        if (!lecturerRes.ok) throw new Error(`Failed to load your profile (${lecturerRes.status})`);
        if (!perfRes.ok) throw new Error(`Failed to load performance data (${perfRes.status})`);
        const lecturerData = await lecturerRes.json();
        const perfData = await perfRes.json();
        if (!active) return;
        setLecturer(lecturerData);
        setRows(Array.isArray(perfData) ? perfData : []);
        setStatus("ready");
      } catch (requestError) {
        if (active) {
          setError(requestError.message);
          setStatus("error");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [lecturerId]);

  const courses = useMemo(() => lecturer?.courses ?? [], [lecturer]);
  const courseIdSet = useMemo(() => new Set(courses.map((c) => Number(c.course_id))), [courses]);
  const myRows = useMemo(
    () => rows.filter((r) => courseIdSet.has(Number(r.course_id))),
    [rows, courseIdSet]
  );

  const analytics = useMemo(() => {
    const studentIds = new Set(myRows.map((r) => r.student_id));
    const labelCounts = { High: 0, Medium: 0, "Low-Medium": 0, Low: 0 };
    for (const r of myRows) {
      const label = r.predicted_risk_label;
      if (label && label in labelCounts) labelCounts[label] += 1;
    }
    const atRisk = myRows.filter((r) => ["High", "Medium"].includes(String(r.predicted_risk_label)));
    const perCourse = courses
      .map((course) => {
        const courseRows = myRows.filter((r) => Number(r.course_id) === Number(course.course_id));
        return {
          course_id: course.course_id,
          course_code: course.course_code,
          course_name: course.course_name,
          students: new Set(courseRows.map((r) => r.student_id)).size,
          records: courseRows.length,
          avgFinal: average(courseRows.map((r) => r.predicted_final_score)),
          highRisk: courseRows.filter((r) => String(r.predicted_risk_label) === "High").length
        };
      })
      .sort((a, b) => String(a.course_code).localeCompare(String(b.course_code)));

    const labeledTotal = Object.values(labelCounts).reduce((a, b) => a + b, 0);
    return {
      studentCount: studentIds.size,
      recordCount: myRows.length,
      avgFinal: average(myRows.map((r) => r.predicted_final_score)),
      atRiskCount: atRisk.length,
      labelCounts,
      labeledTotal,
      atRisk: atRisk.sort(
        (a, b) => (toNum(a.predicted_final_score) ?? 999) - (toNum(b.predicted_final_score) ?? 999)
      ),
      perCourse
    };
  }, [myRows, courses]);

  const hasData = myRows.length > 0;
  const firstName = lecturer?.first_name || "there";

  if (status === "no-profile") {
    return (
      <main className="page-shell">
        <header className="page-header">
          <div>
            <p className="eyebrow">My Teaching</p>
            <h1>Lecturer Dashboard</h1>
          </div>
        </header>
        <section className="table-card">
          <p className="status-message error-message">
            Your account is not linked to a lecturer profile, so there is nothing to show.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell student-list-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">My Teaching</p>
          <h1>{greeting()}, {firstName} 👋</h1>
          <p className="hero-copy">
            {lecturer
              ? `Here's how the ${courses.length} course${courses.length === 1 ? "" : "s"} you teach ${
                  courses.length === 1 ? "is" : "are"
                } doing. Jump straight to entering scores or reviewing students who need attention.`
              : "Your teaching snapshot."}
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-plum" to="/scores/bulk">
            Bulk Add Scores
          </Link>
          <Link className="secondary-button button-tone-sky" to="/students">
            My Students
          </Link>
          <button
            className="secondary-button button-tone-mint"
            type="button"
            onClick={() =>
              downloadReportCsv(myRows, lecturer ? `${lecturer.first_name} ${lecturer.last_name}` : "lecturer")
            }
            disabled={!hasData}
            title={hasData ? "Download a CSV report" : "No data to report yet"}
          >
            Download Report
          </button>
          <button
            className="secondary-button primary-outline-button"
            type="button"
            onClick={() => window.print()}
            disabled={!hasData}
          >
            Print
          </button>
        </div>
      </header>

      {status === "loading" ? (
        <section className="table-card">
          <p className="status-message form-message">Loading your dashboard…</p>
        </section>
      ) : status === "error" ? (
        <section className="table-card">
          <p className="status-message error-message">Unable to load dashboard: {error}</p>
        </section>
      ) : (
        <>
          <section className="student-list-overview" aria-label="Teaching summary">
            <article className="student-list-stat">
              <span className="student-list-stat-label">My Courses</span>
              <strong className="student-list-stat-value">{courses.length}</strong>
              <span className="student-list-stat-note">Courses you teach</span>
            </article>
            <article className="student-list-stat">
              <span className="student-list-stat-label">Students</span>
              <strong className="student-list-stat-value">{analytics.studentCount}</strong>
              <span className="student-list-stat-note">With scores in your courses</span>
            </article>
            <article className="student-list-stat">
              <span className="student-list-stat-label">Avg Predicted Final</span>
              <strong className="student-list-stat-value">{fmt(analytics.avgFinal)}</strong>
              <span className="student-list-stat-note">Across your records</span>
            </article>
            <article className="student-list-stat">
              <span className="student-list-stat-label">At Risk</span>
              <strong className="student-list-stat-value">{analytics.atRiskCount}</strong>
              <span className="student-list-stat-note">High or Medium risk</span>
            </article>
          </section>

          {courses.length === 0 ? (
            <section className="table-card">
              <p className="status-message">
                You have no courses assigned yet. Ask an admin to assign you courses, then your
                students and analytics will appear here.
              </p>
            </section>
          ) : (
            <>
              {/* Risk distribution */}
              {analytics.labeledTotal > 0 ? (
                <section className="table-card lec-risk-card">
                  <div className="lec-section-head">
                    <h2>Risk Distribution</h2>
                    <span className="pill">{analytics.labeledTotal} scored record{analytics.labeledTotal === 1 ? "" : "s"}</span>
                  </div>
                  <div className="risk-bar" role="img" aria-label="Risk distribution across your courses">
                    {RISK_SEGMENTS.map((seg) => {
                      const count = analytics.labelCounts[seg.key] || 0;
                      if (count === 0) return null;
                      const pct = (count / analytics.labeledTotal) * 100;
                      return (
                        <span
                          key={seg.key}
                          className={`risk-bar-seg ${seg.cls}`}
                          style={{ width: `${pct}%` }}
                          title={`${seg.label}: ${count}`}
                        />
                      );
                    })}
                  </div>
                  <div className="risk-legend">
                    {RISK_SEGMENTS.map((seg) => (
                      <span className="risk-legend-item" key={seg.key}>
                        <span className={`risk-legend-dot ${seg.cls}`} />
                        {seg.label}
                        <strong>{analytics.labelCounts[seg.key] || 0}</strong>
                      </span>
                    ))}
                  </div>
                </section>
              ) : null}

              {/* Course cards */}
              <section className="table-card">
                <div className="lec-section-head">
                  <h2>Your Courses</h2>
                  <span className="pill">{courses.length} course{courses.length === 1 ? "" : "s"}</span>
                </div>
                <div className="lec-course-grid">
                  {analytics.perCourse.map((c) => (
                    <article className="lec-course-card" key={c.course_id}>
                      <div className="lec-course-head">
                        <span className="lec-course-code">{c.course_code}</span>
                        {c.highRisk > 0 ? (
                          <span className="risk-pill-inline risk-tone-high">{c.highRisk} high risk</span>
                        ) : (
                          <span className="lec-course-ok">On track</span>
                        )}
                      </div>
                      <p className="lec-course-name">{c.course_name}</p>
                      <div className="lec-course-stats">
                        <div>
                          <span className="lec-course-stat-value">{c.students}</span>
                          <span className="lec-course-stat-label">Students</span>
                        </div>
                        <div>
                          <span className="lec-course-stat-value">{c.records}</span>
                          <span className="lec-course-stat-label">Records</span>
                        </div>
                        <div>
                          <span className="lec-course-stat-value">{fmt(c.avgFinal)}</span>
                          <span className="lec-course-stat-label">Avg Final</span>
                        </div>
                      </div>
                      <Link
                        className="secondary-button button-tone-plum lec-course-action"
                        to={`/scores/bulk?course=${c.course_id}`}
                      >
                        Enter scores
                      </Link>
                    </article>
                  ))}
                </div>
              </section>

              {/* Students needing attention */}
              <section className="table-card">
                <div className="lec-section-head">
                  <h2>Students Needing Attention</h2>
                  <span className="pill">{analytics.atRisk.length}</span>
                </div>
                {!hasData ? (
                  <p className="status-message">
                    No scores have been recorded in your courses yet. Use{" "}
                    <strong>Bulk Add Scores</strong> or add them from a student&apos;s profile to see
                    analytics here.
                  </p>
                ) : analytics.atRisk.length === 0 ? (
                  <p className="status-message success-message">
                    No at-risk students right now — everyone in your courses is on track. 🎉
                  </p>
                ) : (
                  <div className="table-wrap table-wrap-modern">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Course</th>
                          <th>Term</th>
                          <th>Predicted Final</th>
                          <th>Risk</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.atRisk.map((r) => (
                          <tr key={r.performance_id}>
                            <td className="table-cell-strong" data-label="Student">
                              {r.student_name}
                              <span className="student-primary-meta"> {r.admission_no}</span>
                            </td>
                            <td data-label="Course">
                              <span className="table-badge table-badge-subtle">{r.course_code}</span>
                            </td>
                            <td className="table-cell-muted" data-label="Term">
                              {r.academic_year} {r.term_name}
                            </td>
                            <td data-label="Predicted Final">{fmt(r.predicted_final_score)}</td>
                            <td data-label="Risk">
                              <span className={`risk-pill-inline ${riskTone(r.predicted_risk_label)}`.trim()}>
                                {r.predicted_risk_label}
                              </span>
                            </td>
                            <td className="table-cell-actions" data-label="Action">
                              <Link
                                className="row-action-btn row-action-btn-profile"
                                to={`/students/${r.student_id}/profile`}
                              >
                                View
                              </Link>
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
        </>
      )}
    </main>
  );
}
