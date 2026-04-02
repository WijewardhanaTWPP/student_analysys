import { Link, NavLink, useLocation } from "react-router-dom";

const navItems = [
  {
    to: "/",
    label: "Home"
  },
  {
    to: "/students",
    label: "Students"
  },
  {
    to: "/dashboard",
    label: "Dashboard"
  }
];

function isActiveLink(pathname, itemTo) {
  if (itemTo === "/") {
    return pathname === "/";
  }

  if (itemTo === "/students") {
    return pathname.startsWith("/students");
  }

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
              <p className="top-nav-subtitle">
                
              </p>
            </div>
          </Link>
        </div>

        <nav aria-label="Primary" className="top-nav-links">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              className={`top-nav-link ${isActiveLink(pathname, item.to) ? "top-nav-link-active" : ""}`.trim()}
              to={item.to}
            >
              {item.label}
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
