import { useEffect, useMemo, useState } from "react";

const TITLE_OPTIONS = [
  "Professor",
  "Associate Professor",
  "Senior Lecturer",
  "Lecturer",
  "Instructor",
  "Visiting Lecturer",
  "Teaching Assistant"
];

function emptyForm() {
  return {
    employee_no: "",
    title: "",
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    department: "",
    specialization: "",
    hire_date: "",
    status: "Active"
  };
}

// Maps an existing lecturer record (from the API) onto the form shape.
function formFromLecturer(lecturer) {
  if (!lecturer) return emptyForm();
  return {
    employee_no: lecturer.employee_no ?? "",
    title: lecturer.title ?? "",
    first_name: lecturer.first_name ?? "",
    last_name: lecturer.last_name ?? "",
    email: lecturer.email ?? "",
    phone: lecturer.phone ?? "",
    department: lecturer.department ?? "",
    specialization: lecturer.specialization ?? "",
    hire_date: lecturer.hire_date ? String(lecturer.hire_date).slice(0, 10) : "",
    status: lecturer.status ?? "Active"
  };
}

/**
 * Shared add/edit form for a lecturer, including the many-to-many course picker.
 * The parent owns the API call: it passes `onSubmit(payload)` (which should throw
 * on failure) plus `submitting`, `error`, and `successMessage` for display.
 */
export default function LecturerForm({
  initialLecturer = null,
  submitLabel = "Save Lecturer",
  submitting = false,
  error = "",
  successMessage = "",
  onSubmit
}) {
  const [formData, setFormData] = useState(() => formFromLecturer(initialLecturer));
  const [selectedCourseIds, setSelectedCourseIds] = useState(
    () => new Set((initialLecturer?.courses ?? []).map((course) => Number(course.course_id)))
  );
  const [courses, setCourses] = useState([]);
  const [coursesStatus, setCoursesStatus] = useState("loading");

  // Re-seed when the lecturer being edited finishes loading.
  useEffect(() => {
    setFormData(formFromLecturer(initialLecturer));
    setSelectedCourseIds(
      new Set((initialLecturer?.courses ?? []).map((course) => Number(course.course_id)))
    );
  }, [initialLecturer]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/courses");
        if (!response.ok) throw new Error(`status ${response.status}`);
        const data = await response.json();
        if (active) {
          setCourses(Array.isArray(data) ? data : []);
          setCoursesStatus("ready");
        }
      } catch {
        if (active) setCoursesStatus("error");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function handleChange(event) {
    const { name, value } = event.target;
    setFormData((current) => ({ ...current, [name]: value }));
  }

  function toggleCourse(courseId) {
    setSelectedCourseIds((current) => {
      const next = new Set(current);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  }

  const selectedCount = selectedCourseIds.size;
  const sortedCourses = useMemo(
    () =>
      [...courses].sort((a, b) =>
        String(a.course_code ?? "").localeCompare(String(b.course_code ?? ""))
      ),
    [courses]
  );

  function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    const payload = {
      ...formData,
      title: formData.title || null,
      phone: formData.phone || null,
      department: formData.department || null,
      specialization: formData.specialization || null,
      hire_date: formData.hire_date || null,
      course_ids: [...selectedCourseIds]
    };
    onSubmit(payload);
  }

  return (
    <form className="student-form" onSubmit={handleSubmit}>
      <div className="form-grid">
        <label className="field">
          <span>Employee No *</span>
          <input
            name="employee_no"
            value={formData.employee_no}
            onChange={handleChange}
            placeholder="EMP-1001"
            required
          />
        </label>

        <label className="field">
          <span>Title</span>
          <select name="title" value={formData.title} onChange={handleChange}>
            <option value="">— Select title —</option>
            {TITLE_OPTIONS.map((title) => (
              <option key={title} value={title}>
                {title}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>First Name *</span>
          <input
            name="first_name"
            value={formData.first_name}
            onChange={handleChange}
            placeholder="Jane"
            required
          />
        </label>

        <label className="field">
          <span>Last Name *</span>
          <input
            name="last_name"
            value={formData.last_name}
            onChange={handleChange}
            placeholder="Doe"
            required
          />
        </label>

        <label className="field">
          <span>Email *</span>
          <input
            name="email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            placeholder="jane.doe@school.edu"
            required
          />
        </label>

        <label className="field">
          <span>Phone</span>
          <input
            name="phone"
            value={formData.phone}
            onChange={handleChange}
            placeholder="+94 71 234 5678"
          />
        </label>

        <label className="field">
          <span>Department</span>
          <input
            name="department"
            value={formData.department}
            onChange={handleChange}
            placeholder="Computer Science"
          />
        </label>

        <label className="field">
          <span>Specialization</span>
          <input
            name="specialization"
            value={formData.specialization}
            onChange={handleChange}
            placeholder="Machine Learning"
          />
        </label>

        <label className="field">
          <span>Hire Date</span>
          <input name="hire_date" type="date" value={formData.hire_date} onChange={handleChange} />
        </label>

        <label className="field">
          <span>Status</span>
          <select name="status" value={formData.status} onChange={handleChange}>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>
        </label>

        <div className="field field-full">
          <span className="course-picker-label">
            Assigned Courses
            <span className="course-picker-count">
              {selectedCount} selected
            </span>
          </span>

          {coursesStatus === "loading" ? (
            <p className="status-message form-message">Loading courses…</p>
          ) : coursesStatus === "error" ? (
            <p className="status-message error-message form-message">
              Could not load the course list.
            </p>
          ) : sortedCourses.length === 0 ? (
            <p className="status-message form-message">
              No courses exist yet. Add courses first, then assign them here.
            </p>
          ) : (
            <div className="course-picker" role="group" aria-label="Assign courses">
              {sortedCourses.map((course) => {
                const id = Number(course.course_id);
                const selected = selectedCourseIds.has(id);
                return (
                  <button
                    type="button"
                    key={id}
                    className={`course-chip ${selected ? "course-chip-selected" : ""}`.trim()}
                    onClick={() => toggleCourse(id)}
                    aria-pressed={selected}
                  >
                    <span className="course-chip-code">{course.course_code}</span>
                    <span className="course-chip-name">{course.course_name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {successMessage ? (
        <p className="status-message success-message form-message">{successMessage}</p>
      ) : null}

      {error ? <p className="status-message error-message form-message">{error}</p> : null}

      <div className="form-actions">
        <button
          className="hero-button submit-button button-tone-mint"
          type="submit"
          disabled={submitting}
        >
          {submitting ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}
