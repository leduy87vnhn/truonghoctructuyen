export const UI_SCREENS = Object.freeze([
  { key: 'cartoon_lessons', label: 'Bài Giảng Qua Phim', group: 'Giáo viên', paths: ['/cartoons'] },
  { key: 'admin_cartoons', label: 'Quản lý Bài Giảng Qua Phim', group: 'Chỉ quản trị hệ thống', paths: ['/admin/cartoons'], systemOnly: true },
  { key: 'knowledge_summary', label: 'Tổng Hợp Kiến Thức', group: 'Bài tập và kiểm tra', paths: ['/knowledge-summary'] },
  { key: 'self_study', label: 'Tự Ôn Tập', group: 'Bài tập và kiểm tra', paths: ['/self-study'] },
  { key: 'dashboard', label: 'Trang chủ giáo viên', group: 'Giáo viên', paths: ['/'] },
  { key: 'classes', label: 'Lớp học', group: 'Giáo viên', paths: ['/classes'] },
  { key: 'students', label: 'Học sinh', group: 'Giáo viên', paths: ['/students'] },
  { key: 'schools', label: 'Trường học', group: 'Giáo viên', paths: ['/schools'] },
  { key: 'identity', label: 'Danh tính', group: 'Giáo viên', paths: ['/identity'] },
  { key: 'teaching', label: 'Học liệu / Giảng dạy', group: 'Giáo viên', paths: ['/teaching'] },
  { key: 'calendar', label: 'Lịch và giáo án', group: 'Giáo viên', paths: ['/calendar'] },
  { key: 'question_bank', label: 'Ngân hàng câu hỏi', group: 'Bài tập và kiểm tra', paths: ['/questions'] },
  { key: 'exam_bank', label: 'Kho đề', group: 'Bài tập và kiểm tra', paths: ['/exams'] },
  { key: 'ai_exam', label: 'Ra đề (AI, thủ công, tải đề)', group: 'Bài tập và kiểm tra', paths: ['/exams/ai'] },
  { key: 'assignments', label: 'Giao bài', group: 'Bài tập và kiểm tra', paths: ['/assignments'] },
  { key: 'grading', label: 'Chấm bài', group: 'Bài tập và kiểm tra', paths: ['/grading'] },
  { key: 'reports', label: 'Báo cáo', group: 'Giáo viên', paths: ['/reports'] },
  { key: 'organization', label: 'Tổ chức', group: 'Giáo viên', paths: ['/org'] },
  { key: 'student_home', label: 'Trang chủ học sinh / phụ huynh', group: 'Học sinh và phụ huynh', paths: ['/s'] },
  { key: 'student_assignments', label: 'Bài tập học sinh', group: 'Học sinh và phụ huynh', paths: ['/s/assignments'] },
  { key: 'student_classes', label: 'Lớp của học sinh', group: 'Học sinh và phụ huynh', paths: ['/s/classes'] },
  { key: 'student_grades', label: 'Kết quả học tập', group: 'Học sinh và phụ huynh', paths: ['/s/grades'] },
  { key: 'notifications', label: 'Thông báo', group: 'Dùng chung', paths: ['/notifications'] },
  { key: 'chat', label: 'Cộng đồng', group: 'Dùng chung', paths: ['/chat'] },
  { key: 'ai_assistant', label: 'Hướng dẫn & Tra cứu', group: 'Dùng chung', paths: ['/ai'] },
  { key: 'ai_self_grade', label: 'AI chấm bài', group: 'Dùng chung', paths: ['/self-grade'] },
  { key: 'workspaces', label: 'Không gian làm việc', group: 'Dùng chung', paths: ['/workspaces'] },
  { key: 'subscription', label: 'Gói tài khoản', group: 'Dùng chung', paths: ['/subscription'] },
  { key: 'settings', label: 'Cài đặt tài khoản', group: 'Dùng chung', paths: ['/settings'] },
  { key: 'admin_users', label: 'Quản lý người dùng', group: 'Chỉ quản trị hệ thống', paths: ['/admin/users'], systemOnly: true },
  { key: 'admin_system', label: 'Cấu hình hệ thống', group: 'Chỉ quản trị hệ thống', paths: ['/admin/system'], systemOnly: true },
  { key: 'admin_exams', label: 'Kho đề hệ thống', group: 'Chỉ quản trị hệ thống', paths: ['/admin/exams'], systemOnly: true },
  { key: 'admin_exam_errors', label: 'Lỗi tạo đề', group: 'Chỉ quản trị hệ thống', paths: ['/admin/exam-errors'], systemOnly: true },
]);

export const CONFIGURABLE_SCREEN_KEYS = new Set(UI_SCREENS.filter((screen) => !screen.systemOnly).map((screen) => screen.key));

export async function screenVisibility(db) {
  const { rows } = await db.query('SELECT screen_key, visible_to_users FROM ui_screen_settings');
  const stored = new Map(rows.map((row) => [row.screen_key, row.visible_to_users]));
  return Object.fromEntries(UI_SCREENS.filter((screen) => !screen.systemOnly).map((screen) => [screen.key, stored.get(screen.key) ?? true]));
}
