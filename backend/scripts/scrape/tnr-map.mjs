// Ánh xạ slug môn học TNR ↔ mã môn trong DB + phân loại loại đề theo slug/tiêu đề.
// levels: 1 = lớp 1–5, 2 = lớp 6–9, 3 = lớp 10–12 (khớp subjects.levels trong DB).

export const SLUG_TO_SUBJECT = {
  'toan': { code: 'MATH', levels: [1, 2, 3] },
  'tieng-viet': { code: 'VIETNAMESE', levels: [1] },
  'ngu-van': { code: 'LITERATURE', levels: [2, 3] },
  'tieng-anh-phap-nga-trung-nhat': { code: 'ENGLISH', levels: [1, 2, 3] },
  'tieng-anh': { code: 'ENGLISH', levels: [1, 2, 3] },
  'dao-duc': { code: 'MORAL', levels: [1] },
  'tu-nhien-va-xa-hoi': { code: 'NATURE_SOCIETY', levels: [1] },
  'khoa-hoc': { code: 'SCIENCE', levels: [1] },
  'lich-su-va-dia-li': { code: 'HISTORY_GEOGRAPHY', levels: [1, 2] },
  'khoa-hoc-tu-nhien': { code: 'NATURAL_SCIENCE', levels: [2] },
  'vat-li': { code: 'PHYSICS', levels: [3] },
  'hoa-hoc': { code: 'CHEMISTRY', levels: [3] },
  'sinh-hoc': { code: 'BIOLOGY', levels: [3] },
  'lich-su': { code: 'HISTORY', levels: [3] },
  'dia-li': { code: 'GEOGRAPHY', levels: [3] },
  'giao-duc-cong-dan': { code: 'CIVIC_EDUCATION', levels: [2] },
  'giao-duc-kinh-te-va-phap-luat': { code: 'ECONOMICS_LAW', levels: [3] },
  'tin-hoc': { code: 'INFORMATICS', levels: [1, 2, 3] },
  'cong-nghe': { code: 'TECHNOLOGY', levels: [1, 2, 3] },
  'the-duc': { code: 'PHYSICAL_EDUCATION', levels: [1, 2, 3] },
  'gd-quoc-phong': { code: 'DEFENSE_SECURITY', levels: [3] },
  'am-nhac': { code: 'MUSIC', levels: [1, 2, 3] },
  'my-thuat': { code: 'FINE_ARTS', levels: [1, 2, 3] },
  'hoat-dong-trai-nghiem-huong-nghiep': { code: 'EXPERIENTIAL', levels: [1, 2, 3] },
  'gd-dia-phuong': { code: 'LOCAL_EDUCATION', levels: [1, 2, 3] },
  'tieng-dan-toc': { code: 'ETHNIC_LANGUAGE', levels: [1, 2, 3] },
};

/** Môn TNR có hiệu lực cho lớp này không? */
export function subjectValidForGrade(slug, grade) {
  const entry = SLUG_TO_SUBJECT[slug];
  if (!entry) return false;
  const level = grade <= 5 ? 1 : grade <= 9 ? 2 : 3;
  return entry.levels.includes(level);
}

/**
 * Phân loại assessment_type theo slug/tiêu đề. Chữ '-' trong slug được chuẩn hoá thành khoảng trắng.
 * Thứ tự: 15 phút → ôn tập/chuyên đề → giữa K1 → giữa K2 → cuối/học kỳ 1 → cuối/học kỳ 2.
 */
export function classifyType(rawText) {
  const s = String(rawText || '').toLowerCase().replace(/[-_]/g, ' ');
  if (/15\s*phut|kiem tra 15/.test(s)) return 'FIFTEEN_MINUTE';
  if (/on\s*tap|chuyen\s*de|bai\s*tap|luyen\s*tap|kiem tra kien thuc|kien thuc/.test(s)) return 'PRACTICE';
  if (/giua.*ky\s*1|giua\s*hk\s*1|giua\s*ki\s*1/.test(s)) return 'MIDTERM_1';
  if (/giua.*ky\s*(2|ii)|giua\s*hk\s*2|giua\s*ki\s*2/.test(s)) return 'MIDTERM_2';
  if (/(cuoi|hoc|thi)\s*ky\s*1|cuoi\s*hk\s*1|\bhk\s*1\b/.test(s) && !/giua/.test(s)) return 'FINAL_1';
  if (/(cuoi|hoc|thi)\s*ky\s*(2|ii)|cuoi\s*hk\s*2|\bhk\s*2\b/.test(s) && !/giua/.test(s)) return 'FINAL_2';
  return 'OTHER';
}

/** kind của bảng exams theo assessment_type. */
export function kindForType(assessmentType) {
  return assessmentType === 'PRACTICE' || assessmentType === 'OTHER' ? 'exercise' : 'test';
}

/** Nhãn tiếng Việt của assessment_type (khớp Exams.jsx ASSESSMENT_TYPES). */
export const TYPE_LABELS = {
  PRACTICE: 'Luyện tập',
  ORAL: 'Kiểm tra miệng',
  FIFTEEN_MINUTE: 'Kiểm tra 15 phút',
  FORTY_FIVE_MINUTE: 'Kiểm tra 45 phút',
  MIDTERM_1: 'Giữa học kỳ 1',
  FINAL_1: 'Học kỳ 1',
  MIDTERM_2: 'Giữa học kỳ 2',
  FINAL_2: 'Học kỳ 2',
  OTHER: 'Khác',
};