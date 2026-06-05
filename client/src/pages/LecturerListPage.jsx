import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

function EditIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.5 2.5l2 2L6 12l-2.5.5L4 10l7.5-7.5Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4.5h10M6 4.5V3h4v1.5M5 4.5l.7 8h4.6l.7-8" />
    </svg>
  );
}

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)",
  "linear-gradient(135deg, #0ea5e9 0%, #6366f1 100%)",
  "linear-gradient(135deg, #059669 0%, #0ea5e9 100%)",
  "linear-gradient(135deg, #d97706 0%, #db2777 100%)",
  "linear-gradient(135deg, #db2777 0%, #8b5cf6 100%)",
  "linear-gradient(135deg, #0d9488 0%, #6366f1 100%)"
];

function lecturerName(lecturer) {
  return `${lecturer.first_name ?? ""} ${lecturer.last_name ?? ""}`.trim() || "-";
}

function getInitials(lecturer) {
  const first = (lecturer.first_name ?? "")[0] ?? "";
  const last = (lecturer.last_name ?? "")[0] ?? "";
  return (first + last).toUpperCase() || "?";
}

function getAvatarStyle(lecturerId) {
  return { background: AVATAR_GRADIENTS[Number(lecturerId) % AVATAR_GRADIENTS.length] };
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function statusTone(status) {
  return normalizeText(status).toLowerCase() === "active"
    ? "status-badge-active"
    : "status-badge-inactive";
}

export default function LecturerListPage() {
  const location = useLocation();
  const [lecturers, setLecturers] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [deletingId, setDeletingId] = useState(null);
  const [flash, setFlash] = useState(location.state?.message || "");

  async function loadLecturers() {
    setStatus("loading");
    setError("");
    try {
      const response = await fetch("/api/lecturers");
      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }
      const data = await response.json();
      setLecturers(Array.isArray(data) ? data : []);
      setStatus("success");
    } catch (requestError) {
      setLecturers([]);
      setError(requestError.message);
      setStatus("error");
    }
  }

  useEffect(() => {
    loadLecturers();
  }, []);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const activeCount = lecturers.filter(
    (l) => normalizeText(l.status).toLowerCase() === "active"
  ).length;
  const totalAssignments = lecturers.reduce((sum, l) => sum + (l.course_count ?? 0), 0);

  const filtered = lecturers.filter((lecturer) => {
    const haystack = [
      lecturerName(lecturer),
      lecturer.email,
      lecturer.employee_no,
      lecturer.department,
      lecturer.specialization
    ]
      .map((value) => normalizeText(value).toLowerCase())
      .join(" ");
    const matchesSearch = normalizedSearch === "" || haystack.includes(normalizedSearch);
    const matchesStatus =
      statusFilter === "All" || normalizeText(lecturer.status).toLowerCase() === statusFilter.toLowerCase();
    return matchesSearch && matchesStatus;
  });

  async function handleDelete(lecturer) {
    const name = lecturerName(lecturer);
    const confirmed = window.confirm(
      `Delete lecturer "${name}"?\n\nThis removes the lecturer and their course assignments. This action cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingId(lecturer.lecturer_id);
    try {
      const response = await fetch(`/api/lecturers/${lecturer.lecturer_id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Request failed with status ${response.status}`);
      }
      setLecturers((prev) => prev.filter((l) => l.lecturer_id !== lecturer.lecturer_id));
      setFlash(`Lecturer ${name} was deleted.`);
    } catch (deleteError) {
      alert(`Could not delete lecturer: ${deleteError.message}`);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="page-shell student-list-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Lecturer Database</p>
          <h1>Lecturers</h1>
          <p className="hero-copy">
            Manage teaching staff and the courses they teach. Add a lecturer, edit their details,
            or reassign their courses at any time.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-mint" to="/lecturers/new">
            Add Lecturer
          </Link>
          <Link className="secondary-button button-tone-amber" to="/">
            Back to Homepage
          </Link>
        </div>
      </header>

      <section className="student-list-overview" aria-label="Lecturer summary">
        <article className="student-list-stat">
          <span className="student-list-stat-label">Total Lecturers</span>
          <strong className="student-list-stat-value">{lecturers.length}</strong>
          <span className="student-list-stat-note">Teaching-staff records</span>
        </article>
        <article className="student-list-stat">
          <span className="student-list-stat-label">Active</span>
          <strong className="student-list-stat-value">{activeCount}</strong>
          <span className="student-list-stat-note">Currently teaching</span>
        </article>
        <article className="student-list-stat">
          <span className="student-list-stat-label">Course Assignments</span>
          <strong className="student-list-stat-value">{totalAssignments}</strong>
          <span className="student-list-stat-note">Lecturer–course links</span>
        </article>
      </section>

      <section className="table-card">
        <div className="table-toolbar table-toolbar-rich">
          <div className="table-toolbar-title">
            <div className="table-toolbar-heading">
              <h2>All Lecturers</h2>
              <span className="pill">
                {status === "loading"
                  ? "Loading..."
                  : `${filtered.length} of ${lecturers.length} lecturer${
                      lecturers.length === 1 ? "" : "s"
                    }`}
              </span>
            </div>
            <p className="table-toolbar-support">
              Search by name, email, employee number, department, or specialization.
            </p>
          </div>

          <div className="table-controls">
            <label className="table-control table-control-search">
              <span>Search</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search lecturers"
              />
            </label>

            <label className="table-control">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="All">All statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </label>

            <button
              className="secondary-button primary-outline-button table-toolbar-button"
              type="button"
              onClick={loadLecturers}
              disabled={status === "loading"}
            >
              {status === "loading" ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {flash ? <p className="status-message success-message">{flash}</p> : null}

        {status === "error" ? (
          <p className="status-message error-message">Unable to load lecturers: {error}</p>
        ) : status === "success" && lecturers.length === 0 ? (
          <p className="status-message">No lecturers added yet. Click “Add Lecturer” to begin.</p>
        ) : status === "success" && filtered.length === 0 ? (
          <p className="status-message form-message">No lecturers match the current search or filter.</p>
        ) : null}

        <div className="table-wrap table-wrap-modern">
          <table className="data-table">
            <thead>
              <tr>
                <th>Lecturer</th>
                <th>Department</th>
                <th>Courses</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((lecturer) => (
                <tr key={lecturer.lecturer_id}>
                  <td className="table-cell-strong" data-label="Lecturer">
                    <div className="student-primary-cell">
                      <div
                        className="student-avatar"
                        aria-hidden="true"
                        style={getAvatarStyle(lecturer.lecturer_id)}
                      >
                        {getInitials(lecturer)}
                      </div>
                      <div className="student-primary-info">
                        <span className="student-primary-name">
                          {lecturer.title ? `${lecturer.title} ` : ""}
                          {lecturerName(lecturer)}
                        </span>
                        <span className="student-primary-meta">
                          {lecturer.email || "No email"}{" "}
                          <span className="student-primary-divider">·</span>{" "}
                          {lecturer.employee_no || "—"}
                          {lecturer.has_account ? (
                            <>
                              {" "}
                              <span className="student-primary-divider">·</span>{" "}
                              <span className="table-badge table-badge-subtle">
                                {lecturer.account_role !== "lecturer"
                                  ? `${lecturer.account_role} login`
                                  : lecturer.account_password_set
                                    ? "login"
                                    : "login pending"}
                              </span>
                            </>
                          ) : null}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="table-cell-muted" data-label="Department">
                    {lecturer.department || "—"}
                  </td>
                  <td data-label="Courses">
                    {lecturer.courses && lecturer.courses.length > 0 ? (
                      <div className="course-tag-row">
                        {lecturer.courses.slice(0, 3).map((course) => (
                          <span className="table-badge table-badge-subtle" key={course.course_id}>
                            {course.course_code}
                          </span>
                        ))}
                        {lecturer.courses.length > 3 ? (
                          <span className="table-badge table-badge-subtle">
                            +{lecturer.courses.length - 3}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="table-cell-muted">No courses</span>
                    )}
                  </td>
                  <td data-label="Status">
                    <span className={`status-badge ${statusTone(lecturer.status)}`.trim()}>
                      {lecturer.status || "Unknown"}
                    </span>
                  </td>
                  <td className="table-cell-actions" data-label="Actions">
                    <div className="row-action-group">
                      <div className="row-action-segment">
                        <Link
                          className="row-action-btn row-action-btn-profile"
                          to={`/lecturers/${lecturer.lecturer_id}/edit`}
                          title="Edit lecturer"
                        >
                          <EditIcon />
                          Edit
                        </Link>
                      </div>
                      <button
                        className="row-action-btn-remove"
                        type="button"
                        title={deletingId === lecturer.lecturer_id ? "Removing…" : "Remove lecturer"}
                        onClick={() => handleDelete(lecturer)}
                        disabled={deletingId === lecturer.lecturer_id}
                        aria-label="Remove lecturer"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
