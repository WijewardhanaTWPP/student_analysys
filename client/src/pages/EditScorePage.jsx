import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

function studentFullName(student) {
  return `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim();
}

export default function EditScorePage() {
  const navigate = useNavigate();
  const { studentId, performanceId } = useParams();
  const [performance, setPerformance] = useState(null);
  const [pageStatus, setPageStatus] = useState("loading");
  const [pageError, setPageError] = useState("");
  const [submitState, setSubmitState] = useState("idle");
  const [submitError, setSubmitError] = useState("");
  const [formData, setFormData] = useState({
    assignments_avg: "",
    quizzes_avg: "",
    attendance_pct: "",
    midterm_score: "",
    study_hours_per_week: ""
  });

  useEffect(() => {
    async function loadData() {
      setPageStatus("loading");
      setPageError("");

      try {
        const response = await fetch(`/api/performance/${performanceId}`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || data.message || "Failed to load performance record");
        }

        if (String(data.student_id) !== String(studentId)) {
          throw new Error("This performance record does not belong to the selected student.");
        }

        setPerformance(data);
        setFormData({
          assignments_avg: String(data.assignments_avg ?? ""),
          quizzes_avg: String(data.quizzes_avg ?? ""),
          attendance_pct: String(data.attendance_pct ?? ""),
          midterm_score: String(data.midterm_score ?? ""),
          study_hours_per_week: String(data.study_hours_per_week ?? "")
        });
        setPageStatus("success");
      } catch (error) {
        setPageStatus("error");
        setPageError(error.message);
      }
    }

    loadData();
  }, [performanceId, studentId]);

  function handleChange(event) {
    const { name, value } = event.target;
    setFormData((current) => ({
      ...current,
      [name]: value
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitState("submitting");
    setSubmitError("");

    try {
      const response = await fetch(`/api/performance/${performanceId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          assignments_avg: Number(formData.assignments_avg),
          quizzes_avg: Number(formData.quizzes_avg),
          attendance_pct: Number(formData.attendance_pct),
          midterm_score: Number(formData.midterm_score),
          study_hours_per_week: Number(formData.study_hours_per_week)
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to update score");
      }

      navigate(`/students/${studentId}/profile`, {
        replace: true,
        state: {
          message: `Scores were updated for ${data.course_name}.`,
          filters: {
            courseId: String(data.course_id),
            academicYear: data.academic_year,
            termId: String(data.term_id)
          }
        }
      });
    } catch (error) {
      setSubmitState("error");
      setSubmitError(error.message);
    }
  }

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Performance</p>
          <h1>Update Score</h1>
          <p className="hero-copy">
            Update the recorded performance metrics for this student and subject.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-amber" to={`/students/${studentId}/profile`}>
            Back to Student Profile
          </Link>
        </div>
      </header>

      {pageStatus === "error" ? (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">{pageError}</p>
        </section>
      ) : (
        <section className="table-card form-card">
          <div className="student-summary">
            <p className="summary-label">Student</p>
            <h2>
              {performance
                ? studentFullName({
                    first_name: performance.first_name,
                    last_name: performance.last_name
                  })
                : "Loading student..."}
            </h2>
            {performance ? (
              <p className="summary-text">
                Admission No: {performance.admission_no} | Grade: {performance.grade_level}
                {performance.section ? ` | Section: ${performance.section}` : ""}
              </p>
            ) : null}
          </div>

          {performance ? (
            <div className="student-summary">
              <p className="summary-label">Subject</p>
              <h2>
                {performance.course_code} - {performance.course_name}
              </h2>
              <p className="summary-text">
                {performance.academic_year} {performance.term_name} | Slot {performance.slot_no}
              </p>
            </div>
          ) : null}

          <form className="student-form" onSubmit={handleSubmit}>
            <div className="form-grid">
              <label className="field">
                <span>Assignments Average *</span>
                <input
                  name="assignments_avg"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={formData.assignments_avg}
                  onChange={handleChange}
                  placeholder="0 - 100"
                  required
                />
              </label>

              <label className="field">
                <span>Quizzes Average *</span>
                <input
                  name="quizzes_avg"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={formData.quizzes_avg}
                  onChange={handleChange}
                  placeholder="0 - 100"
                  required
                />
              </label>

              <label className="field">
                <span>Attendance Percentage *</span>
                <input
                  name="attendance_pct"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={formData.attendance_pct}
                  onChange={handleChange}
                  placeholder="0 - 100"
                  required
                />
              </label>

              <label className="field">
                <span>Midterm Score *</span>
                <input
                  name="midterm_score"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={formData.midterm_score}
                  onChange={handleChange}
                  placeholder="0 - 100"
                  required
                />
              </label>

              <label className="field field-full">
                <span>Study Hours Per Week *</span>
                <input
                  name="study_hours_per_week"
                  type="number"
                  min="0"
                  max="40"
                  step="0.01"
                  value={formData.study_hours_per_week}
                  onChange={handleChange}
                  placeholder="0 - 30"
                  required
                />
              </label>
            </div>

            {submitError ? (
              <p className="status-message error-message form-message">{submitError}</p>
            ) : null}

            <div className="form-actions">
              <button
                className="hero-button submit-button button-tone-coral"
                type="submit"
                disabled={submitState === "submitting" || pageStatus !== "success"}
              >
                {submitState === "submitting" ? "Updating..." : "Update Score"}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
