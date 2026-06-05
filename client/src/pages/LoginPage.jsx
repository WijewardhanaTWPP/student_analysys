import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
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

export default function LoginPage() {
  const { login, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [touched, setTouched] = useState({ email: false, password: false });

  function landingFor(account) {
    if (account.role === "student" && account.student_id) {
      return `/students/${account.student_id}/profile`;
    }
    if (account.role === "lecturer") {
      return "/teaching";
    }
    return location.state?.from?.pathname || "/";
  }

  // Already signed in? Skip the form and go to the right landing page.
  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(landingFor(user), { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, user]);

  const emailError =
    touched.email && !EMAIL_RE.test(email.trim()) ? "Enter a valid email address." : "";
  const passwordError = touched.password && password.length === 0 ? "Enter your password." : "";

  async function handleSubmit(event) {
    event.preventDefault();
    setTouched({ email: true, password: true });
    setFormError("");

    if (!EMAIL_RE.test(email.trim()) || password.length === 0) {
      return;
    }

    setSubmitting(true);
    try {
      const account = await login(email.trim(), password);
      navigate(landingFor(account), { replace: true });
    } catch (error) {
      setFormError(error.message || "Unable to sign in. Please try again.");
      setSubmitting(false);
    }
  }

  function fillDemo(role) {
    if (role === "admin") {
      setEmail("admin@eduanalyst.edu");
      setPassword("Admin@123");
    } else {
      setEmail("student@eduanalyst.edu");
      setPassword("Student@123");
    }
    setTouched({ email: false, password: false });
    setFormError("");
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand">
          <span className="auth-logo-mark" aria-hidden="true">
            <BrandMark />
          </span>
          <span className="auth-brand-name">eduAnalyst</span>
        </div>

        <p className="eyebrow">Welcome back</p>
        <h1 id="auth-title">Sign in to your account</h1>
        <p className="auth-subtitle">
          Admins and students sign in here. Your role decides what you can see.
        </p>

        {formError ? (
          <div className="auth-error" role="alert">
            <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none">
              <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6" />
              <path d="M10 6v5M10 13.6h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <span>{formError}</span>
          </div>
        ) : null}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <label className="field" htmlFor="login-email">
            <span>Email</span>
            <input
              id="login-email"
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              placeholder="name@example.com"
              value={email}
              autoFocus
              aria-invalid={emailError ? "true" : undefined}
              aria-describedby={emailError ? "login-email-error" : undefined}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
              disabled={submitting}
            />
            {emailError ? (
              <span className="field-error" id="login-email-error">
                {emailError}
              </span>
            ) : null}
          </label>

          <label className="field" htmlFor="login-password">
            <span>Password</span>
            <div className="password-field">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                aria-invalid={passwordError ? "true" : undefined}
                aria-describedby={passwordError ? "login-password-error" : undefined}
                onChange={(event) => setPassword(event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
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
            {passwordError ? (
              <span className="field-error" id="login-password-error">
                {passwordError}
              </span>
            ) : null}
          </label>

          <button
            className="hero-button submit-button button-tone-plum auth-submit"
            type="submit"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className="auth-spinner auth-spinner-sm" aria-hidden="true" />
                Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </form>

        <div className="auth-demo">
          <p className="auth-demo-label">Demo accounts</p>
          <div className="auth-demo-buttons">
            <button type="button" onClick={() => fillDemo("admin")} disabled={submitting}>
              Admin
            </button>
            <button type="button" onClick={() => fillDemo("student")} disabled={submitting}>
              Student
            </button>
          </div>
        </div>

        <p className="auth-alt-link">
          Are you a lecturer? <Link to="/lecturer-login">Sign in or set your password</Link>
        </p>
      </section>
    </main>
  );
}
