import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import LecturerForm from "../components/LecturerForm";

export default function AddLecturerPage() {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  async function handleSubmit(payload) {
    setSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch("/api/lecturers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || "Failed to save lecturer");
      }

      const fullName = `${data.first_name} ${data.last_name}`.trim();
      navigate("/lecturers", {
        replace: true,
        state: {
          message: `Lecturer ${fullName} was added. They can set a password at the lecturer login (First-time setup) using their email.`
        }
      });
    } catch (requestError) {
      setError(requestError.message);
      setSubmitting(false);
    }
  }

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Lecturer Database</p>
          <h1>Add Lecturer</h1>
          <p className="hero-copy">
            Create a teaching-staff record and assign the courses this lecturer will teach.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-amber" to="/lecturers">
            Back to Lecturers
          </Link>
        </div>
      </header>

      <section className="table-card form-card">
        <LecturerForm
          submitLabel="Save Lecturer"
          submitting={submitting}
          error={error}
          successMessage={successMessage}
          onSubmit={handleSubmit}
        />
      </section>
    </main>
  );
}
