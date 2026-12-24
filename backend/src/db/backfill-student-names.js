// Backfill student_name_registry từ danh sách hiện có (chạy sau migration 069).
// Dùng: node src/db/backfill-student-names.js
// Đăng ký tên chuẩn hóa (normalizeName) của mọi học sinh đang active trong các lớp chưa lưu trữ.
// Nếu 2 hồ sơ cùng lớp trùng tên, hồ sơ "đạt hơn" (ưu tiên như merge-duplicate-students) giữ tên,
// hồ sơ kém hơn sẽ được ghi vào log để chạy script gộp.
import { query } from './pool.js';
import { normalizeName } from '../lib/identity.js';

const ACCOUNT_RANK_SQL = `
  CASE
    WHEN u.id IS NULL OR u.account_type <> 'student'::text THEN 0
    WHEN u.email_verified_at IS NOT NULL AND u.status = 'active'::text THEN 4
    ELSE 2
  END`;

const { rows } = await query(
  `SELECT s.id, s.workspace_id, s.full_name, s.user_id, s.created_at, e.class_id, c.name AS class_name,
          (SELECT count(*) FROM student_guardians sg WHERE sg.student_id = s.id AND sg.status IN ('PENDING','ACTIVE')) AS guardian_count,
          (SELECT count(*) FROM submissions sub WHERE sub.student_id = s.id) AS submission_count,
          (SELECT count(*) FROM grades g WHERE g.student_id = s.id) AS grade_count,
          COALESCE(${ACCOUNT_RANK_SQL}, 0) AS account_rank
     FROM class_enrollments e
     JOIN classes c ON c.id = e.class_id
     JOIN students s ON s.id = e.student_id
     LEFT JOIN users u ON u.id = s.user_id
    WHERE e.status = 'active' AND NOT c.archived
    ORDER BY c.name, s.full_name, s.created_at`,
);

const groups = new Map();
for (const r of rows) {
  const key = `${r.class_id}|${normalizeName(r.full_name)}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}

const score = (m) => (
  (m.account_rank === 4 ? 1000000 : m.account_rank === 2 ? 500000 : 0)
  + (m.guardian_count > 0 ? 100000 : 0)
  + (m.submission_count + m.grade_count > 0 ? 10000 : 0)
  + (m.student_code ? 100 : 0)
);

let dupGroups = 0;
for (const members of groups.values()) {
  if (members.length > 1) {
    dupGroups += 1;
    console.log(`TRUNG TEN: lop "${members[0].class_name}" — "${members[0].full_name}" (${members.length} ho so) -> can chay merge-duplicate-students.js`);
  }
  const keep = [...members].sort((a, b) => score(b) - score(a) || a.created_at - b.created_at)[0];
  await query(
    `INSERT INTO student_name_registry(workspace_id, scope_id, scope_kind, name_key, student_id)
     VALUES ($1,$2,'CLASS',$3,$4) ON CONFLICT DO NOTHING`,
    [keep.workspace_id, keep.class_id, normalizeName(keep.full_name), keep.id],
  );
}
console.log(`Da dang ky ten cho ${groups.size} nhom (${dupGroups} nhom trung ten can xu lý bang script gop).`);
process.exit(0);