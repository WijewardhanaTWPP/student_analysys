import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { groupHighRiskStudents } from "../utils/highRiskStudents";

export default function HighRiskStudentsPage() {
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const selectedYear = searchParams.get("year") || "";
  const selectedTerm = searchParams.get("term") || "";

  async function loadPerformance() {
    setStatus("loading");
    setError("");

    try {
      const response = await fetch("/api/performance");
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to load high risk students");
      }

      setRows(data);
      setStatus("success");
    } catch (requestError) {
      setRows([]);
      setError(requestError.message);
      setStatus("error");
    }
  }

  useEffect(() => {
    loadPerformance();
  }, []);

  const filteredRows = rows.filter((row) => {
    if (selectedYear && row.academic_year !== selectedYear) {
      return false;
    }

    if (selectedTerm && String(row.term_id) !== selectedTerm) {
      return false;
    }

    return true;
  });
  const highRiskStudents = groupHighRiskStudents(filteredRows);
  const selectedTermName =
    rows.find((row) => String(row.term_id) === selectedTerm)?.term_name || selectedTerm;

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Risk Overview</p>
          <h1>High Risk Students</h1>
          <p className="hero-copy">
            Students with saved High risk predictions and the relevant courses.
          </p>
        </div>
        <div className="header-actions">
          <button className="secondary-button button-tone-sky" type="button" onClick={loadPerformance}>
            Refresh
          </button>
          <Link className="secondary-button button-tone-amber" to="/dashboard">
            Back to Dashboard
          </Link>
        </div>
      </header>

      <section className="table-card">
        <div className="dashboard-chip-row">
          <span className="dashboard-chip">
            {selectedYear ? `Year: ${selectedYear}` : "All Years"}
          </span>
          <span className="dashboard-chip">
            {selectedTerm ? `Term: ${selectedTermName || selectedTerm}` : "All Terms"}
          </span>
          <span className="dashboard-chip">
            {status === "loading"
              ? "Loading..."
              : `${highRiskStudents.length} student${highRiskStudents.length === 1 ? "" : "s"}`}
          </span>
        </div>
      </section>

      <section className="table-card">
        <div className="table-toolbar">
          <h2>Student Details</h2>
          <span className="pill risk-tone-high">
            {status === "loading"
              ? "Loading..."
              : `${highRiskStudents.length} student${highRiskStudents.length === 1 ? "" : "s"}`}
          </span>
        </div>

        {status === "error" ? (
          <p className="status-message error-message">Unable to load high risk students: {error}</p>
        ) : status === "loading" ? (
          <p className="status-message">Loading high risk students...</p>
        ) : status === "success" && highRiskStudents.length === 0 ? (
          <p className="status-message">
            No saved High risk predictions match the current selection.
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
                  <p className="prediction-subtext">Admission No: {student.admissionNo || "-"}</p>
                </div>

                <div className="risk-course-list">
                  {student.courses.map((course) => (
                    <Link
                      className="risk-course-row"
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
                      <p className="prediction-subtext">
                        {course.academicYear} {course.termName}
                      </p>
                    </Link>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
