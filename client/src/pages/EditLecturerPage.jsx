import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import LecturerForm from "../components/LecturerForm";

export default function EditLecturerPage() {
  const { lecturerId } = useParams();
  const navigate = useNavigate();

  const [lecturer, setLecturer] = useState(null);
  const [loadStatus, setLoadStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Login-account section state.
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [accountMessage, setAccountMessage] = useState("");

  const loadLecturer = useCallback(async () => {
    setLoadStatus("loading");
    try {
      const response = await fetch(`/api/lecturers/${lecturerId}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Request failed with status ${response.status}`);
      }
      const data = await response.json();
      setLecturer(data);
      setLoadStatus("ready");
    } catch (requestError) {
      setLoadError(requestError.message);
      setLoadStatus("error");
    }
  }, [lecturerId]);

  useEffect(() => {
    loadLecturer();
  }, [loadLecturer]);

  async function handleSubmit(payload) {
    setSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch(`/api/lecturers/${lecturerId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || "Failed to update lecturer");
      }

      setLecturer(data);
      setSuccessMessage("Lecturer updated successfully.");
      setSubmitting(false);
    } catch (requestError) {
      setError(requestError.message);
      setSubmitting(false);
    }
  }

  async function runAccountAction(method, path, confirmText, successText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setAccountBusy(true);
    setAccountError("");
    setAccountMessage("");
    try {
      const response = await fetch(path, { method });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || "Action failed");
      }
      setAccountMessage(data.message || successText);
      await loadLecturer();
    } catch (requestError) {
      setAccountError(requestError.message);
    } finally {
      setAccountBusy(false);
    }
  }

  const handleEnableLogin = () =>
    runAccountAction("POST", `/api/lecturers/${lecturerId}/account`, null, "Login enabled.");

  const handleResetPassword = () =>
    runAccountAction(
      "POST",
      `/api/lecturers/${lecturerId}/account/reset`,
      "Reset this lecturer's password? They will set a new one at the lecturer login.",
      "Password reset."
    );

  const handleRemoveAccount = () =>
    runAccountAction(
      "DELETE",
      `/api/lecturers/${lecturerId}/account`,
      "Remove this lecturer's login? They will no longer be able to sign in.",
      "Login removed."
    );

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Lecturer Database</p>
          <h1>Edit Lecturer</h1>
          <p className="hero-copy">
            Update this lecturer&apos;s details, adjust their courses, and manage their login.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-amber" to="/lecturers">
            Back to Lecturers
          </Link>
        </div>
      </header>

      {loadStatus === "loading" ? (
        <section className="table-card form-card">
          <p className="status-message form-message">Loading lecturer…</p>
        </section>
      ) : loadStatus === "error" ? (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">
            Unable to load lecturer: {loadError}
          </p>
        </section>
      ) : (
        <>
          <section className="table-card form-card">
            <LecturerForm
              initialLecturer={lecturer}
              submitLabel="Save Changes"
              submitting={submitting}
              error={error}
              successMessage={successMessage}
              onSubmit={handleSubmit}
            />
          </section>

          <section className="table-card form-card">
            <div className="account-section-head">
              <h2>Login Account</h2>
              {!lecturer.has_account ? (
                <span className="status-badge status-badge-inactive">No login</span>
              ) : lecturer.account_role !== "lecturer" ? (
                <span className="status-badge status-badge-active">{lecturer.account_role} login</span>
              ) : lecturer.account_password_set ? (
                <span className="status-badge status-badge-active">Active</span>
              ) : (
                <span className="status-badge account-status-pending">Pending</span>
              )}
            </div>

            {accountError ? (
              <p className="status-message error-message form-message">{accountError}</p>
            ) : null}
            {accountMessage ? (
              <p className="status-message success-message form-message">{accountMessage}</p>
            ) : null}

            {!lecturer.has_account ? (
              <>
                <p className="summary-text">
                  This lecturer has no login yet. Enable one and they can set their own password at the
                  lecturer login using <strong>{lecturer.email}</strong>.
                </p>
                <div className="form-actions">
                  <button
                    type="button"
                    className="hero-button submit-button button-tone-mint"
                    onClick={handleEnableLogin}
                    disabled={accountBusy}
                  >
                    {accountBusy ? "Working…" : "Enable login"}
                  </button>
                </div>
              </>
            ) : lecturer.account_role !== "lecturer" ? (
              <p className="summary-text">
                This lecturer is linked to an <strong>{lecturer.account_role}</strong> account
                ({lecturer.account_email}). Manage that account from the admin tools.
              </p>
            ) : lecturer.account_password_set ? (
              <>
                <p className="summary-text">
                  Active — this lecturer can sign in as <strong>{lecturer.account_email}</strong> at the
                  lecturer login.
                </p>
                <div className="form-actions">
                  <button
                    type="button"
                    className="secondary-button button-tone-sky"
                    onClick={handleResetPassword}
                    disabled={accountBusy}
                  >
                    Reset password
                  </button>
                  <button
                    type="button"
                    className="secondary-button button-tone-coral"
                    onClick={handleRemoveAccount}
                    disabled={accountBusy}
                  >
                    Remove login
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="summary-text">
                  Pending — waiting for <strong>{lecturer.account_email}</strong> to set a password at the{" "}
                  <strong>lecturer login → First-time setup</strong>. They&apos;re not able to sign in until
                  they do.
                </p>
                <div className="form-actions">
                  <button
                    type="button"
                    className="secondary-button button-tone-coral"
                    onClick={handleRemoveAccount}
                    disabled={accountBusy}
                  >
                    Remove login
                  </button>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
