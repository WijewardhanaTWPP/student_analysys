import { Link } from "react-router-dom";

function StudentsIcon() {
  return (
    <svg aria-hidden="true" className="hero-button-icon" viewBox="0 0 24 24">
      <path
        d="M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 8a6 6 0 0 1 12 0M18 9a2.5 2.5 0 1 0 0-5m1 15a4.5 4.5 0 0 0-3.3-4.33"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function DashboardIcon() {
  return (
    <svg aria-hidden="true" className="hero-button-icon" viewBox="0 0 24 24">
      <path
        d="M4 19h16M7 16V9m5 7V5m5 11v-6"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function CourseIcon() {
  return (
    <svg aria-hidden="true" className="hero-button-icon" viewBox="0 0 24 24">
      <path
        d="M5 6.5A2.5 2.5 0 0 1 7.5 4H19v14H7.5A2.5 2.5 0 0 0 5 20.5V6.5Zm0 0V20m4-11h6"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function AcademicIcon() {
  return (
    <svg aria-hidden="true" className="hero-button-icon" viewBox="0 0 24 24">
      <path
        d="M4 8h16M8 4v4m8-4v4M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm3 7h2m2 0h2m-6 3h6"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

export default function HomePage() {
  return (
    <main className="hero-shell">
      <section className="hero-card">
        <p className="eyebrow">Home page</p>
        <h2>Student Performance analyst</h2>
        <p className="hero-copy">
          Jump into student and course management from one place and keep your academic
          records up to date.
        </p>
        <div className="hero-actions">
          <Link className="hero-button hero-action-card" to="/students">
            <StudentsIcon />
            <span className="hero-button-copy">
              <span className="hero-button-title">Students</span>
              <span className="hero-button-note">Manage student records and profiles</span>
            </span>
          </Link>
          <Link className="hero-button hero-button-dashboard hero-action-card" to="/dashboard">
            <DashboardIcon />
            <span className="hero-button-copy">
              <span className="hero-button-title">Dashboard</span>
              <span className="hero-button-note">Visualize performance analytics</span>
            </span>
          </Link>
          <Link className="hero-button hero-button-secondary hero-action-card" to="/courses/new">
            <CourseIcon />
            <span className="hero-button-copy">
              <span className="hero-button-title">Course</span>
              <span className="hero-button-note">Create and organize courses</span>
            </span>
          </Link>
          <Link className="hero-button hero-button-tertiary hero-action-card" to="/academic/new">
            <AcademicIcon />
            <span className="hero-button-copy">
              <span className="hero-button-title">Academic</span>
              <span className="hero-button-note">Set terms and academic periods</span>
            </span>
          </Link>
        </div>
      </section>
    </main>
  );
}
