import { Link, NavLink, useLocation } from "react-router-dom";

function HomeIcon() {
  return (
    <svg aria-hidden="true" className="nav-icon" viewBox="0 0 20 20" fill="none">
      <path d="M3 9.5L10 3l7 6.5V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7.5 18V13h5v5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function StudentsIcon() {
  return (
    <svg aria-hidden="true" className="nav-icon" viewBox="0 0 20 20" fill="none">
      <circle cx="8" cy="6.5" r="2.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2 17a6 6 0 0 1 12 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M15 5a2 2 0 1 1 0 4M18 17a4.5 4.5 0 0 0-3.5-4.37" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function DashboardIcon() {
  return (
    <svg aria-hidden="true" className="nav-icon" viewBox="0 0 20 20" fill="none">
      <rect x="3" y="11" width="3" height="6" rx="1" stroke="currentColor" strokeWidth="1.6" />
      <rect x="8.5" y="7" width="3" height="10" rx="1" stroke="currentColor" strokeWidth="1.6" />
      <rect x="14" y="3" width="3" height="14" rx="1" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

const navItems = [
  { to: "/", label: "Home", Icon: HomeIcon },
  { to: "/students", label: "Students", Icon: StudentsIcon },
  { to: "/dashboard", label: "Dashboard", Icon: DashboardIcon }
];

function isActiveLink(pathname, itemTo) {
  if (itemTo === "/") return pathname === "/";
  if (itemTo === "/students") return pathname.startsWith("/students");
  return pathname.startsWith(itemTo);
}

export default function TopNav() {
  const { pathname } = useLocation();

  return (
    <header className="top-nav-shell">
      <div className="top-nav">
        <div className="top-nav-brand-panel">
          <Link className="top-nav-brand-link" to="/">
            <div className="top-nav-brand-block">
              <span className="top-nav-kicker">Academic Insight Platform</span>
              <span className="top-nav-brand">eduAnalyst</span>
            </div>
          </Link>
        </div>

        <nav aria-label="Primary" className="top-nav-links">
          {navItems.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              className={`top-nav-link ${isActiveLink(pathname, to) ? "top-nav-link-active" : ""}`.trim()}
              to={to}
            >
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="top-nav-actions">
          <Link className="top-nav-login button-tone-plum" to="/login">
            Login
          </Link>
        </div>
      </div>
    </header>
  );
}
