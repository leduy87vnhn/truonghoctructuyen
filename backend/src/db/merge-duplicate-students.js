// Một lần: gộp học sinh trùng tên (bỏ dấu + khoảng trắng + chữ hoa/thường) trong cùng lớp.
// Chạy:  node src/db/merge-duplicate-students.js [--class "Toán 8B4"] [--all] [--execute]
// Mặc định chỉ chạy thử (dry-run) và chỉ tác động vào lớp được chỉ định (mặc định "Toán 8B4").
//
// Giữ lại hồ sơ theo thứ tự ưu tiên (giảm dần):
//   1. có tài khoản học sinh đã tự xác thực email
//   2. có tài khoản học sinh (email chưa tự xác thực / admin tạo hộ)
//   3. có phụ huynh đang liên kết (PENDING/ACTIVE)
//   4. đã có điểm (bài nộp / điểm bài tập v1)
//   5. hồ sơ trống — ưu tiên có mã HS, rồi hồ sơ tạo sớm hơn.
// Hồ sơ bị gộp: chuyển điểm, bài nộp, phụ huynh, liên hệ, tài khoản đang gắn về hồ sơ giữ;
// xóa enrollment/mã HS trùng trong lớp và đánh dấu person của hồ sơ bị gộp là đã gộp.
import { query, tx } from './pool.js';
import { normalizeName } from '../lib/identity.js';

const args = process.argv.slice(2);
const EXECUTE = args.includes('--execute');
const ALL = args.includes('--all');
const classIdx = args.indexOf('--class');
const CLASS_NAME = classIdx >= 0 ? args[classIdx + 1] : 'Toán 8B4';

// Mức ưu tiên của tài khoản gắn hồ sơ: 4 = HS tự xác thực email, 2 = có tài khoản nhưng chưa xác thực.
const ACCOUNT_RANK_SQL = `
  CASE
    WHEN u.id IS NULL OR u.account_type <> 'student'::text THEN 0
    WHEN u.email_verified_at IS NOT NULL AND u.status = 'active'::text THEN 4
    ELSE 2
  END`;

async function loadGroups() {
  // Chỉ dùng $1 khi có filter tên lớp (Postgres không cho dùng $n vượt quá số tham số truyền vào).
  const filter = ALL ? '' : 'AND c.name = $1';
  const params = ALL ? [] : [CLASS_NAME];
  const { rows } = await query(
    `SELECT s.id, s.person_id, s.workspace_id, s.student_code, s.full_name, s.user_id, s.created_at, e.class_id, c.name AS class_name,
            (SELECT count(*) FROM student_guardians sg WHERE sg.student_id = s.id AND sg.status IN ('PENDING','ACTIVE')) AS guardian_count,
            (SELECT count(*) FROM submissions sub WHERE sub.student_id = s.id) AS submission_count,
            (SELECT count(*) FROM grades g WHERE g.student_id = s.id) AS grade_count,
            COALESCE(${ACCOUNT_RANK_SQL}, 0) AS account_rank
       FROM class_enrollments e
       JOIN classes c ON c.id = e.class_id
       JOIN students s ON s.id = e.student_id
       LEFT JOIN users u ON u.id = s.user_id
      WHERE e.status = 'active' AND NOT c.archived ${filter}
      ORDER BY c.name, s.full_name, s.created_at`,
    params,
  );
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.class_id}|${normalizeName(r.full_name)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

function pickKeep(members) {
  const score = (m) => (
    (m.account_rank === 4 ? 1000000 : m.account_rank === 2 ? 500000 : 0)
    + (m.guardian_count > 0 ? 100000 : 0)
    + (m.submission_count + m.grade_count > 0 ? 10000 : 0)
    + (m.student_code ? 100 : 0)
  );
  return [...members].sort((a, b) => score(b) - score(a) || a.created_at - b.created_at)[0];
}

async function mergeOne(c, keep, drop) {
  const out = { drop: drop.full_name, dropId: drop.id, keepId: keep.id };

  // 1) Tài khoản đang gắn hồ sơ trùng -> gắn về hồ sơ giữ (chỉ khi hồ sơ giữ chưa có tài khoản nào).
  if (drop.user_id) {
    await c.query(
      `UPDATE students SET user_id = $2 WHERE id = $1
         AND EXISTS (SELECT 1 FROM students k WHERE k.id = $3 AND k.user_id IS NULL)`,
      [drop.id, drop.user_id, keep.id],
    );
  }

  // 2) Điểm bài tập v1 (grades): bỏ dòng trùng với hồ sơ giữ, còn lại chuyển sang.
  await c.query(
    `DELETE FROM grades g USING grades k
      WHERE g.student_id = $1 AND k.student_id = $2 AND g.grade_item_id = k.grade_item_id`,
    [drop.id, keep.id],
  );
  await c.query(`UPDATE grades SET student_id = $2 WHERE student_id = $1`, [drop.id, keep.id]);

  // 3) Bài nộp (v2): bỏ bài trùng bài tập (unique assignment_id+student_id), còn lại chuyển sang.
  await c.query(
    `DELETE FROM submissions s USING submissions k
      WHERE s.student_id = $1 AND k.student_id = $2 AND s.assignment_id = k.assignment_id`,
    [drop.id, keep.id],
  );
  await c.query(`UPDATE submissions SET student_id = $2 WHERE student_id = $1`, [drop.id, keep.id]);

  // 4) Điểm danh: bỏ dòng trùng ngày với hồ sơ giữ, còn lại chuyển sang.
  await c.query(
    `DELETE FROM attendance_records a USING attendance_records b
      WHERE a.student_id = $1 AND b.student_id = $2 AND a.class_id = b.class_id AND a.date = b.date`,
    [drop.id, keep.id],
  );
  await c.query(`UPDATE attendance_records SET student_id = $2 WHERE student_id = $1`, [drop.id, keep.id]);

  // 5) Phụ huynh: nếu cùng phụ huynh đã là PH của hồ sơ giữ (hoặc 1 phụ huynh của hồ sơ
  //    bị gộp đã có quan hệ với >=2 học sinh active trong lớp — dữ liệu cũ vượt limit)
  //    thì bỏ quan hệ của hồ sơ bị gộp, còn lại chuyển sang.
  await c.query(
    `DELETE FROM student_guardians a USING student_guardians b
      WHERE a.student_id = $1 AND b.student_id = $2
        AND a.guardian_id = b.guardian_id AND a.workspace_id = b.workspace_id`,
    [drop.id, keep.id],
  );
  await c.query(
    `DELETE FROM student_guardians a
      WHERE a.student_id = $1
        AND EXISTS (SELECT 1 FROM student_guardians b
                    WHERE b.guardian_id = a.guardian_id AND b.status IN ('PENDING','ACTIVE')
                      AND b.student_id <> $1
                      AND EXISTS (SELECT 1 FROM class_enrollments e2 WHERE e2.student_id = b.student_id AND e2.status = 'active'))`,
    [drop.id],
  );
  // Hồ sơ giữ có thể đã có sẵn >=2 phụ huynh (dữ liệu cũ vượt limit, sinh từ lúc hồ sơ trùng).
  // Giữ lại 1 PH có thông tin đầy đủ nhất (quan hệ có tài khoản > có liên hệ > mới nhất).
  await c.query(
    `DELETE FROM student_guardians sg
      WHERE sg.student_id = $1 AND sg.status IN ('PENDING','ACTIVE')
        AND sg.id NOT IN (
          SELECT id FROM (
            SELECT sg2.id, row_number() OVER (
                     ORDER BY (EXISTS (SELECT 1 FROM users u WHERE u.person_id = sg2.guardian_id)) DESC,
                              (SELECT count(*) FROM person_contacts pc WHERE pc.person_id = sg2.guardian_id AND pc.revoked_at IS NULL) DESC,
                              sg2.created_at DESC
                   ) rn
            FROM student_guardians sg2
            WHERE sg2.student_id = $1 AND sg2.status IN ('PENDING','ACTIVE')
          ) x WHERE x.rn = 1
        )`,
    [keep.id],
  );
  // Hồ sơ giữ có thể đã có sẵn >=1 phụ huynh; khi chuyển thêm sẽ đụng limit
  // (tối đa 1 PH/học sinh trong 1 lớp) — giữ quan hệ cũ, bỏ quan hệ trùng của hồ sơ bị gộp.
  await c.query(
    `DELETE FROM student_guardians a
      WHERE a.student_id = $1
        AND EXISTS (SELECT 1 FROM student_guardians b
                    WHERE b.student_id = $2 AND b.guardian_id = a.guardian_id AND b.status IN ('PENDING','ACTIVE'))`,
    [drop.id, keep.id],
  );
  await c.query(`UPDATE student_guardians SET student_id = $2 WHERE student_id = $1`, [drop.id, keep.id]);

  // 6) Liên hệ của person: bỏ trùng với person giữ, còn lại chuyển sang.
  if (drop.person_id !== keep.person_id) {
    await c.query(
      `DELETE FROM person_contacts a USING person_contacts b
        WHERE a.person_id = $1 AND b.person_id = $2 AND a.kind = b.kind AND a.normalized_value = b.normalized_value`,
      [drop.person_id, keep.person_id],
    );
    await c.query(
      `UPDATE person_contacts SET person_id = $2 WHERE person_id = $1
         AND NOT EXISTS (SELECT 1 FROM person_contacts x
                          WHERE x.person_id = $2 AND x.kind = person_contacts.kind
                            AND x.normalized_value = person_contacts.normalized_value AND x.revoked_at IS NULL)`,
      [drop.person_id, keep.person_id],
    );
    // person của hồ sơ bị gộp chỉ merge khi không còn được dùng ở đâu khác.
    const stillUsed = await c.query(
      `SELECT 1 FROM users WHERE person_id = $1
        UNION ALL SELECT 1 FROM guardian_profiles WHERE person_id = $1
        UNION ALL SELECT 1 FROM teacher_profiles WHERE person_id = $1
        UNION ALL SELECT 1 FROM students WHERE person_id = $1
        LIMIT 1`,
      [drop.person_id],
    );
    if (!stillUsed.rows[0]) {
      await c.query(`UPDATE persons SET status='merged', merged_into_id=$2, updated_at=now() WHERE id=$1`, [drop.person_id, keep.person_id]);
    }
  }

  // 7) Enrollment: hồ sơ bị gộp không giữ enrollment nào trong lớp (hồ sơ giữ đã có).
  await c.query(`DELETE FROM class_enrollments WHERE student_id = $1`, [drop.id]);
  await c.query(`DELETE FROM class_clone_items WHERE student_id = $1`, [drop.id]);
  await c.query(`DELETE FROM student_name_registry WHERE student_id = $1`, [drop.id]);

  // 8) Xóa hồ sơ. Các bảng con còn tham chiếu theo enrollment_id (điểm sổ v2, bài giao)
  //    trỏ vào enrollment của lớp nên không phụ thuộc vào hồ sơ bị xóa.
  await c.query(`DELETE FROM students WHERE id = $1`, [drop.id]);
  return out;
}

async function main() {
  const groups = await loadGroups();
  if (!groups.length) { console.log(`${EXECUTE ? '' : '[dry-run] '}Khong co nhom trung ten.`); return; }
  console.log(`Tim thay ${groups.length} nhom trung ten${ALL ? '' : ` (loc lop "${CLASS_NAME}")`}:`);
  for (const g of groups) {
    const keep = pickKeep(g);
    const drops = g.filter((m) => m.id !== keep.id);
    console.log(`\nLop ${g[0].class_name} — "${g[0].full_name}" (${g.length} ho so)`);
    const line = (m) => `  ${m.full_name} [${m.student_code}]${m.user_id ? ' co-tai-khoan' : ''} PH=${m.guardian_count} bai=${m.submission_count} diem=${m.grade_count}`;
    console.log(`  GIU lai:${line(keep)}`);
    for (const d of drops) console.log(`  GOP bo:${line(d)}`);
    if (EXECUTE) {
      const res = await tx(async (c) => { const out = []; for (const d of drops) out.push(await mergeOne(c, keep, d)); return out; });
      console.log(`  >> Da gop ${res.length} ho so vao ${keep.id}`);
    }
  }
  if (!EXECUTE) console.log('\n[dry-run] Chi bao cao. Chay lai voi --execute de thuc hien gop.');
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });