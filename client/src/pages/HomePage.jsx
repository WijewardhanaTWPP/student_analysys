import { startTransition, useEffect, useState } from "react";
import { Link } from "react-router-dom";

function StudentsIcon() {
  return (
    <svg aria-hidden="true" className="home-action-icon" viewBox="0 0 24 24">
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
    <svg aria-hidden="true" className="home-action-icon" viewBox="0 0 24 24">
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
    <svg aria-hidden="true" className="home-action-icon" viewBox="0 0 24 24">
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
    <svg aria-hidden="true" className="home-action-icon" viewBox="0 0 24 24">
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

function ArrowIcon() {
  return (
    <svg aria-hidden="true" className="home-action-arrow" viewBox="0 0 16 16">
      <path
        d="M3 8h10M9 4l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

const quickActions = [
  {
    title: "Students",
    note: "Profiles, records, and enrollments.",
    meta: "Roster",
    to: "/students",
    className: "home-action-card home-action-card--students",
    Icon: StudentsIcon
  },
  {
    title: "Dashboard",
    note: "Risk, trends, and performance signals.",
    meta: "Analytics",
    to: "/dashboard",
    className: "home-action-card home-action-card--dashboard",
    Icon: DashboardIcon
  },
  {
    title: "Courses",
    note: "Add and maintain course records.",
    meta: "Catalog",
    to: "/courses/new",
    className: "home-action-card home-action-card--courses",
    Icon: CourseIcon
  },
  {
    title: "Terms",
    note: "Create academic periods.",
    meta: "Calendar",
    to: "/academic/new",
    className: "home-action-card home-action-card--terms",
    Icon: AcademicIcon
  }
];

function formatCount(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

function getLatestTermLabel(terms) {
  if (!terms.length) {
    return "No term recorded";
  }

  const sortedTerms = [...terms].sort((left, right) => {
    if (left.academic_year === right.academic_year) {
      return String(left.term_name ?? "").localeCompare(String(right.term_name ?? ""));
    }

    return String(right.academic_year ?? "").localeCompare(String(left.academic_year ?? ""));
  });

  const latestTerm = sortedTerms[0];
  return `${latestTerm.academic_year} ${latestTerm.term_name}`;
}

export default function HomePage() {
  const [homeState, setHomeState] = useState({
    status: "loading",
    students: [],
    courses: [],
    terms: [],
    performanceRows: []
  });

  useEffect(() => {
    let isMounted = true;

    async function loadHomeSnapshot() {
      const [studentsResult, coursesResult, termsResult, performanceResult] = await Promise.allSettled([
        fetch("/api/students"),
        fetch("/api/courses"),
        fetch("/api/terms"),
        fetch("/api/performance")
      ]);

      async function readCollection(result) {
        if (result.status !== "fulfilled" || !result.value.ok) {
          return [];
        }

        const data = await result.value.json();
        return Array.isArray(data) ? data : [];
      }

      const snapshot = {
        students: await readCollection(studentsResult),
        courses: await readCollection(coursesResult),
        terms: await readCollection(termsResult),
        performanceRows: await readCollection(performanceResult)
      };

      if (!isMounted) {
        return;
      }

      const hasLiveData =
        snapshot.students.length > 0 ||
        snapshot.courses.length > 0 ||
        snapshot.terms.length > 0 ||
        snapshot.performanceRows.length > 0;

      startTransition(() => {
        setHomeState({
          status: hasLiveData ? "ready" : "empty",
          ...snapshot
        });
      });
    }

    loadHomeSnapshot();

    return () => {
      isMounted = false;
    };
  }, []);

  const activeStudentCount = homeState.students.filter(
    (student) => String(student.status ?? "").toLowerCase() === "active"
  ).length;
  const activeCourseCount = homeState.courses.filter(
    (course) => String(course.status ?? "").toLowerCase() === "active"
  ).length;
  const heroStats = [
    {
      label: "Students",
      value: formatCount(homeState.students.length)
    },
    {
      label: "Courses",
      value: formatCount(homeState.courses.length)
    },
    {
      label: "Records",
      value: formatCount(homeState.performanceRows.length)
    }
  ];
  const pulseItems = [
    {
      label: "Active students",
      value: formatCount(activeStudentCount)
      
    },
    {
      label: "Active courses",
      value: formatCount(activeCourseCount),
      note: `${formatCount(homeState.courses.length)} total`
    },
    {
      label: "Latest term",
      value: getLatestTermLabel(homeState.terms),
      note: homeState.terms.length ? "Current reporting period" : "No term yet"
    }
  ];

  return (
    <main className="home-page">
      <section className="home-hero-band">
        <div className="home-hero-backdrop" />
        <div className="home-shell home-hero-grid">
          <div className="home-hero-copy">
            <div className="home-eyebrow-row">
              <span className="home-eyebrow-dot" aria-hidden="true" />
              <p className="eyebrow home-eyebrow">Student Analysis Platform</p>
            </div>

            <h1 className="home-hero-heading">Student performance workspace</h1>
            <p className="home-hero-text">
              Manage records, track performance trends, and surface at-risk students — all from one place.
            </p>

            <div className="home-hero-cta-row">
              <Link className="secondary-button home-hero-cta home-hero-cta-primary" to="/students">
                View students
              </Link>
              <Link className="secondary-button home-hero-cta home-hero-cta-secondary" to="/dashboard">
                Open analytics
              </Link>
            </div>

            <div className="home-hero-stat-row" aria-label="System overview">
              {heroStats.map((item) => (
                <div className="home-hero-stat" key={item.label}>
                  <span className="home-hero-stat-value">{item.value}</span>
                  <span className="home-hero-stat-label">{item.label}</span>
                </div>
              ))}
            </div>
          </div>

          <aside className="home-hero-panel" aria-label="System pulse">
            <div className="home-hero-panel-header">
              <span className="home-panel-kicker">System pulse</span>
              <span className="home-panel-status">
                {homeState.status === "loading" ? (
                  "Loading"
                ) : homeState.status === "ready" ? (
                  <>
                    <span className="home-status-dot" aria-hidden="true" />
                    Live
                  </>
                ) : (
                  "Setup"
                )}
              </span>
            </div>

            <div className="home-pulse-list">
              {pulseItems.map((item) => (
                <article className="home-pulse-card" key={item.label}>
                  <span className="home-pulse-label">{item.label}</span>
                  <strong className="home-pulse-value">{item.value}</strong>
                  <span className="home-pulse-note">{item.note}</span>
                </article>
              ))}
            </div>
          </aside>
        </div>
      </section>

      <section className="home-section">
        <div className="home-shell">
          <div className="home-section-header">
            <div>
              <p className="eyebrow">Quick access</p>
              <h2>Work areas</h2>
              <p className="home-section-copy">Jump directly to any part of the system.</p>
            </div>
          </div>

          <div className="home-action-grid">
            {quickActions.map(({ title, note, meta, to, className, Icon }) => (
              <Link className={className} key={to} to={to}>
                <div className="home-action-topline">
                  <span className="home-action-meta">{meta}</span>
                  <div className="home-action-icon-wrap">
                    <Icon />
                  </div>
                </div>
                <div className="home-action-copy">
                  <h3>{title}</h3>
                  <p>{note}</p>
                </div>
                <span className="home-action-link">
                  Open
                  <ArrowIcon />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
