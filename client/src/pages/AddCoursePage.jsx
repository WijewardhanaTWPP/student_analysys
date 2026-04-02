import { useState } from "react";
import { Link } from "react-router-dom";

const initialFormState = {
  course_code: "",
  course_name: "",
  description: "",
  credit_hours: "",
  status: "Active"
};

export default function AddCoursePage() {
  const [formData, setFormData] = useState(initialFormState);
  const [submitState, setSubmitState] = useState("idle");
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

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
    setSuccessMessage("");

    try {
      const response = await fetch("/api/courses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          ...formData,
          description: formData.description || null,
          credit_hours: formData.credit_hours === "" ? null : Number(formData.credit_hours)
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to save course");
      }

      setFormData(initialFormState);
      setSubmitState("success");
      setSuccessMessage(`Course ${data.course_name} was added successfully.`);
    } catch (requestError) {
      setSubmitState("error");
      setError(requestError.message);
    }
  }

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Course Database</p>
          <h1>Add Course</h1>
          <p className="hero-copy">
          
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-amber" to="/">
            Back to Homepage
          </Link>
        </div>
      </header>

      <section className="table-card form-card">
        <form className="student-form" onSubmit={handleSubmit}>
          <div className="form-grid">
            <label className="field">
              <span>Course Code *</span>
              <input
                name="course_code"
                value={formData.course_code}
                onChange={handleChange}
                placeholder="MATH101"
                required
              />
            </label>

            <label className="field">
              <span>Course Name *</span>
              <input
                name="course_name"
                value={formData.course_name}
                onChange={handleChange}
                placeholder="Mathematics"
                required
              />
            </label>

            <label className="field field-full">
              <span>Description</span>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                placeholder="Add a short description for the course"
                rows="4"
              />
            </label>

            <label className="field">
              <span>Credit Hours</span>
              <input
                name="credit_hours"
                type="number"
                min="0"
                step="0.5"
                value={formData.credit_hours}
                onChange={handleChange}
                placeholder="3.0"
              />
            </label>

            <label className="field">
              <span>Status</span>
              <select name="status" value={formData.status} onChange={handleChange}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </label>
          </div>

          {successMessage ? (
            <p className="status-message success-message form-message">{successMessage}</p>
          ) : null}

          {error ? <p className="status-message error-message form-message">{error}</p> : null}

          <div className="form-actions">
            <button
              className="hero-button submit-button button-tone-mint"
              type="submit"
              disabled={submitState === "submitting"}
            >
              {submitState === "submitting" ? "Saving..." : "Save Course"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
