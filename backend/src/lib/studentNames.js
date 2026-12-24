// Xử lý tên học sinh theo phạm vi lớp: phát hiện trùng tên (đã chuẩn hóa) và đăng ký tên.
// Mọi nơi tạo học sinh mới (join bằng mã, nộp bài theo mã, học sinh tự vào lớp)
// đều phải đi qua các hàm dưới đây thay vì INSERT thẳng vào `students`.
import { conflict } from './http.js';
import { normalizeName } from './identity.js';

/** Bảng tra `translate` cho Postgres: bỏ dấu tiếng Việt khi so sánh tên. */
export const VN_DIASITICS_SQL = `'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ','aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'`;

/**
 * Tìm học sinh đang active trong lớp có tên trùng với `fullName` đã nhập.
 * So khớp sau khi chuẩn hóa cùng quy tắc với `normalizeName` (bỏ dấu, gộp khoảng trắng, viết thường)
 * nên "nguyễn văn a", "Nguyễn  Văn  A" và "NGUYỄN VĂN A" đều được tính là cùng một tên.
 * Trả về hồ sơ tốt nhất theo thứ tự ưu tiên:
 *   tài khoản đã tự xác thực email > có email chưa xác thực > có phụ huynh > có bài nộp > hồ sơ trống.
 */
export async function findStudentByNameInClass(db, { classId, fullName }) {
  const key = normalizeName(fullName);
  if (!key) return null;
  const { rows } = await db.query(
    `SELECT s.id, s.full_name, s.student_code,
            (u.email_verified_at IS NOT NULL) AS self_verified,
            (u.id IS NOT NULL) AS has_email,
            (EXISTS(SELECT 1 FROM student_guardians sg WHERE sg.student_id = s.id AND sg.status IN ('PENDING','ACTIVE'))) AS has_guardian,
            (EXISTS(SELECT 1 FROM submissions sub JOIN assignment_recipients ar ON ar.id = sub.recipient_id WHERE sub.student_id = s.id)) AS has_submissions
       FROM students s
       JOIN class_enrollments e ON e.student_id = s.id AND e.class_id = $2 AND e.status = 'active'
       LEFT JOIN users u ON u.id = s.user_id
      WHERE trim(regexp_replace(
              translate(lower(s.full_name), ${VN_DIASITICS_SQL}),
              '\s+', ' ', 'g')) = $1
      ORDER BY
        (u.email_verified_at IS NOT NULL) DESC,
        (u.id IS NOT NULL) DESC,
        (EXISTS(SELECT 1 FROM student_guardians sg WHERE sg.student_id = s.id AND sg.status IN ('PENDING','ACTIVE'))) DESC,
        (EXISTS(SELECT 1 FROM submissions sub JOIN assignment_recipients ar ON ar.id = sub.recipient_id WHERE sub.student_id = s.id)) DESC,
        s.created_at
      LIMIT 1`,
    [key, classId],
  );
  return rows[0] || null;
}

/**
 * Đăng ký tên học sinh chuẩn hóa theo phạm vi lớp.
 * - Nếu tên đã thuộc về chính hồ sơ này -> bỏ qua (idempotent).
 * - Nếu tên đã thuộc hồ sơ khác còn active trong lớp -> ném 409 STUDENT_NAME_DUPLICATE
 *   (các caller nên gọi `findStudentByNameInClass` trước và gộp vào hồ sơ đó thay vì tạo mới).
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