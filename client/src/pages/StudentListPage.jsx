import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

function formatStudentName(student) {
  return `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim() || "-";
}

export default function StudentListPage() {
  const location = useLocation();
  const [students, setStudents] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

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

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Student Database</p>
          <h1>Student List</h1>
          <p className="hero-copy"></p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-mint" to="/students/new">
            Add Student
          </Link>
          <Link className="secondary-button button-tone-amber" to="/">
            Back to Homepage
          </Link>
        </div>
      </header>

      <section className="table-card">
        <div className="table-toolbar">
          <h2>All Students</h2>
          <span className="pill">
            {status === "loading"
              ? "Loading..."
              : `${students.length} student${students.length === 1 ? "" : "s"}`}
          </span>
        </div>

        {location.state?.message ? (
          <p className="status-message success-message">{location.state.message}</p>
        ) : null}

        {status === "error" ? (
          <p className="status-message error-message">Unable to load students: {error}</p>
        ) : status === "success" && students.length === 0 ? (
          <p className="status-message">No students found in the database yet.</p>
        ) : null}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Admission No</th>
                <th>Name</th>
                <th>Gender</th>
                <th>Grade</th>
                <th>Section</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) => (
                <tr key={student.student_id}>
                  <td className="table-cell-numeric" data-label="ID">{student.student_id}</td>
                  <td className="table-cell-strong" data-label="Admission No">{student.admission_no}</td>
                  <td className="table-cell-strong" data-label="Name">{formatStudentName(student)}</td>
                  <td className="table-cell-muted" data-label="Gender">{student.gender || "-"}</td>
                  <td data-label="Grade">{student.grade_level}</td>
                  <td className="table-cell-muted" data-label="Section">{student.section || "-"}</td>
                  <td data-label="Status">{student.status}</td>
                  <td className="table-cell-actions" data-label="Actions">
                    <div className="row-action-group">
                      <Link
                        className="secondary-button row-action-button button-tone-plum"
                        to={`/students/${student.student_id}/enroll`}
                      >
                        Enroll
                      </Link>
                      <Link
                        className="secondary-button row-action-button button-tone-coral"
                        to={`/students/${student.student_id}/scores/new`}
                      >
                        Add Score
                      </Link>
                      <Link
                        className="secondary-button row-action-button button-tone-sky"
                        to={`/students/${student.student_id}/profile`}
                      >
                        Profile
                      </Link>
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
