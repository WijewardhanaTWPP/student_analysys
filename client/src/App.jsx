import { Route, Routes } from "react-router-dom";
import TopNav from "./components/TopNav";
import ProtectedRoute from "./components/ProtectedRoute";
import HomePage from "./pages/HomePage";
import AddAcademicTermPage from "./pages/AddAcademicTermPage";
import AddCoursePage from "./pages/AddCoursePage";
import EditScorePage from "./pages/EditScorePage";
import AddScorePage from "./pages/AddScorePage";
import AddStudentPage from "./pages/AddStudentPage";
import BulkAddStudentPage from "./pages/BulkAddStudentPage";
import BulkAddScorePage from "./pages/BulkAddScorePage";
import BulkEnrollPage from "./pages/BulkEnrollPage";
import DashboardPage from "./pages/DashboardPage";
import EnrollStudentPage from "./pages/EnrollStudentPage";
import HighRiskStudentsPage from "./pages/HighRiskStudentsPage";
import LatestTermReportPage from "./pages/LatestTermReportPage";
import LoginPage from "./pages/LoginPage";
import LecturerLoginPage from "./pages/LecturerLoginPage";
import StudentProfilePage from "./pages/StudentProfilePage";
import StudentListPage from "./pages/StudentListPage";
import LecturerListPage from "./pages/LecturerListPage";
import AddLecturerPage from "./pages/AddLecturerPage";
import EditLecturerPage from "./pages/EditLecturerPage";
import LecturerDashboardPage from "./pages/LecturerDashboardPage";

// Pages only admins (staff) may use.
function Admin({ children }) {
  return <ProtectedRoute roles={["admin"]}>{children}</ProtectedRoute>;
}

// Pages teaching staff may use (admins and lecturers). Lecturer writes are still
// scoped to their own courses by the server.
function Staff({ children }) {
  return <ProtectedRoute roles={["admin", "lecturer"]}>{children}</ProtectedRoute>;
}

// Pages any signed-in user may use (server still scopes students to their own data).
function AnyUser({ children }) {
  return <ProtectedRoute>{children}</ProtectedRoute>;
}

export default function App() {
  return (
    <div className="app-layout">
      <TopNav />
      <Routes>
        {/* Public */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/lecturer-login" element={<LecturerLoginPage />} />

        {/* Admin-only management pages */}
        <Route path="/" element={<Admin><HomePage /></Admin>} />
        <Route path="/academic/new" element={<Admin><AddAcademicTermPage /></Admin>} />
        <Route path="/courses/new" element={<Admin><AddCoursePage /></Admin>} />
        <Route path="/dashboard" element={<Admin><DashboardPage /></Admin>} />
        <Route path="/dashboard/report" element={<Admin><LatestTermReportPage /></Admin>} />
        <Route path="/lecturers" element={<Admin><LecturerListPage /></Admin>} />
        <Route path="/lecturers/new" element={<Admin><AddLecturerPage /></Admin>} />
        <Route path="/lecturers/:lecturerId/edit" element={<Admin><EditLecturerPage /></Admin>} />
        <Route path="/students/high-risk" element={<Admin><HighRiskStudentsPage /></Admin>} />
        <Route path="/students/new" element={<Admin><AddStudentPage /></Admin>} />
        <Route path="/students/bulk-import" element={<Admin><BulkAddStudentPage /></Admin>} />
        <Route path="/enrollments/bulk" element={<Admin><BulkEnrollPage /></Admin>} />
        <Route path="/students/:studentId/enroll" element={<Admin><EnrollStudentPage /></Admin>} />

        {/* Teaching staff (admin + lecturer): roster view and score entry */}
        <Route path="/teaching" element={<Staff><LecturerDashboardPage /></Staff>} />
        <Route path="/students" element={<Staff><StudentListPage /></Staff>} />
        <Route path="/scores/bulk" element={<Staff><BulkAddScorePage /></Staff>} />
        <Route path="/students/:studentId/scores/new" element={<Staff><AddScorePage /></Staff>} />
        <Route
          path="/students/:studentId/scores/:performanceId/edit"
          element={<Staff><EditScorePage /></Staff>}
        />

        {/* Shared: students may view their own profile; staff may view any */}
        <Route path="/students/:studentId/profile" element={<AnyUser><StudentProfilePage /></AnyUser>} />
      </Routes>
    </div>
  );
}
