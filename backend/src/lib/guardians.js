// Nghiệp vụ phụ huynh: hồ sơ phụ huynh (person + guardian_profile), quan hệ với học sinh,
// và liên kết hồ sơ phụ huynh do giáo viên nhập với tài khoản phụ huynh tự đăng ký.
import { badRequest, conflict, HttpError, notFound } from './http.js';
import { normalizeEmail, normalizePhone } from './identity.js';
import { syncChatForStudents } from './learning.js';

/** Tìm hồ sơ phụ huynh trong workspace theo SĐT/email; tạo mới nếu chưa có. */
export async function upsertGuardianPerson(db, { workspaceId, fullName, phone, email, source = 'manual' }) {
  const p = normalizePhone(phone);
  const e = email ? normalizeEmail(email) : null;
  if (p || e) {
    const { rows } = await db.query(
      `SELECT pc.person_id FROM person_contacts pc
         JOIN persons pe ON pe.id = pc.person_id AND pe.status = 'active'
         JOIN guardian_profiles gp ON gp.person_id = pc.person_id
        WHERE pc.revoked_at IS NULL
          AND ((pc.kind = 'phone' AND pc.normalized_value = $1) OR (pc.kind = 'email' AND pc.normalized_value = $2))
          AND (pe.origin_workspace_id = $3
               OR EXISTS (SELECT 1 FROM student_guardians sg WHERE sg.guardian_id = pe.id AND sg.workspace_id = $3))
        LIMIT 1`,
      [p, e, workspaceId],
    );
    if (rows[0]) return { personId: rows[0].person_id, created: false };
  }
  const person = (await db.query(`INSERT INTO persons(full_name, origin_workspace_id) VALUES ($1,$2) RETURNING id`, [fullName, workspaceId])).rows[0];
  if (p) await db.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) VALUES ($1,'phone',$2,$3,$4)`, [person.id, p, String(phone).trim(), source]);
  if (e) await db.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) VALUES ($1,'email',$2,$2,$3)`, [person.id, e, source]);
  await db.query(`INSERT INTO guardian_profiles(person_id) VALUES ($1) ON CONFLICT DO NOTHING`, [person.id]);
  return { personId: person.id, created: true };
}

/** Tạo hoặc cập nhật quan hệ phụ huynh – học sinh. */
export async function linkGuardianToStudent(db, { workspaceId, studentId, guardianPersonId, relationship = 'Phụ huynh', status = 'ACTIVE', source = 'MANUAL', requestedBy = null, approvedBy = null }) {
  await db.query(`INSERT INTO guardian_profiles(person_id) VALUES ($1) ON CONFLICT DO NOTHING`, [guardianPersonId]);
  const existing = (await db.query(
    `SELECT * FROM student_guardians WHERE student_id = $1 AND guardian_id = $2 AND workspace_id = $3 AND status IN ('PENDING','ACTIVE') FOR UPDATE`,
    [studentId, guardianPersonId, workspaceId],
  )).rows[0];
  if (existing) {
    if (existing.status === 'PENDING' && status === 'ACTIVE') {
      return (await db.query(
        `UPDATE student_guardians SET status = 'ACTIVE', approved_by = $2, approved_at = now(), relationship = $3, row_version = row_version + 1, updated_at = now() WHERE id = $1 RETURNING *`,
        [existing.id, approvedBy, relationship || existing.relationship],
      )).rows[0];
    }
    return existing;
  }
  return (await db.query(
    `INSERT INTO student_guardians(student_id, guardian_id, workspace_id, relationship, status, approved_by, approved_at, requested_by, source)
     VALUES ($1,$2,$3,$4,$5::text,$6,CASE WHEN $5::text = 'ACTIVE' THEN now() END,$7,$8) RETURNING *`,
    [studentId, guardianPersonId, workspaceId, relationship || 'Phụ huynh', status, status === 'ACTIVE' ? approvedBy : null, requestedBy, source],
  )).rows[0];
}

/**
 * Gắn tài khoản phụ huynh với hồ sơ phụ huynh giáo viên đã nhập.
 * Hồ sơ cũ của tài khoản (nếu có quan hệ với học sinh khác) được gộp vào hồ sơ đích.
 */
export async function linkUserToPerson(db, { userId, targetPersonId }) {
  const user = (await db.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [userId])).rows[0];
  if (!user) throw notFound('USER_NOT_FOUND');
  if (user.person_id === targetPersonId) return user;
  const occupied = (await db.query(`SELECT id FROM users WHERE person_id = $1`, [targetPersonId])).rows[0];
  if (occupied) throw conflict('PERSON_ALREADY_LINKED');
  const oldPersonId = user.person_id;
  await db.query(`INSERT INTO guardian_profiles(person_id) VALUES ($1) ON CONFLICT DO NOTHING`, [targetPersonId]);
  if (oldPersonId) {
    // Chuyển quan hệ phụ huynh của hồ sơ cũ sang hồ sơ đích (bỏ qua quan hệ trùng).
    const rels = (await db.query(`SELECT * FROM student_guardians WHERE guardian_id = $1 AND status IN ('PENDING','ACTIVE')`, [oldPersonId])).rows;
    for (const rel of rels) {
      const dup = await db.query(
        `SELECT 1 FROM student_guardians WHERE student_id = $1 AND guardian_id = $2 AND workspace_id = $3 AND status IN ('PENDING','ACTIVE')`,
        [rel.student_id, targetPersonId, rel.workspace_id],
      );
      if (dup.rows[0]) await db.query(`UPDATE student_guardians SET status = 'REVOKED', revoked_at = now(), updated_at = now() WHERE id = $1`, [rel.id]);
      else await db.query(`UPDATE student_guardians SET guardian_id = $2, row_version = row_version + 1, updated_at = now() WHERE id = $1`, [rel.id, targetPersonId]);
    }
    // Liên hệ đăng nhập của tài khoản đi theo tài khoản.
    await db.query(
      `UPDATE person_contacts SET revoked_at = now() WHERE person_id = $1 AND source = 'account' AND revoked_at IS NULL`,
      [targetPersonId],
    );
    await db.query(`UPDATE person_contacts SET person_id = $2 WHERE person_id = $1 AND source = 'account' AND revoked_at IS NULL`, [oldPersonId, targetPersonId]);
  }
  const updated = (await db.query(`UPDATE users SET person_id = $2, row_version = row_version + 1 WHERE id = $1 RETURNING *`, [userId, targetPersonId])).rows[0];
  if (oldPersonId) {
    const stillUsed = await db.query(`SELECT 1 FROM students WHERE person_id = $1 UNION ALL SELECT 1 FROM student_guardians WHERE guardian_id = $1 AND status IN ('PENDING','ACTIVE') LIMIT 1`, [oldPersonId]);
    if (!stillUsed.rows[0]) await db.query(`UPDATE persons SET status = 'merged', merged_into_id = $2, updated_at = now() WHERE id = $1`, [oldPersonId, targetPersonId]);
  }
  const students = (await db.query(`SELECT student_id FROM student_guardians WHERE guardian_id = $1 AND status = 'ACTIVE'`, [targetPersonId])).rows;
  await syncChatForStudents(db, students.map((s) => s.student_id));
  return updated;
}

/** Tìm tài khoản phụ huynh theo email hoặc SĐT đăng nhập. */
export async function findParentAccount(db, contact) {
  const value = String(contact || '').trim();
  const email = value.includes('@') ? normalizeEmail(value) : null;
  const phone = email ? null : normalizePhone(value);
  if (!email && !phone) return null;
  const { rows } = await db.query(
    `SELECT id, full_name, email, phone, person_id, account_type, status FROM users
      WHERE account_type = 'parent' AND status = 'active' AND (($1::text IS NOT NULL AND email = $1) OR ($2::text IS NOT NULL AND phone = $2))`,
    [email, phone],
  );
  return rows[0] || null;
}

/** Tài khoản đang hoạt động có email / SĐT đăng nhập khớp chính xác (mọi loại tài khoản). */
export async function findAccountByContact(db, contact) {
  const value = String(contact || '').trim();
  const email = value.includes('@') ? normalizeEmail(value) : null;
  const phone = email ? null : normalizePhone(value);
  if (!email && !phone) return null;
  const { rows } = await db.query(
    `SELECT id, full_name, email, phone, person_id, account_type, status FROM users
      WHERE status = 'active' AND (($1::text IS NOT NULL AND email = $1) OR ($2::text IS NOT NULL AND phone = $2))`,
    [email, phone],
  );
  return rows[0] || null;
}

const ACCOUNT_LABEL = { teacher: 'giáo viên', student: 'học sinh', parent: 'phụ huynh' };

/**
 * Tìm tài khoản để gán vào hồ sơ học sinh / phụ huynh của lớp. Chỉ khớp CHÍNH XÁC email hoặc SĐT,
 * và chỉ nhận đúng loại tài khoản: hồ sơ học sinh ← tài khoản học sinh; hồ sơ phụ huynh ← tài khoản phụ huynh.
 */
export async function accountForLink(db, contact, expectedType) {
  const account = await findAccountByContact(db, contact);
  if (!account) throw notFound('ACCOUNT_NOT_FOUND', 'Không có tài khoản nào dùng email / số điện thoại này');
  if (account.account_type !== expectedType) {
    throw badRequest('ACCOUNT_TYPE_MISMATCH', `Đây là tài khoản ${ACCOUNT_LABEL[account.account_type] || account.account_type}, chỉ tài khoản ${ACCOUNT_LABEL[expectedType]} mới gán được vào hồ sơ ${ACCOUNT_LABEL[expectedType]}`);
  }
  return account;
}

// Giới hạn tra cứu tài khoản theo email/SĐT (chống dò tài khoản): 30 lần / 10 phút / người.
const lookups = new Map();
export function checkLookupRate(userId, limit = 30, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const list = (lookups.get(userId) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    throw new HttpError(429, 'TOO_MANY_LOOKUPS', 'Bạn tra cứu tài khoản quá nhiều lần, vui lòng thử lại sau ít phút');
  }
  list.push(now); lookups.set(userId, list);
}
