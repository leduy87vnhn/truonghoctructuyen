import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { Spinner } from './ui.jsx';
import AppLayout from './layout/AppLayout.jsx';
import { ConfirmPasswordChange, ForceChangePassword, ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from './pages/Auth.jsx';
import Invite from './pages/Invite.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Classes from './pages/Classes.jsx';
import ClassDetail from './pages/class/ClassDetail.jsx';
import Students from './pages/Students.jsx';
import Materials from './pages/Materials.jsx';
import Questions from './pages/Questions.jsx';
import Exams from './pages/Exams.jsx';
import ExamBuilder from './pages/ExamBuilder.jsx';
import AIExamGenerator from './pages/UnifiedExamCreator.jsx';
import Assignments from './pages/Assignments.jsx';
import AssignmentDetail from './pages/AssignmentDetail.jsx';
import Grading from './pages/Grading.jsx';
import GradeSubmission from './pages/GradeSubmission.jsx';
import GradeSubmissionV2 from './pages/GradeSubmissionV2.jsx';
import Reports from './pages/Reports.jsx';
import Notifications from './pages/Notifications.jsx';
import UserGuideAssistant from './pages/UserGuideAssistant.jsx';
import { SelfGradePage } from './pages/SelfGrade.jsx';
import Chat from './pages/Chat.jsx';
import Org from './pages/Org.jsx';
import Workspaces from './pages/Workspaces.jsx';
import More from './pages/More.jsx';
import Settings from './pages/Settings.jsx';
import AdminUsers from './pages/admin/AdminUsers.jsx';
import AdminSystem from './pages/admin/AdminSystem.jsx';
import StudentHome from './pages/student/StudentHome.jsx';
import StudentAssignment from './pages/student/StudentAssignment.jsx';
import StudentGrades from './pages/student/StudentGrades.jsx';
import StudentClasses from './pages/student/StudentClasses.jsx';
import Schools from './pages/Schools.jsx';
import CalendarPage from './pages/Calendar.jsx';
import ParentHome from './pages/parent/ParentHome.jsx';
import ParentGrades from './pages/parent/ParentGrades.jsx';
import ParentClasses from './pages/parent/ParentClasses.jsx';
import ParentAssignment from './pages/parent/ParentAssignment.jsx';
import Identity from './pages/Identity.jsx';
import Subscription from './pages/Subscription.jsx';
import SharedExamView from './pages/SharedExamView.jsx';
import AdminExams from './pages/admin/AdminExams.jsx';
import AdminExamErrors from './pages/admin/AdminExamErrors.jsx';
import JoinClass from './pages/JoinClass.jsx';
import SelfStudy from './pages/SelfStudy.jsx';
import PublicAssignment from './pages/PublicAssignment.jsx';
import KnowledgeSummary from './pages/KnowledgeSummary.jsx';
import CartoonLessons, { CartoonPlayer } from './pages/CartoonLessons.jsx';
import AdminCartoons from './pages/admin/AdminCartoons.jsx';
import { useVisitTracking } from './trackVisit.js';

function RequireLogin() {
  const loc = useLocation();
  return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
}

// Các trang mở từ link trong email: dùng được cả khi chưa / đã đăng nhập
const EMAIL_ROUTES = (
  <>
    <Route path="/verify-email" element={<VerifyEmail />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/confirm-password-change" element={<ConfirmPasswordChange />} />
  </>
);

const PUBLIC_ASSIGNMENT_ROUTE = <Route path="/do-bai/:token" element={<PublicAssignment />} />;

export default function App() {
  const { loading, user, isStudent, isParent, isAdmin, workspace } = useAuth();

  // Đếm lượt truy cập trang chủ (gửi 1 lần/lần tải trang, ID ẩn danh).
  useVisitTracking();

  if (loading) {
    return (
      <div className="auth-page">
        <Spinner />
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/join-class/:code" element={<JoinClass />} />
        {EMAIL_ROUTES}
        {PUBLIC_ASSIGNMENT_ROUTE}
        <Route path="*" element={<RequireLogin />} />
      </Routes>
    );
  }

  if (user.must_change_password) {
    return (
      <Routes>
        {EMAIL_ROUTES}
        {PUBLIC_ASSIGNMENT_ROUTE}
        <Route path="/join-class/:code" element={<JoinClass />} />
        <Route path="*" element={<ForceChangePassword />} />
      </Routes>
    );
  }

  if (isStudent || isParent) {
    return (
      <Routes>
        {EMAIL_ROUTES}
        {PUBLIC_ASSIGNMENT_ROUTE}
        <Route path="/join-class/:code" element={<JoinClass />} />
        <Route element={<AppLayout student />}>
          <Route path="/self-study" element={<SelfStudy />} />
          <Route path="/knowledge-summary" element={<KnowledgeSummary />} />
          <Route path="/cartoons" element={<CartoonLessons />} />
          <Route path="/cartoons/:id" element={<CartoonPlayer />} />
          <Route path="/s" element={isParent ? <ParentHome /> : <StudentHome />} />
          <Route path="/s/assignments/:id" element={isParent ? <ParentAssignment /> : <StudentAssignment />} />
          <Route path="/s/grades" element={isParent ? <ParentGrades /> : <StudentGrades />} />
          <Route path="/s/classes" element={isParent ? <ParentClasses /> : <StudentClasses />} />
          {isParent && workspace && (
            <>
              {/* Phụ huynh tự soạn câu hỏi / đề cho con ôn tập (không giao bài vào lớp được) */}
              <Route path="/questions" element={<Questions />} />
              <Route path="/exams" element={<Exams />} />
              <Route path="/exams/ai" element={<AIExamGenerator />} />
              <Route path="/exams/shared/:code" element={<SharedExamView />} />
              <Route path="/exams/:id" element={<ExamBuilder />} />
            </>
          )}
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/subscription" element={<Subscription />} />
          <Route path="/ai" element={<UserGuideAssistant />} />
          <Route path="/self-grade" element={<SelfGradePage />} />
          <Route path="/chat" element={<Chat />} />
        </Route>
        <Route path="*" element={<Navigate to="/s" replace />} />
      </Routes>
    );
  }

  const home = workspace ? '/' : isAdmin ? '/admin/users' : '/workspaces';
  return (
    <Routes>
      {EMAIL_ROUTES}
      {PUBLIC_ASSIGNMENT_ROUTE}
      <Route path="/join-class/:code" element={<JoinClass />} />
      <Route path="/login" element={<Navigate to={home} replace />} />
      <Route path="/register" element={<Navigate to={home} replace />} />
      <Route element={<AppLayout />}>
        <Route path="/self-study" element={<SelfStudy />} />
        <Route path="/self-grade" element={<SelfGradePage />} />
        <Route path="/knowledge-summary" element={<KnowledgeSummary />} />
        <Route path="/cartoons" element={<CartoonLessons />} />
        <Route path="/cartoons/:id" element={<CartoonPlayer />} />
        <Route path="/invite/:token" element={<Invite />} />
        <Route path="/workspaces" element={<Workspaces />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/subscription" element={<Subscription />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/more" element={<More />} />
        {isAdmin && (
          <>
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/system" element={<AdminSystem />} />
            <Route path="/admin/exams" element={<AdminExams />} />
            <Route path="/admin/exam-errors" element={<AdminExamErrors />} />
            <Route path="/admin/cartoons" element={<AdminCartoons />} />
          </>
        )}
        {workspace && (
          <>
            <Route path="/" element={<Dashboard />} />
            <Route path="/classes" element={<Classes />} />
            <Route path="/schools" element={<Schools />} />
            <Route path="/identity" element={<Identity />} />
            <Route path="/classes/:id" element={<ClassDetail />} />
            <Route path="/classes/:id/:tab" element={<ClassDetail />} />
            <Route path="/students" element={<Students />} />
            <Route path="/teaching" element={<Materials />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/questions" element={<Questions />} />
            <Route path="/exams" element={<Exams />} />
            <Route path="/exams/ai" element={<AIExamGenerator />} />
            <Route path="/exams/shared/:code" element={<SharedExamView />} />
            <Route path="/exams/:id" element={<ExamBuilder />} />
            <Route path="/assignments" element={<Assignments />} />
            <Route path="/assignments/:id" element={<AssignmentDetail />} />
            <Route path="/grading" element={<Grading />} />
            <Route path="/grading/submissions/:id" element={<GradeSubmissionV2 />} />
            <Route path="/grading/runs/:id" element={<GradeSubmission aiRun />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/ai" element={<UserGuideAssistant />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/org" element={<Org />} />
          </>
        )}
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}
