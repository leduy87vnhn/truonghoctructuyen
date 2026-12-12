import { badRequest } from './http.js';

/** Cấp học của một khối lớp: 1 (lớp 1–5), 2 (lớp 6–9), 3 (lớp 10–12); null nếu không xác định. */
export function schoolLevelOf(gradeLevel) {
  const m = String(gradeLevel ?? '').match(/\d+/);
  const g = m ? Number(m[0]) : NaN;
  if (!Number.isInteger(g) || g < 1 || g > 12) return null;
  return g <= 5 ? 1 : g <= 9 ? 2 : 3;
}

/** Khối lớp chuẩn hoá về '1'..'12' ("Lớp 8" → "8"); giữ nguyên nếu không nhận ra. */
export function normalizeGrade(gradeLevel) {
  if (gradeLevel == null || String(gradeLevel).trim() === '') return null;
  const m = String(gradeLevel).match(/\d+/);
  const g = m ? Number(m[0]) : NaN;
  if (!Number.isInteger(g) || g < 1 || g > 12) throw badRequest('GRADE_INVALID', 'Khối lớp phải từ 1 đến 12');
  return String(g);
}

export async function listSubjects(db) {
  const { rows } = await db.query(
    `SELECT id, code, name, levels FROM subjects WHERE status = 'ACTIVE' ORDER BY sort_order, name`,
  );
  return rows;
}

/**
 * Kiểm tra môn học thuộc danh mục (theo id, mã hoặc tên) và phù hợp với khối lớp.
 * Trả về { id, name } hoặc null khi không chọn môn (và môn không bắt buộc).
 */
export async function resolveSubject(db, { subjectId, subject, gradeLevel, required = false }) {
  const key = subjectId || (subject != null ? String(subject).trim() : '');
  if (!key) {
    if (required) throw badRequest('SUBJECT_REQUIRED', 'Vui lòng chọn môn học');
    return null;
  }
  const { rows } = await db.query(
    `SELECT id, name, levels FROM subjects
      WHERE status = 'ACTIVE'
        AND (id::text = $1 OR lower(code) = lower($1) OR lower(name) = lower($1) OR lower($1) = ANY (aliases))
      ORDER BY (id::text = $1) DESC, (lower(name) = lower($1)) DESC, sort_order LIMIT 1`,
    [key],
  );
  const s = rows[0];
  if (!s) throw badRequest('SUBJECT_INVALID', 'Môn học không có trong danh mục');
  const level = schoolLevelOf(gradeLevel);
  if (level && !s.levels.includes(level)) {
    throw badRequest('SUBJECT_GRADE_MISMATCH', `Môn "${s.name}" không có trong chương trình khối ${normalizeGrade(gradeLevel)}`);
  }
  return { id: s.id, name: s.name };
}
