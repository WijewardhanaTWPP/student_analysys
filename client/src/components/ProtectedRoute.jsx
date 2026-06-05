import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Guards a route: requires a signed-in user, and optionally a specific role.
// - Not signed in        -> redirect to /login (remembering where they came from)
// - Signed in, wrong role -> students go to their own profile, others go home
export default function ProtectedRoute({ children, roles }) {
  const { isAuthenticated, isLoading, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <main className="page-shell auth-status-page">
        <span className="auth-spinner" aria-hidden="true" />
        <p>Checking your session…</p>
      </main>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (roles && !roles.includes(user.role)) {
    if (user.role === "student" && user.student_id) {
      return <Navigate to={`/students/${user.student_id}/profile`} replace />;
    }
    if (user.role === "lecturer") {
      return <Navigate to="/teaching" replace />;
    }
    return <Navigate to="/" replace />;
  }

  return children;
}
