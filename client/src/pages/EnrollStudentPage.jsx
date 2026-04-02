import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

function todayString() {
  return new Date().toISOString().split("T")[0];
}

function studentFullName(student) {
  return `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim();
}

export default function EnrollStudentPage() {
  const navigate = useNavigate();
  const { studentId } = useParams();
  const [student, setStudent] = useState(null);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [pageStatus, setPageStatus] = useState("loading");
  const [pageError, setPageError] = useState("");
  const [submitState, setSubmitState] = useState("idle");
  const [submitError, setSubmitError] = useState("");
  const [formData, setFormData] = useState({
    course_id: "",
    term_id: "",
    slot_no: "1",
    enrollment_date: todayString(),
    enrollment_status: "Enrolled"
  });

  useEffect(() => {
    async function loadData() {
      setPageStatus("loading");
      setPageError("");

      try {
        const [studentResponse, coursesResponse, termsResponse, enrollmentsResponse] = await Promise.all([
          fetch(`/api/students/${studentId}`),
          fetch("/api/courses"),
          fetch("/api/terms"),
          fetch(`/api/students/${studentId}/enrollments`)
        ]);

        const [studentData, coursesData, termsData, enrollmentsData] = await Promise.all([
          studentResponse.json(),
          coursesResponse.json(),
          termsResponse.json(),
          enrollmentsResponse.json()
        ]);

        if (!studentResponse.ok) {
          throw new Error(studentData.message || "Failed to load student");
        }

        if (!coursesResponse.ok) {
          throw new Error(coursesData.message || "Failed to load courses");
        }

        if (!termsResponse.ok) {
          throw new Error(termsData.message || "Failed to load academic terms");
        }

        if (!enrollmentsResponse.ok) {
          throw new Error(enrollmentsData.message || "Failed to load student enrollments");
        }

        setStudent(studentData);
        setCourses(coursesData);
        setTerms(termsData);
        setEnrollments(enrollmentsData);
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

  const selectedTermEnrollments = formData.term_id
    ? enrollments.filter((enrollment) => String(enrollment.term_id) === formData.term_id)
    : [];
  const takenSlots = new Set(selectedTermEnrollments.map((enrollment) => String(enrollment.slot_no)));
  const takenCourseIds = new Set(
    selectedTermEnrollments.map((enrollment) => String(enrollment.course_id))
  );
  const availableSlots = ["1", "2"].filter((slot) => !takenSlots.has(slot));
  const selectedTermName = terms.find((term) => String(term.term_id) === formData.term_id);

  useEffect(() => {
    if (!formData.term_id) {
      return;
    }

    if (!availableSlots.length) {
      if (formData.slot_no !== "") {
        setFormData((current) => ({
          ...current,
          slot_no: ""
        }));
      }
      return;
    }

    if (!availableSlots.includes(formData.slot_no)) {
      setFormData((current) => ({
        ...current,
        slot_no: availableSlots[0]
      }));
    }
  }, [availableSlots, formData.slot_no, formData.term_id]);

  useEffect(() => {
    if (!formData.term_id || !formData.course_id) {
      return;
    }

    if (takenCourseIds.has(formData.course_id)) {
      setFormData((current) => ({
        ...current,
        course_id: ""
      }));
    }
  }, [formData.course_id, formData.term_id, takenCourseIds]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitState("submitting");
    setSubmitError("");

    try {
      const response = await fetch("/api/enrollments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          student_id: Number(studentId),
          course_id: Number(formData.course_id),
          term_id: Number(formData.term_id),
          slot_no: Number(formData.slot_no),
          enrollment_date: formData.enrollment_date,
          enrollment_status: formData.enrollment_status
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to create enrollment");
      }

      navigate("/students", {
        replace: true,
        state: {
          message: `${data.student_name} was enrolled in ${data.course_name}.`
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
          <p className="eyebrow">Enrollment</p>
          <h1>Enroll Student</h1>
          <p className="hero-copy">
            Choose a course and academic term, then save the enrollment for this student.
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
                <span>Course *</span>
                <select
                  name="course_id"
                  value={formData.course_id}
                  onChange={handleChange}
                  required
                  disabled={pageStatus !== "success"}
                >
                  <option value="">Select a course</option>
                  {courses.map((course) => (
                    <option
                      key={course.course_id}
                      value={course.course_id}
                      disabled={formData.term_id && takenCourseIds.has(String(course.course_id))}
                    >
                      {course.course_code} - {course.course_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Academic Term *</span>
                <select
                  name="term_id"
                  value={formData.term_id}
                  onChange={handleChange}
                  required
                  disabled={pageStatus !== "success"}
                >
                  <option value="">Select a term</option>
                  {terms.map((term) => (
                    <option key={term.term_id} value={term.term_id}>
                      {term.academic_year} - {term.term_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Slot Number *</span>
                <select
                  name="slot_no"
                  value={formData.slot_no}
                  onChange={handleChange}
                  required
                  disabled={!formData.term_id || availableSlots.length === 0}
                >
                  <option value="" disabled>
                    {formData.term_id ? "Select a slot" : "Select a term first"}
                  </option>
                  {["1", "2"].map((slot) => (
                    <option key={slot} value={slot} disabled={takenSlots.has(slot)}>
                      {takenSlots.has(slot) ? `${slot} (already used)` : slot}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Enrollment Date *</span>
                <input
                  name="enrollment_date"
                  type="date"
                  value={formData.enrollment_date}
                  onChange={handleChange}
                  required
                />
              </label>

              <label className="field">
                <span>Status</span>
                <select
                  name="enrollment_status"
                  value={formData.enrollment_status}
                  onChange={handleChange}
                >
                  <option value="Enrolled">Enrolled</option>
                  <option value="Completed">Completed</option>
                  <option value="Dropped">Dropped</option>
                  <option value="Withdrawn">Withdrawn</option>
                </select>
              </label>
            </div>

            {terms.length === 0 ? (
              <p className="status-message form-message">
                No academic terms are available yet. Add term records to the database first.
              </p>
            ) : null}

            {courses.length === 0 ? (
              <p className="status-message form-message">
                No courses are available yet. Add a course before creating an enrollment.
              </p>
            ) : null}

            {formData.term_id && availableSlots.length === 0 ? (
              <p className="status-message error-message form-message">
                {selectedTermName
                  ? `Both enrollment slots are already used for ${selectedTermName.academic_year} ${selectedTermName.term_name}.`
                  : "Both enrollment slots are already used for the selected term."}
              </p>
            ) : null}

            {formData.term_id && courses.length > 0 && takenCourseIds.size === courses.length ? (
              <p className="status-message error-message form-message">
                This student is already enrolled in every available course for the selected term.
              </p>
            ) : null}

            {submitError ? (
              <p className="status-message error-message form-message">{submitError}</p>
            ) : null}

            <div className="form-actions">
              <button
                className="hero-button submit-button button-tone-plum"
                type="submit"
                disabled={
                  submitState === "submitting" ||
                  pageStatus !== "success" ||
                  !courses.length ||
                  !terms.length ||
                  !availableSlots.length ||
                  !formData.slot_no
                }
              >
                {submitState === "submitting" ? "Saving..." : "Save Enrollment"}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
