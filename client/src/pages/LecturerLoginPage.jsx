import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function BrandMark() {
  return (
    <svg aria-hidden="true" className="auth-logo" viewBox="0 0 24 24" fill="none">
      <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M6 10v4.5c0 1.5 2.7 2.5 6 2.5s6-1 6-2.5V10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21 7.5V13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function EyeIcon({ off }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" width="18" height="18">
      <path d="M1.7 10S4.5 4.5 10 4.5 18.3 10 18.3 10 15.5 15.5 10 15.5 1.7 10 1.7 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.5" />
      {off ? <path d="M3 3l14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> : null}
    </svg>
  );
}

export default function LecturerLoginPage() {
  const { login, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState("signin"); // "signin" | "activate"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [info, setInfo] = useState("");

  // Already signed in? Send them to the right place.
  useEffect(() => {
    if (isAuthenticated && user) {
      if (user.role === "lecturer") navigate("/teaching", { replace: true });
      else if (user.role === "student" && user.student_id) navigate(`/students/${user.student_id}/profile`, { replace: true });
      else navigate("/", { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  function switchMode(next) {
    setMode(next);
    setFormError("");
    setInfo("");
    setPassword("");
    setConfirm("");
  }

  async function handleSignIn(event) {
    event.preventDefault();
    setFormError("");
    if (!EMAIL_RE.test(email.trim()) || password.length === 0) {
      setFormError("Enter your email and password.");
      return;
    }
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate("/teaching", { replace: true });
    } catch (error) {
      setFormError(error.message || "Unable to sign in. Please try again.");
      setSubmitting(false);
    }
  }

  async function handleActivate(event) {
    event.preventDefault();
    setFormError("");
    setInfo("");

    if (!EMAIL_RE.test(email.trim())) {
      setFormError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setFormError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setFormError("The two passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/lecturer/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || "Could not set your password.");
      }
      // Password set — sign them straight in.
      await login(email.trim(), password);
      navigate("/teaching", { replace: true });
    } catch (error) {
      setFormError(error.message || "Could not set your password.");
      setSubmitting(false);
    }
  }

  const isActivate = mode === "activate";

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand">
          <span className="auth-logo-mark" aria-hidden="true">
            <BrandMark />
          </span>
          <span className="auth-brand-name">eduAnalyst</span>
        </div>

        <p className="eyebrow">Lecturer access</p>
        <h1 id="auth-title">{isActivate ? "Set your password" : "Lecturer sign in"}</h1>
        <p className="auth-subtitle">
          {isActivate
            ? "First time here? Set a password for the email your admin registered."
            : "Sign in to manage scores and view analytics for your courses."}
        </p>

        <div className="auth-mode-toggle" role="tablist" aria-label="Lecturer login mode">
          <button
            type="button"
            role="tab"
            aria-selected={!isActivate}
            className={`auth-mode-btn ${!isActivate ? "auth-mode-btn-active" : ""}`.trim()}
            onClick={() => switchMode("signin")}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isActivate}
            className={`auth-mode-btn ${isActivate ? "auth-mode-btn-active" : ""}`.trim()}
            onClick={() => switchMode("activate")}
          >
            First-time setup
          </button>
        </div>

        {formError ? (
          <div className="auth-error" role="alert">
            <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none">
              <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6" />
              <path d="M10 6v5M10 13.6h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <span>{formError}</span>
          </div>
        ) : null}

        {info ? <p className="status-message success-message form-message">{info}</p> : null}

        <form className="auth-form" onSubmit={isActivate ? handleActivate : handleSignIn} noValidate>
          <label className="field" htmlFor="lec-email">
            <span>Email</span>
            <input
              id="lec-email"
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              placeholder="name@school.edu"
              value={email}
              autoFocus
              onChange={(event) => setEmail(event.target.value)}
              disabled={submitting}
            />
          </label>

          <label className="field" htmlFor="lec-password">
            <span>{isActivate ? "New password" : "Password"}</span>
            <div className="password-field">
              <input
                id="lec-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete={isActivate ? "new-password" : "current-password"}
                placeholder={isActivate ? "At least 8 characters" : "Enter your password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((value) => !value)}
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                disabled={submitting}
              >
                <EyeIcon off={showPassword} />
              </button>
            </div>
          </label>

          {isActivate ? (
            <label className="field" htmlFor="lec-confirm">
              <span>Confirm password</span>
              <input
                id="lec-confirm"
                type={showPassword ? "text" : "password"}
                name="confirm"
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                disabled={submitting}
              />
            </label>
          ) : null}

          <button
            className="hero-button submit-button button-tone-plum auth-submit"
            type="submit"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className="auth-spinner auth-spinner-sm" aria-hidden="true" />
                {isActivate ? "Setting password…" : "Signing in…"}
              </>
            ) : isActivate ? (
              "Set password & sign in"
            ) : (
              "Sign in"
            )}
          </button>
        </form>

        <p className="auth-alt-link">
          Admin or student? <Link to="/login">Use the main login</Link>
        </p>
      </section>
    </main>
  );
}
