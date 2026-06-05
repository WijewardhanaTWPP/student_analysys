import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

const initialFormState = {
  admission_no: "",
  first_name: "",
  last_name: "",
  gender: "",
  date_of_birth: "",
  grade_level: "",
  section: "",
  email: "",
  status: "Active"
};

export default function AddStudentPage() {
  const navigate = useNavigate();
  const [formData, setFormData] = useState(initialFormState);
  const [submitState, setSubmitState] = useState("idle");
  const [error, setError] = useState("");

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
    setError("");

    try {
      const response = await fetch("/api/students", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          ...formData,
          gender: formData.gender || null,
          date_of_birth: formData.date_of_birth || null,
          section: formData.section || null,
          email: formData.email.trim() || null
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to save student");
      }

      navigate("/students", {
        replace: true,
        state: {
          message: `Student ${data.first_name} ${data.last_name} was added successfully.`
        }
      });
    } catch (requestError) {
      setSubmitState("error");
      setError(requestError.message);
    }
  }

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Student Database</p>
          <h1>Add Student</h1>
          <p className="hero-copy">
            Fill in the student details below and save them directly to the database.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-sky" to="/students/bulk-import">
            Bulk Import via Excel
          </Link>
          <Link className="secondary-button button-tone-amber" to="/students">
            Back to Student List
          </Link>
        </div>
      </header>

      <section className="table-card form-card">
        <form className="student-form" onSubmit={handleSubmit}>
          <div className="form-grid">
            <label className="field">
              <span>Admission No *</span>
              <input
                name="admission_no"
                value={formData.admission_no}
                onChange={handleChange}
                placeholder="ADM001"
                required
              />
            </label>

            <label className="field">
              <span>First Name *</span>
              <input
                name="first_name"
                value={formData.first_name}
                onChange={handleChange}
                placeholder="John"
                required
              />
            </label>

            <label className="field">
              <span>Last Name *</span>
              <input
                name="last_name"
                value={formData.last_name}
                onChange={handleChange}
                placeholder="Perera"
                required
              />
            </label>

            <label className="field">
              <span>Gender</span>
              <select name="gender" value={formData.gender} onChange={handleChange}>
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <label className="field">
              <span>Date of Birth</span>
              <input
                name="date_of_birth"
                type="date"
                value={formData.date_of_birth}
                onChange={handleChange}
              />
            </label>

            <label className="field">
              <span>Grade Level *</span>
              <input
                name="grade_level"
                value={formData.grade_level}
                onChange={handleChange}
                placeholder="Grade 12"
                required
              />
            </label>

            <label className="field">
              <span>Section</span>
              <input
                name="section"
                value={formData.section}
                onChange={handleChange}
                placeholder="A"
              />
            </label>

            <label className="field">
              <span>Email</span>
              <input
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="student@example.com"
              />
            </label>

            <label className="field">
              <span>Status</span>
              <select name="status" value={formData.status} onChange={handleChange}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Graduated">Graduated</option>
              </select>
            </label>
          </div>

          {error ? <p className="status-message error-message form-message">{error}</p> : null}

          <div className="form-actions">
            <button
              className="hero-button submit-button button-tone-mint"
              type="submit"
              disabled={submitState === "submitting"}
            >
              {submitState === "submitting" ? "Saving..." : "Save Student"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
