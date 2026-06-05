import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function studentFullName(student) {
  return `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim();
}

export default function AddScorePage() {
  const navigate = useNavigate();
  const { studentId } = useParams();
  const { user } = useAuth();
  const isLecturer = user?.role === "lecturer";
  const [student, setStudent] = useState(null);
  const [enrollments, setEnrollments] = useState([]);
  const [pageStatus, setPageStatus] = useState("loading");
  const [pageError, setPageError] = useState("");
  const [submitState, setSubmitState] = useState("idle");
  const [submitError, setSubmitError] = useState("");
  const [formData, setFormData] = useState({
    enrollment_id: "",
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
        const [studentResponse, enrollmentsResponse] = await Promise.all([
          fetch(`/api/students/${studentId}`),
          fetch(`/api/students/${studentId}/enrollments`)
        ]);

        const [studentData, enrollmentsData] = await Promise.all([
          studentResponse.json(),
          enrollmentsResponse.json()
        ]);

        if (!studentResponse.ok) {
          throw new Error(studentData.message || "Failed to load student");
        }

        if (!enrollmentsResponse.ok) {
          throw new Error(enrollmentsData.message || "Failed to load student enrollments");
        }

        let availableEnrollments = enrollmentsData.filter((item) => !item.performance_id);

        // Lecturers may only score students in the courses they teach, so limit
        // the picker to their courses (the server enforces this too).
        if (isLecturer && user?.lecturer_id) {
          try {
            const meResponse = await fetch(`/api/lecturers/${user.lecturer_id}`);
            if (meResponse.ok) {
              const me = await meResponse.json();
              const myCourseIds = new Set((me.courses ?? []).map((course) => Number(course.course_id)));
              availableEnrollments = availableEnrollments.filter((item) =>
                myCourseIds.has(Number(item.course_id))
              );
            }
          } catch {
            // Fall back to server-side enforcement if the lookup fails.
          }
        }

        setStudent(studentData);
        setEnrollments(availableEnrollments);
        setPageStatus("success");
      } catch (error) {
        setPageStatus("error");
        setPageError(error.message);
      }
    }

    loadData();
  }, [studentId]);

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
      const response = await fetch("/api/performance", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          enrollment_id: Number(formData.enrollment_id),
          assignments_avg: Number(formData.assignments_avg),
          quizzes_avg: Number(formData.quizzes_avg),
          attendance_pct: Number(formData.attendance_pct),
          midterm_score: Number(formData.midterm_score),
          study_hours_per_week: Number(formData.study_hours_per_week)
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to save score");
      }

      navigate(`/students/${studentId}/profile`, {
        replace: true,
        state: {
          message: `Scores were added for ${data.student_name} in ${data.course_name}.`,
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
          <h1>Add Score</h1>
          <p className="hero-copy">
            Select one enrolled course for this student and record the performance metrics.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-amber" to="/students">
            Back to Student List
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
            <h2>{student ? studentFullName(student) : "Loading student..."}</h2>
            {student ? (
              <p className="summary-text">
                Admission No: {student.admission_no} | Grade: {student.grade_level}
                {student.section ? ` | Section: ${student.section}` : ""}
              </p>
            ) : null}
          </div>

          <form className="student-form" onSubmit={handleSubmit}>
            <div className="form-grid">
              <label className="field field-full">
                <span>Enrollment *</span>
                <select
                  name="enrollment_id"
                  value={formData.enrollment_id}
                  onChange={handleChange}
                  required
                  disabled={pageStatus !== "success" || !enrollments.length}
                >
                  <option value="">Select an enrollment</option>
                  {enrollments.map((enrollment) => (
                    <option key={enrollment.enrollment_id} value={enrollment.enrollment_id}>
                      {enrollment.course_code} - {enrollment.course_name} | {enrollment.academic_year}{" "}
                      {enrollment.term_name} | Slot {enrollment.slot_no}
                    </option>
                  ))}
                </select>
              </label>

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

            {pageStatus === "success" && !enrollments.length ? (
              <p className="status-message form-message">
                No eligible enrollments are available for this student. Add an enrollment first or
                check whether a score already exists.
              </p>
            ) : null}

            {submitError ? (
              <p className="status-message error-message form-message">{submitError}</p>
            ) : null}

            <div className="form-actions">
              <button
                className="hero-button submit-button button-tone-coral"
                type="submit"
                disabled={submitState === "submitting" || pageStatus !== "success" || !enrollments.length}
              >
                {submitState === "submitting" ? "Saving..." : "Save Score"}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
