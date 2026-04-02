import { Link } from "react-router-dom";

export default function LoginPage() {
  return (
    <main className="page-shell">
      <section className="table-card login-card">
        <p className="eyebrow">Account Access</p>
        <h1>Login</h1>
        <p className="hero-copy login-copy">
          The authentication flow has not been connected yet, but the navbar entry point is now in
          place for future sign-in work.
        </p>

        <div className="form-grid">
          <label className="field">
            <span>Email</span>
            <input placeholder="name@example.com" type="email" />
          </label>

          <label className="field">
            <span>Password</span>
            <input placeholder="Enter your password" type="password" />
          </label>
        </div>

        <div className="form-actions login-actions">
          <button className="hero-button submit-button button-tone-plum" type="button">
            Login
          </button>
          <Link className="secondary-button button-tone-amber" to="/">
            Back to Homepage
          </Link>
        </div>
      </section>
    </main>
  );
}
