import { useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { getLatestTerm } from "../utils/dashboardAnalytics";
import { generateSuggestions } from "../utils/predictionSuggestions";
import { useAuth } from "../context/AuthContext";

function studentFullName(student) {
  return `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim();
}

function formatDecimal(value) {
  return value === null || value === undefined ? "-" : Number(value).toFixed(2);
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

const SUGGESTION_CATEGORY_LABELS = {
  narrative: "Overview",
  trend: "Trend",
  target: "Target",
  pattern: "Pattern",
  warning: "Watch-out",
  action: "2-Week Plan",
  strength: "Strength",
  general: "Tip"
};

function getCategoryLabel(category) {
  return SUGGESTION_CATEGORY_LABELS[category] || "Tip";
}

export default function StudentProfilePage() {
  const location = useLocation();
  const { user } = useAuth();
  const isStaff = user?.role === "admin" || user?.role === "lecturer";
  const { studentId } = useParams();
  const [searchParams] = useSearchParams();
  const [student, setStudent] = useState(null);
  const [enrollments, setEnrollments] = useState([]);
  const [performanceRows, setPerformanceRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [selectedCourseId, setSelectedCourseId] = useState(() => searchParams.get("courseId") || "");
  const [selectedAcademicYear, setSelectedAcademicYear] = useState(() => searchParams.get("year") || "");
  const [selectedTermId, setSelectedTermId] = useState(() => searchParams.get("term") || "");
  const hasExplicitFilters = Boolean(
    location.state?.filters?.courseId ||
      location.state?.filters?.academicYear ||
      location.state?.filters?.termId ||
      searchParams.get("courseId") ||
      searchParams.get("year") ||
      searchParams.get("term")
  );

  useEffect(() => {
    async function loadData() {
      setStatus("loading");
      setError("");

      try {
        const [studentResponse, performanceResponse, enrollmentsResponse] = await Promise.all([
          fetch(`/api/students/${studentId}`),
          fetch(`/api/students/${studentId}/performance`),
          fetch(`/api/students/${studentId}/enrollments`)
        ]);

        const [studentData, performanceData, enrollmentsData] = await Promise.all([
          studentResponse.json(),
          performanceResponse.json(),
          enrollmentsResponse.json()
        ]);

        if (!studentResponse.ok) {
          throw new Error(studentData.message || "Failed to load student");
        }

        if (!performanceResponse.ok) {
          throw new Error(performanceData.message || "Failed to load student performance");
        }

        if (!enrollmentsResponse.ok) {
          throw new Error(enrollmentsData.message || "Failed to load student enrollments");
        }

        setStudent(studentData);
        setEnrollments(enrollmentsData);
        setPerformanceRows(performanceData);
        setStatus("success");
      } catch (requestError) {
        setStatus("error");
        setError(requestError.message);
      }
    }

    loadData();
  }, [studentId]);

  useEffect(() => {
    const filters = location.state?.filters;
    setSelectedCourseId(filters?.courseId ?? searchParams.get("courseId") ?? "");
    setSelectedAcademicYear(filters?.academicYear ?? searchParams.get("year") ?? "");
    setSelectedTermId(filters?.termId ?? searchParams.get("term") ?? "");
  }, [location.state, searchParams]);

  useEffect(() => {
    if (hasExplicitFilters || !performanceRows.length) {
      return;
    }

    const latestTerm = getLatestTerm(performanceRows);
    if (!latestTerm) {
      return;
    }

    setSelectedAcademicYear(latestTerm.academicYear);
    setSelectedTermId(String(latestTerm.termId));
  }, [hasExplicitFilters, performanceRows]);

  const courseOptions = Array.from(
    new Map(
      enrollments.map((enrollment) => [
        enrollment.course_id,
        {
          course_id: enrollment.course_id,
          label: `${enrollment.course_code} - ${enrollment.course_name}`
        }
      ])
    ).values()
  );

  const yearOptions = Array.from(new Set(enrollments.map((enrollment) => enrollment.academic_year)));

  const termOptions = Array.from(
    new Map(
      enrollments
        .filter(
          (enrollment) =>
            !selectedAcademicYear || enrollment.academic_year === selectedAcademicYear
        )
        .map((enrollment) => [
          enrollment.term_id,
          {
            term_id: enrollment.term_id,
            term_name: enrollment.term_name
          }
        ])
    ).values()
  );

  const filteredRows = performanceRows.filter((row) => {
    if (selectedCourseId && String(row.course_id) !== selectedCourseId) {
      return false;
    }

    if (selectedAcademicYear && row.academic_year !== selectedAcademicYear) {
      return false;
    }

    if (selectedTermId && String(row.term_id) !== selectedTermId) {
      return false;
    }

    return true;
  });

  const featuredPrediction = filteredRows[0] || null;
  const studentFirstName = (student?.first_name || "").trim();
  const suggestionRows = filteredRows
    .filter((row) => row.predicted_risk_label)
    .map((row) => {
      const peerRows = performanceRows.filter(
        (other) =>
          other.performance_id !== row.performance_id &&
          other.academic_year === row.academic_year &&
          String(other.term_id) === String(row.term_id)
      );
      return {
        ...row,
        suggestions: generateSuggestions(row, row.risk_probability, row.predicted_risk_label, {
          studentName: studentFirstName,
          historicalRows: performanceRows,
          peerRows
        })
      };
    })
    .filter((row) => row.suggestions.length > 0);

  function handleAcademicYearChange(event) {
    setSelectedAcademicYear(event.target.value);
    setSelectedTermId("");
  }

  return (
    <main className="page-shell student-profile-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Student Profile</p>
          <h1>Performance Profile</h1>
          <p className="hero-copy">
            View all recorded `student_course_performance` data for this student.
          </p>
        </div>
        <div className="header-actions">
          {isStaff ? (
            <Link className="secondary-button button-tone-amber" to="/students">
              Back to Student List
            </Link>
          ) : null}
        </div>
      </header>

      {status === "error" ? (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">{error}</p>
        </section>
      ) : (
        <>
          <section className="table-card form-card">
            <div className="student-summary">
              <p className="summary-label">Student</p>
              <h2>{student ? studentFullName(student) : "Loading student..."}</h2>
              {student ? (
                <p className="summary-text">
                  Admission No: {student.admission_no} | Grade: {student.grade_level}
                  {student.section ? ` | Section: ${student.section}` : ""}
                </p>
              ) : null}
            </div>

            {location.state?.message ? (
              <p className="status-message success-message form-message">{location.state.message}</p>
            ) : null}

            <div className="form-grid filters-grid">
              <label className="field">
                <span>Course</span>
                <select
                  value={selectedCourseId}
                  onChange={(event) => setSelectedCourseId(event.target.value)}
                >
                  <option value="">All enrolled courses</option>
                  {courseOptions.map((course) => (
                    <option key={course.course_id} value={course.course_id}>
                      {course.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Academic Year</span>
                <select value={selectedAcademicYear} onChange={handleAcademicYearChange}>
                  <option value="">All academic years</option>
                  {yearOptions.map((academicYear) => (
                    <option key={academicYear} value={academicYear}>
                      {academicYear}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field field-full">
                <span>Term</span>
                <select value={selectedTermId} onChange={(event) => setSelectedTermId(event.target.value)}>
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
              Select a course, academic year, and term to view the saved performance details for that enrollment.
            </p>
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <h2>Prediction Summary</h2>
              <span className={`pill ${getRiskToneClass(featuredPrediction?.predicted_risk_label)}`.trim()}>
                {featuredPrediction ? featuredPrediction.predicted_risk_label || "No prediction" : "No match"}
              </span>
            </div>

            {featuredPrediction ? (
              <div className="prediction-grid prediction-grid-compact">
                <article className="prediction-card">
                  <p className="prediction-label">Risk Level</p>
                  <p
                    className={`prediction-value ${getRiskToneClass(
                      featuredPrediction.predicted_risk_label
                    )}`.trim()}
                  >
                    {featuredPrediction.predicted_risk_label || "-"}
                  </p>
                  <p className="prediction-subtext">
                    {featuredPrediction.course_code} - {featuredPrediction.course_name}
                  </p>
                </article>

                <article className="prediction-card">
                  <p className="prediction-label">Final Score</p>
                  <p className="prediction-value">
                    {formatDecimal(featuredPrediction.predicted_final_score)}
                  </p>
                  <p className="prediction-subtext">
                    Rule-based estimate for the selected performance record
                  </p>
                </article>

                <article className="prediction-card">
                  <p className="prediction-label">Selected Term</p>
                  <p className="prediction-value">
                    {featuredPrediction.academic_year} {featuredPrediction.term_name}
                  </p>
                  <p className="prediction-subtext">
                    {featuredPrediction.model_version || "Prediction not generated yet"}
                  </p>
                </article>
              </div>
            ) : (
              <p className="status-message form-message">
                No saved performance record is available for the selected course, academic year, and term yet.
              </p>
            )}

            {suggestionRows.length ? (
              <div className="suggestions-section">
                <div className="table-toolbar suggestions-toolbar">
                  <h2>Suggestions</h2>
                  <span className="pill">
                    {suggestionRows.length} course{suggestionRows.length === 1 ? "" : "s"}
                  </span>
                </div>

                <p className="summary-text suggestions-copy">
                  Personalized guidance built from this term&apos;s scores, the student&apos;s trend across
                  past terms, and how this course compares with their other courses this term.
                </p>

                <div className="suggestion-grid">
                  {suggestionRows.map((row) => (
                    <article className="suggestion-card" key={row.performance_id}>
                      <div className="suggestion-card-header">
                        <div>
                          <p className="prediction-label">Course</p>
                          <h3 className="suggestion-title">
                            {row.course_code} - {row.course_name}
                          </h3>
                          <p className="prediction-subtext">
                            {row.academic_year} {row.term_name}
                          </p>
                        </div>
                        <span
                          className={`risk-pill-inline ${getRiskToneClass(
                            row.predicted_risk_label
                          )}`.trim()}
                        >
                          {row.predicted_risk_label}
                        </span>
                      </div>

                      <ul className="suggestion-list">
                        {row.suggestions.map((suggestion, index) => (
                          <li
                            className={`suggestion-item suggestion-item-${suggestion.category} suggestion-tone-${suggestion.tone}`.trim()}
                            key={`${row.performance_id}-${index}`}
                          >
                            <span className={`suggestion-badge suggestion-badge-${suggestion.category}`}>
                              {getCategoryLabel(suggestion.category)}
                            </span>
                            <span className="suggestion-text">{suggestion.text}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <h2>Performance Records</h2>
              <span className="pill">
                {status === "loading"
                  ? "Loading..."
                  : `${filteredRows.length} record${filteredRows.length === 1 ? "" : "s"}`}
              </span>
            </div>

            {status === "success" && filteredRows.length === 0 ? (
              <p className="status-message form-message">
                No performance records match the current course, year, and term selection.
              </p>
            ) : null}

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Term</th>
                    <th>Assignments</th>
                    <th>Quizzes</th>
                    <th>Attendance</th>
                    <th>Midterm</th>
                    <th>Study Hours</th>
                    <th>Risk</th>
                    <th>Final Score</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.performance_id}>
                      <td className="table-cell-strong" data-label="Course">
                        {row.course_code} - {row.course_name}
                      </td>
                      <td className="table-cell-muted" data-label="Term">
                        {row.academic_year} {row.term_name}
                      </td>
                      <td className="table-cell-numeric" data-label="Assignments">
                        {formatDecimal(row.assignments_avg)}
                      </td>
                      <td className="table-cell-numeric" data-label="Quizzes">
                        {formatDecimal(row.quizzes_avg)}
                      </td>
                      <td className="table-cell-numeric" data-label="Attendance">
                        {formatDecimal(row.attendance_pct)}
                      </td>
                      <td className="table-cell-numeric" data-label="Midterm">
                        {formatDecimal(row.midterm_score)}
                      </td>
                      <td className="table-cell-numeric" data-label="Study Hours">
                        {formatDecimal(row.study_hours_per_week)}
                      </td>
                      <td data-label="Risk">
                        <span className={`risk-pill-inline ${getRiskToneClass(row.predicted_risk_label)}`.trim()}>
                          {row.predicted_risk_label || "-"}
                        </span>
                      </td>
                      <td className="table-cell-numeric" data-label="Final Score">
                        {formatDecimal(row.predicted_final_score)}
                      </td>
                      <td className="table-cell-actions" data-label="Action">
                        <div className="row-action-group">
                          {isStaff ? (
                            <Link
                              className="secondary-button button-tone-sky row-action-button"
                              to={`/students/${studentId}/scores/${row.performance_id}/edit`}
                            >
                              Update
                            </Link>
                          ) : (
                            <span className="table-cell-muted">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
