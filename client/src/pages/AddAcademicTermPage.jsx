import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const initialFormState = {
  academic_year: "",
  term_name: "",
  start_date: "",
  end_date: ""
};

export default function AddAcademicTermPage() {
  const [formData, setFormData] = useState(initialFormState);
  const [terms, setTerms] = useState([]);
  const [status, setStatus] = useState("loading");
  const [submitState, setSubmitState] = useState("idle");
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  async function loadTerms() {
    setStatus("loading");

    try {
      const response = await fetch("/api/terms");
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to load academic terms");
      }

      setTerms(data);
      setStatus("success");
    } catch (requestError) {
      setStatus("error");
      setError(requestError.message);
    }
  }

  useEffect(() => {
    loadTerms();
  }, []);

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
      const response = await fetch("/api/terms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          ...formData,
          start_date: formData.start_date || null,
          end_date: formData.end_date || null
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to save academic term");
      }

      setFormData(initialFormState);
      setSubmitState("success");
      setSuccessMessage(`${data.academic_year} ${data.term_name} was added successfully.`);
      await loadTerms();
    } catch (requestError) {
      setSubmitState("error");
      setError(requestError.message);
    }
  }

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Academic Terms</p>
          <h1>Add Academic Term</h1>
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
              <span>Academic Year *</span>
              <input
                name="academic_year"
                value={formData.academic_year}
                onChange={handleChange}
                placeholder="2026"
                required
              />
            </label>

            <label className="field">
              <span>Term Name *</span>
              <select
                name="term_name"
                value={formData.term_name}
                onChange={handleChange}
                required
              >
                <option value="">Select a term</option>
                <option value="Term 1">Term 1</option>
                <option value="Term 2">Term 2</option>
              </select>
            </label>

            <label className="field">
              <span>Start Date</span>
              <input
                name="start_date"
                type="date"
                value={formData.start_date}
                onChange={handleChange}
              />
            </label>

            <label className="field">
              <span>End Date</span>
              <input
                name="end_date"
                type="date"
                value={formData.end_date}
                onChange={handleChange}
              />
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
              {submitState === "submitting" ? "Saving..." : "Save Academic Term"}
            </button>
          </div>
        </form>
      </section>

      <section className="table-card">
        <div className="table-toolbar">
          <h2>Recorded Terms</h2>
          <span className="pill">
            {status === "loading" ? "Loading..." : `${terms.length} term${terms.length === 1 ? "" : "s"}`}
          </span>
        </div>

        {status === "error" ? (
          <p className="status-message error-message form-message">{error}</p>
        ) : status === "success" && terms.length === 0 ? (
          <p className="status-message form-message">No academic terms recorded yet.</p>
        ) : null}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Academic Year</th>
                <th>Term Name</th>
                <th>Start Date</th>
                <th>End Date</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => (
                <tr key={term.term_id}>
                  <td className="table-cell-numeric" data-label="ID">{term.term_id}</td>
                  <td className="table-cell-strong" data-label="Academic Year">{term.academic_year}</td>
                  <td data-label="Term Name">{term.term_name}</td>
                  <td className="table-cell-muted" data-label="Start Date">
                    {term.start_date ? String(term.start_date).slice(0, 10) : "-"}
                  </td>
                  <td className="table-cell-muted" data-label="End Date">
                    {term.end_date ? String(term.end_date).slice(0, 10) : "-"}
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
