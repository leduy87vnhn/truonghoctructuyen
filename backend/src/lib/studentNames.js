// Đăng ký tên học sinh chuẩn hóa theo phạm vi lớp để phát hiện/chặn tạo hồ sơ trùng tên.
// Mọi nơi tạo học sinh mới (join bằng mã, tạo hồ sơ dự thính, giáo viên thêm/import, học sinh tự vào lớp)
// đều phải gọi registerStudentName trước khi INSERT vào students.
import { conflict } from './http.js';
import { normalizeName } from './identity.js';

/**
 * Đăng ký tên học sinh chuẩn hóa theo phạm vi lớp để phát hiện/chặn tạo hồ sơ trùng tên.
 * - Nếu tên đã thuộc về chính hồ sơ này -> bỏ qua (idempotent).
 * - Nếu tên đã thuộc hồ sơ khác còn active trong lớp -> ném 409 STUDENT_NAME_DUPLICATE.
 * Trả về true nếu vừa đăng ký, false nếu là đăng ký lại của cùng hồ sơ.
 * Khi chạy trong transaction có khóa lớp (advisory lock / FOR UPDATE), thao tác này an toàn
 * vì mọi luồng tạo học sinh trong cùng lớp đều tuần tự theo khóa đó.
 */
export async function registerStudentName(db, { workspaceId, classId, studentId, fullName }) {
  const key = normalizeName(fullName);
  const existing = (await db.query(
    `SELECT student_id FROM student_name_registry
      WHERE workspace_id = $1 AND scope_id = $2 AND scope_kind = 'CLASS' AND name_key = $3
      FOR UPDATE`,
    [workspaceId, classId, key],
  )).rows[0];
  if (existing) {
    if (existing.student_id === studentId) return false;
    throw conflict('STUDENT_NAME_DUPLICATE',
      'Lớp đã có học sinh trùng tên này. Hãy chọn hồ sơ có sẵn thay vì tạo mới.');
  }
  await db.query(
    `INSERT INTO student_name_registry(workspace_id, scope_id, scope_kind, name_key, student_id)
     VALUES ($1,$2,'CLASS',$3,$4) ON CONFLICT DO NOTHING`,
    [workspaceId, classId, key, studentId],
  );
  return true;
}