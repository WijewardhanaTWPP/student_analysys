import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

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

function LecturersIcon() {
  return (
    <svg aria-hidden="true" className="nav-icon" viewBox="0 0 20 20" fill="none">
      <path d="M10 3 3 6l7 3 7-3-7-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M5 8v3.5c0 1.2 2.2 2 5 2s5-.8 5-2V8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17 6v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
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

function ProfileIcon() {
  return (
    <svg aria-hidden="true" className="nav-icon" viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="7" r="3" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4 17a6 6 0 0 1 12 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg aria-hidden="true" className="nav-icon" viewBox="0 0 20 20" fill="none">
      <path d="M8 17H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 14l4-4-4-4M17 10H8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BrandMark() {
  return (
    <svg aria-hidden="true" className="top-nav-logo" viewBox="0 0 24 24" fill="none">
      <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M6 10v4.5c0 1.5 2.7 2.5 6 2.5s6-1 6-2.5V10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21 7.5V13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function getInitials(label) {
  const parts = String(label || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  const letters = parts.slice(0, 2).map((part) => part[0].toUpperCase());
  return letters.join("");
}

function navItemsForUser(user) {
  if (user?.role === "student" && user.student_id) {
    return [{ to: `/students/${user.student_id}/profile`, label: "My Profile", Icon: ProfileIcon, match: "/profile" }];
  }
  if (user?.role === "lecturer") {
    return [
      { to: "/teaching", label: "My Teaching", Icon: DashboardIcon, match: "/teaching" },
      { to: "/students", label: "Students", Icon: StudentsIcon, match: "/students" }
    ];
  }
  return [
    { to: "/", label: "Home", Icon: HomeIcon, match: "/" },
    { to: "/students", label: "Students", Icon: StudentsIcon, match: "/students" },
    { to: "/lecturers", label: "Lecturers", Icon: LecturersIcon, match: "/lecturers" },
    { to: "/dashboard", label: "Dashboard", Icon: DashboardIcon, match: "/dashboard" }
  ];
}

function isActiveLink(pathname, item) {
  if (item.match === "/") return pathname === "/";
  if (item.match === "/profile") return pathname.includes("/profile");
  if (item.match === "/students") {
    return pathname.startsWith("/students") && !pathname.includes("/profile");
  }
  return pathname.startsWith(item.match);
}

export default function TopNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  // Signed-out (and the login page): show a clean brand-only bar.
  if (!isAuthenticated || !user) {
    return (
      <header className="top-nav-shell">
        <div className="top-nav">
          <Link className="top-nav-brand-link" to="/login" aria-label="eduAnalyst">
            <span className="top-nav-logo-mark" aria-hidden="true">
              <BrandMark />
            </span>
            <span className="top-nav-brand">eduAnalyst</span>
          </Link>
        </div>
      </header>
    );
  }

  const navItems = navItemsForUser(user);
  const homeHref =
    user.role === "student" && user.student_id
      ? `/students/${user.student_id}/profile`
      : user.role === "lecturer"
        ? "/teaching"
        : "/";

  return (
    <header className="top-nav-shell">
      <div className="top-nav">
        <Link className="top-nav-brand-link" to={homeHref} aria-label="eduAnalyst home">
          <span className="top-nav-logo-mark" aria-hidden="true">
            <BrandMark />
          </span>
          <span className="top-nav-brand">eduAnalyst</span>
        </Link>

        <nav aria-label="Primary" className="top-nav-links">
          {navItems.map((item) => {
            const active = isActiveLink(pathname, item);
            const { Icon } = item;
            return (
              <NavLink
                key={item.to}
                className={`top-nav-link ${active ? "top-nav-link-active" : ""}`.trim()}
                to={item.to}
                aria-current={active ? "page" : undefined}
              >
                <Icon />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="top-nav-actions">
          <div className="top-nav-user" title={user.email}>
            <span className="top-nav-avatar" aria-hidden="true">
              {getInitials(user.name || user.email)}
            </span>
            <span className="top-nav-user-meta">
              <span className="top-nav-user-name">{user.name || user.email}</span>
              <span className={`top-nav-role-chip role-${user.role}`}>{user.role}</span>
            </span>
          </div>
          <button type="button" className="top-nav-logout" onClick={handleLogout}>
            <LogoutIcon />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}
