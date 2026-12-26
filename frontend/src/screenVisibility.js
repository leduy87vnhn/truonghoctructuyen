export const SCREEN_PATHS = [
  ['/knowledge-summary', 'knowledge_summary'],
  ['/cartoons', 'cartoon_lessons'], ['/admin/cartoons', 'admin_cartoons'],
  ['/self-study', 'self_study'],
  ['/self-grade', 'ai_self_grade'],
  ['/admin/users', 'admin_users'], ['/admin/system', 'admin_system'], ['/admin/exams', 'admin_exams'], ['/admin/exam-errors', 'admin_exam_errors'],
  ['/s/assignments', 'student_assignments'], ['/s/classes', 'student_classes'], ['/s/grades', 'student_grades'], ['/s', 'student_home'],
  ['/exams/ai', 'ai_exam'], ['/exams', 'exam_bank'], ['/questions', 'question_bank'],
  ['/assignments', 'assignments'], ['/grading', 'grading'], ['/classes', 'classes'], ['/students', 'students'],
  ['/schools', 'schools'], ['/identity', 'identity'], ['/teaching', 'teaching'], ['/calendar', 'calendar'],
  ['/reports', 'reports'], ['/notifications', 'notifications'], ['/chat', 'chat'], ['/ai', 'ai_assistant'],
  ['/org', 'organization'], ['/workspaces', 'workspaces'], ['/subscription', 'subscription'], ['/settings', 'settings'],
];

export function screenKeyForPath(pathname) {
  if (pathname === '/') return 'dashboard';
  const hit = SCREEN_PATHS.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return hit?.[1] || null;
}
