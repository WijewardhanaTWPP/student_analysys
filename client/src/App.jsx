import { Route, Routes } from "react-router-dom";
import TopNav from "./components/TopNav";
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
import StudentProfilePage from "./pages/StudentProfilePage";
import StudentListPage from "./pages/StudentListPage";

export default function App() {
  return (
    <div className="app-layout">
      <TopNav />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/academic/new" element={<AddAcademicTermPage />} />
        <Route path="/courses/new" element={<AddCoursePage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard/report" element={<LatestTermReportPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/students" element={<StudentListPage />} />
        <Route path="/students/high-risk" element={<HighRiskStudentsPage />} />
        <Route path="/students/new" element={<AddStudentPage />} />
        <Route path="/students/bulk-import" element={<BulkAddStudentPage />} />
        <Route path="/enrollments/bulk" element={<BulkEnrollPage />} />
        <Route path="/scores/bulk" element={<BulkAddScorePage />} />
        <Route path="/students/:studentId/enroll" element={<EnrollStudentPage />} />
        <Route path="/students/:studentId/profile" element={<StudentProfilePage />} />
        <Route path="/students/:studentId/scores/new" element={<AddScorePage />} />
        <Route path="/students/:studentId/scores/:performanceId/edit" element={<EditScorePage />} />
      </Routes>
    </div>
  );
}
