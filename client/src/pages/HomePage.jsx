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

function LecturerIcon() {
  return (
    <svg aria-hidden="true" className="home-action-icon" viewBox="0 0 24 24">
      <path
        d="M12 3 3 7l9 4 9-4-9-4Zm-6 6v5c0 1.7 2.7 3 6 3s6-1.3 6-3V9m4-1v6"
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

function WaveIcon() {
  return (
    <svg aria-hidden="true" className="home-hero-wave" viewBox="0 0 32 32">
      <path
        d="M14 4c-1.4 0-2.4 1-2.4 2.3v6.7M11.6 9.5C10.2 9.5 9 10.6 9 12v5.5M9 14c-1.4 0-2.5 1.1-2.5 2.4v3.4c0 5 4 8.7 9 8.7s8-3.5 9-8L26 13c0-1.4-1-2.5-2.4-2.5-1.4 0-2.5 1.1-2.5 2.4M21.2 12.6V6.7c0-1.3-1-2.4-2.4-2.4-1.4 0-2.4 1-2.4 2.4l0 6.5"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "Hello";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Hello";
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
    title: "Lecturers",
    note: "Manage teaching staff and their courses.",
    meta: "Staff",
    to: "/lecturers",
    className: "home-action-card home-action-card--lecturers",
    Icon: LecturerIcon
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
  const highRiskCount = homeState.performanceRows.filter(
    (row) => String(row.predicted_risk_label ?? "").toLowerCase() === "high"
  ).length;

  const statsItems = [
    {
      label: "Students",
      value: formatCount(homeState.students.length),
      sub: `${formatCount(activeStudentCount)} active`,
      Icon: StudentsIcon,
      accent: "students"
    },
    {
      label: "High risk",
      value: formatCount(highRiskCount),
      sub: highRiskCount > 0 ? "Needs review" : "All on track",
      Icon: DashboardIcon,
      accent: "dashboard"
    },
    {
      label: "Courses",
      value: formatCount(homeState.courses.length),
      sub: `${formatCount(activeCourseCount)} active`,
      Icon: CourseIcon,
      accent: "courses"
    },
    {
      label: "Latest term",
      value: getLatestTermLabel(homeState.terms),
      sub: homeState.terms.length ? "Current period" : "Not set yet",
      Icon: AcademicIcon,
      accent: "terms"
    }
  ];

  const statusLabel =
    homeState.status === "loading" ? "Loading"
    : homeState.status === "ready" ? "Live"
    : "Setup";

  const greeting = getGreeting();

  return (
    <main className="home-page">
      <section className="home-hero-band">
        <div className="home-hero-backdrop" />
        <div className="home-hero-orb" aria-hidden="true" />
        <div className="home-shell home-hero-stack">
          <div className="home-hero-intro">
            

            <h1 className="home-hero-heading">
              <span className="home-hero-heading-text">{greeting}</span>
              <WaveIcon />
            </h1>
            <p className="home-hero-text">
              Here&apos;pick a workspace below to get started.
            </p>
          </div>

          <div className="home-snapshot" aria-labelledby="home-snapshot-heading">
            <div className="home-snapshot-bar">
              <h2 id="home-snapshot-heading">At a glance</h2>
              <span className="home-snapshot-meta">Updated each visit</span>
            </div>

            <div className="home-stats-strip">
              {statsItems.map(({ label, value, sub, Icon, accent }) => (
                <article className={`home-stat home-stat--${accent}`} key={label}>
                  <div className="home-stat-icon-wrap" aria-hidden="true">
                    <Icon />
                  </div>
                  <div className="home-stat-text">
                    <span className="home-stat-label">{label}</span>
                    <strong className="home-stat-value">{value}</strong>
                    <span className="home-stat-sub">{sub}</span>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="home-actions-block" aria-labelledby="home-actions-heading">
            <div className="home-actions-block-header">
              <p className="eyebrow home-actions-eyebrow">Quick access</p>
              <h2 id="home-actions-heading">Where would you like to go?</h2>
              <p className="home-actions-copy">Pick a workspace to begin — each card opens that area of the system.</p>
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
        </div>
      </section>
    </main>
  );
}
