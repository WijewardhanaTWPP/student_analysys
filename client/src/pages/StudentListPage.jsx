import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function UserIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-4.5 6a4.5 4.5 0 0 1 9 0" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

function EnrollLinkIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-4 6a4 4 0 0 1 7.72-1.5M11 10.5l1.5 1.5 2.5-2.5" />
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
  "linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)",
  "linear-gradient(135deg, #059669 0%, #3b82f6 100%)",
  "linear-gradient(135deg, #d97706 0%, #ef4444 100%)",
  "linear-gradient(135deg, #06b6d4 0%, #3b82f6 100%)",
  "linear-gradient(135deg, #10b981 0%, #6366f1 100%)",
];

function formatStudentName(student) {
  return `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim() || "-";
}

function getInitials(student) {
  const first = (student.first_name ?? "")[0] ?? "";
  const last = (student.last_name ?? "")[0] ?? "";
  return (first + last).toUpperCase() || "?";
}

function getAvatarStyle(studentId) {
  return { background: AVATAR_GRADIENTS[Number(studentId) % AVATAR_GRADIENTS.length] };
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function getStatusTone(status) {
  const normalizedStatus = normalizeText(status).toLowerCase();

  if (normalizedStatus === "active") {
    return "status-badge-active";
  }

  if (normalizedStatus === "graduated") {
    return "status-badge-graduated";
  }

  return "status-badge-inactive";
}

export default function StudentListPage() {
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [students, setStudents] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sectionFilter, setSectionFilter] = useState("All");
  const [deletingId, setDeletingId] = useState(null);
  const [notifyState, setNotifyState] = useState("idle");
  const [notifyResult, setNotifyResult] = useState(null);

  async function loadStudents() {
    setStatus("loading");
    setError("");

    try {
      const response = await fetch("/api/students");

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }

      const data = await response.json();
      setStudents(data);
      setStatus("success");
    } catch (requestError) {
      setStudents([]);
      setError(requestError.message);
      setStatus("error");
    }
  }

  useEffect(() => {
    loadStudents();
  }, []);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const availableSections = Array.from(
    new Set(
      students
        .map((student) => normalizeText(student.section))
        .filter(Boolean)
    )
  ).sort((left, right) => left.localeCompare(right));

  const activeStudentCount = students.filter(
    (student) => normalizeText(student.status).toLowerCase() === "active"
  ).length;
  const graduatedStudentCount = students.filter(
    (student) => normalizeText(student.status).toLowerCase() === "graduated"
  ).length;
  const filteredStudents = students.filter((student) => {
    const studentName = formatStudentName(student).toLowerCase();
    const admissionNo = normalizeText(student.admission_no).toLowerCase();
    const studentId = String(student.student_id ?? "").toLowerCase();
    const studentSection = normalizeText(student.section);
    const studentStatus = normalizeText(student.status);

    const matchesSearch =
      normalizedSearch === "" ||
      studentName.includes(normalizedSearch) ||
      admissionNo.includes(normalizedSearch) ||
      studentId.includes(normalizedSearch);
    const matchesStatus =
      statusFilter === "All" || studentStatus.toLowerCase() === statusFilter.toLowerCase();
    const matchesSection = sectionFilter === "All" || studentSection === sectionFilter;

    return matchesSearch && matchesStatus && matchesSection;
  });
  const hasActiveFilters =
    normalizedSearch !== "" || statusFilter !== "All" || sectionFilter !== "All";

  function clearFilters() {
    setSearchQuery("");
    setStatusFilter("All");
    setSectionFilter("All");
  }

  async function handleNotifyHighRisk() {
    const confirmed = window.confirm(
      "Send email alerts to every student currently flagged as High risk?\n\nStudents without an email on file or who were notified within the cooldown window (24 hours) will be skipped."
    );
    if (!confirmed) return;

    setNotifyState("sending");
    setNotifyResult(null);

    try {
      const response = await fetch("/api/alerts/bulk-send-high-risk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || `Request failed with status ${response.status}`);
      }

      setNotifyState("success");
      setNotifyResult(data);
    } catch (notifyError) {
      setNotifyState("error");
      setNotifyResult({ error: notifyError.message });
    }
  }

  async function handleDeleteStudent(student) {
    const studentName = formatStudentName(student);
    const confirmed = window.confirm(
      `Are you sure you want to permanently delete "${studentName}"?\n\nThis will remove all their enrollments, scores, and predictions from the database. This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingId(student.student_id);

    try {
      const response = await fetch(`/api/students/${student.student_id}`, { method: "DELETE" });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Request failed with status ${response.status}`);
      }

      setStudents((prev) => prev.filter((s) => s.student_id !== student.student_id));
    } catch (deleteError) {
      alert(`Failed to delete student: ${deleteError.message}`);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="page-shell student-list-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Student Database</p>
          <h1>Student List</h1>
          <p className="hero-copy">
            Scan the roster quickly, filter it down in seconds, and jump straight into each
            student&apos;s next action.
          </p>
        </div>
        <div className="header-actions">
          {isAdmin ? (
            <>
              <Link className="secondary-button button-tone-mint" to="/students/new">
                Add Student
              </Link>
              <Link className="secondary-button button-tone-plum" to="/enrollments/bulk">
                Bulk Enroll
              </Link>
            </>
          ) : null}
          {/* Bulk scores is available to lecturers too (scoped to their courses). */}
          <Link className="secondary-button button-tone-sky" to="/scores/bulk">
            Bulk Scores
          </Link>
          {isAdmin ? (
            <button
              className="secondary-button button-tone-coral"
              type="button"
              onClick={handleNotifyHighRisk}
              disabled={notifyState === "sending"}
            >
              {notifyState === "sending" ? "Sending..." : "Notify High-Risk Students"}
            </button>
          ) : null}
          <Link className="secondary-button button-tone-amber" to={isAdmin ? "/" : "/teaching"}>
            {isAdmin ? "Back to Homepage" : "Back to Dashboard"}
          </Link>
        </div>
      </header>

      <section className="student-list-overview" aria-label="Student list summary">
        <article className="student-list-stat">
          <span className="student-list-stat-label">Total Students</span>
          <strong className="student-list-stat-value">{students.length}</strong>
          <span className="student-list-stat-note">Roster records currently available</span>
        </article>
        <article className="student-list-stat">
          <span className="student-list-stat-label">Active</span>
          <strong className="student-list-stat-value">{activeStudentCount}</strong>
          <span className="student-list-stat-note">Students currently in progress</span>
        </article>
        <article className="student-list-stat">
          <span className="student-list-stat-label">Graduated</span>
          <strong className="student-list-stat-value">{graduatedStudentCount}</strong>
          <span className="student-list-stat-note">Completed student records</span>
        </article>
        <article className="student-list-stat">
          <span className="student-list-stat-label">Sections</span>
          <strong className="student-list-stat-value">{availableSections.length}</strong>
          <span className="student-list-stat-note">Distinct sections represented</span>
        </article>
      </section>

      <section className="table-card">
        <div className="table-toolbar table-toolbar-rich">
          <div className="table-toolbar-title">
            <div className="table-toolbar-heading">
              <h2>All Students</h2>
              <span className="pill">
                {status === "loading"
                  ? "Loading..."
                  : `${filteredStudents.length} of ${students.length} student${
                      students.length === 1 ? "" : "s"
                    }`}
              </span>
            </div>
            <p className="table-toolbar-support">
              Search by student name, admission number, or ID, then narrow the list by status
              or section.
            </p>
          </div>

          <div className="table-controls">
            <label className="table-control table-control-search">
              <span>Search</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search students"
              />
            </label>

            <label className="table-control">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="All">All statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Graduated">Graduated</option>
              </select>
            </label>

            <label className="table-control">
              <span>Section</span>
              <select value={sectionFilter} onChange={(event) => setSectionFilter(event.target.value)}>
                <option value="All">All sections</option>
                {availableSections.map((section) => (
                  <option key={section} value={section}>
                    {section}
                  </option>
                ))}
              </select>
            </label>

            <button
              className="secondary-button primary-outline-button table-toolbar-button"
              type="button"
              onClick={loadStudents}
              disabled={status === "loading"}
            >
              {status === "loading" ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {location.state?.message ? (
          <p className="status-message success-message">{location.state.message}</p>
        ) : null}

        {notifyState === "success" && notifyResult ? (
          <p className="status-message success-message">
            High-risk alert run: {notifyResult.sent_count} sent
            {notifyResult.skipped_count ? `, ${notifyResult.skipped_count} skipped` : ""}
            {notifyResult.failed_count ? `, ${notifyResult.failed_count} failed` : ""}
            {notifyResult.total_candidates === 0 ? " (no High-risk students currently flagged)." : "."}
          </p>
        ) : null}

        {notifyState === "error" && notifyResult ? (
          <p className="status-message error-message">
            Failed to send alerts: {notifyResult.error}
          </p>
        ) : null}

        {status === "error" ? (
          <p className="status-message error-message">Unable to load students: {error}</p>
        ) : status === "success" && students.length === 0 ? (
          <p className="status-message">No students found in the database yet.</p>
        ) : status === "success" && filteredStudents.length === 0 ? (
          <div className="table-empty-state">
            <p className="status-message form-message">
              No students match the current search or filter settings.
            </p>
            {hasActiveFilters ? (
              <button
                className="secondary-button primary-outline-button table-empty-action"
                type="button"
                onClick={clearFilters}
              >
                Clear Filters
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="table-wrap table-wrap-modern">
          <table className="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Gender</th>
                <th>Grade</th>
                <th>Section</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredStudents.map((student) => (
                <tr key={student.student_id}>
                  <td className="table-cell-strong" data-label="Student">
                    <div className="student-primary-cell">
                      <div
                        className="student-avatar"
                        aria-hidden="true"
                        style={getAvatarStyle(student.student_id)}
                      >
                        {getInitials(student)}
                      </div>
                      <div className="student-primary-info">
                        <span className="student-primary-name">{formatStudentName(student)}</span>
                        <span className="student-primary-meta">
                          {student.admission_no || "No admission no."}{" "}
                          <span className="student-primary-divider">·</span> #{student.student_id}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="table-cell-muted" data-label="Gender">{student.gender || "-"}</td>
                  <td data-label="Grade">
                    <span className="table-badge">{student.grade_level}</span>
                  </td>
                  <td data-label="Section">
                    <span className="table-badge table-badge-subtle">{student.section || "Unassigned"}</span>
                  </td>
                  <td data-label="Status">
                    <span className={`status-badge ${getStatusTone(student.status)}`.trim()}>
                      {student.status || "Unknown"}
                    </span>
                  </td>
                  <td className="table-cell-actions" data-label="Actions">
                    <div className="row-action-group">
                      <div className="row-action-segment">
                        <Link
                          className="row-action-btn row-action-btn-profile"
                          to={`/students/${student.student_id}/profile`}
                          title="View profile"
                        >
                          <UserIcon />
                          Profile
                        </Link>
                        <Link
                          className="row-action-btn row-action-btn-score"
                          to={`/students/${student.student_id}/scores/new`}
                          title="Add score"
                        >
                          <PlusIcon />
                          Score
                        </Link>
                        {isAdmin ? (
                          <Link
                            className="row-action-btn row-action-btn-enroll"
                            to={`/students/${student.student_id}/enroll`}
                            title="Enroll student"
                          >
                            <EnrollLinkIcon />
                            Enroll
                          </Link>
                        ) : null}
                      </div>
                      {isAdmin ? (
                        <button
                          className="row-action-btn-remove"
                          type="button"
                          title={deletingId === student.student_id ? "Removing…" : "Remove student"}
                          onClick={() => handleDeleteStudent(student)}
                          disabled={deletingId === student.student_id}
                          aria-label="Remove student"
                        >
                          <TrashIcon />
                        </button>
                      ) : null}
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
