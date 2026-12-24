// Các nghiệp vụ dùng chung cho luồng học tập v2:
// lớp → (năm học, học kỳ, lớp bộ môn) → bài giao → bài nộp → chấm → bảng điểm → thông báo.
import { badRequest } from './http.js';
import { autoGradeAnswer, OBJECTIVE_TYPES } from './grading.js';
import { round2 } from './util.js';
import { createNotification } from './notifyChannels.js';

const ymd = (d = new Date()) => d.toISOString().slice(0, 10);

/**
 * Năm học áp dụng cho lớp: năm học của trường (lớp gắn trường) hoặc năm học hệ thống
 * do quản trị viên tạo. Ưu tiên năm học chứa ngày hôm nay, sau đó năm học gần nhất.
 */
export async function resolveAcademicYear(db, { schoolId = null } = {}) {
  const scope = schoolId ? 'school_id = $1' : 'school_id IS NULL AND workspace_id IS NULL';
  const params = schoolId ? [schoolId, ymd()] : [ymd()];
  const today = schoolId ? '$2' : '$1';
  const { rows } = await db.query(
    `SELECT * FROM academic_years WHERE ${scope}
      ORDER BY (start_date <= ${today}::date AND end_date >= ${today}::date) DESC, start_date DESC LIMIT 1`,
    params,
  );
  return rows[0] || null;
}

/** Học kỳ hiện hành của năm học: học kỳ chứa ngày hôm nay, nếu không có thì học kỳ gần nhất. */
export async function currentTerm(db, academicYearId) {
  if (!academicYearId) return null;
  const { rows } = await db.query(
    `SELECT * FROM academic_terms WHERE academic_year_id = $1
      ORDER BY (start_date <= $2::date AND end_date >= $2::date) DESC,
               (start_date > $2::date) DESC, abs(start_date - $2::date) LIMIT 1`,
    [academicYearId, ymd()],
  );
  return rows[0] || null;
}

async function subjectIdFor(db, subjectText) {
  const value = String(subjectText || '').trim();
  if (value) {
    const { rows } = await db.query(
      `SELECT id FROM subjects WHERE status = 'ACTIVE' AND (lower(name) = lower($1) OR lower(code) = lower($1)) LIMIT 1`,
      [value],
    );
    if (rows[0]) return rows[0].id;
  }
  return (await db.query(`SELECT id FROM subjects WHERE code = 'OTHER'`)).rows[0]?.id || null;
}

/**
 * Bảo đảm lớp có năm học (gắn năm học hiện hành nếu chưa có) và lớp bộ môn chính.
 * Không tạo năm học/học kỳ: việc đó do quản trị viên làm.
 */
export async function ensureClassContext(db, classId, userId = null) {
  let cls = (await db.query('SELECT * FROM classes WHERE id = $1', [classId])).rows[0];
  if (!cls) return null;
  if (!cls.academic_year_id) {
    const year = await resolveAcademicYear(db, { schoolId: cls.school_link_status === 'LINKED' ? cls.school_id : null });
    if (year) {
      cls = (await db.query(`UPDATE classes SET academic_year_id = $2, updated_at = now() WHERE id = $1 RETURNING *`, [cls.id, year.id])).rows[0];
    }
  }
  let subjectClass = (await db.query(
    `SELECT * FROM subject_classes WHERE physical_class_id = $1 AND status = 'ACTIVE' ORDER BY (group_code = 'MAIN') DESC, created_at LIMIT 1`,
    [cls.id],
  )).rows[0];
  if (!subjectClass) {
    const subjectId = await subjectIdFor(db, cls.subject);
    if (subjectId) {
      subjectClass = (await db.query(
        `INSERT INTO subject_classes(physical_class_id, subject_id, group_code, created_by) VALUES ($1,$2,'MAIN',$3)
         ON CONFLICT (physical_class_id, subject_id, group_code) DO UPDATE SET status = 'ACTIVE' RETURNING *`,
        [cls.id, subjectId, userId],
      )).rows[0];
    }
  }
  const term = await currentTerm(db, cls.academic_year_id);
  return { cls, subjectClass: subjectClass || null, term };
}

export const DEFAULT_ASSESSMENT_TYPES = [
  { code: 'TX', label: 'Thường xuyên', weight: 1, mode: 'NUMERIC', required: false },
  { code: 'GK', label: 'Giữa kỳ', weight: 2, mode: 'NUMERIC', required: true },
  { code: 'CK', label: 'Cuối kỳ', weight: 3, mode: 'NUMERIC', required: true },
];

/** Chính sách điểm của lớp bộ môn trong học kỳ; tạo chính sách mặc định (TX/GK/CK) nếu chưa có. */
export async function ensureGradingPolicy(db, subjectClassId, termId, userId) {
  let policy = (await db.query(`SELECT * FROM grading_policies WHERE subject_class_id = $1 AND term_id = $2`, [subjectClassId, termId])).rows[0];
  if (!policy) {
    policy = (await db.query(
      `INSERT INTO grading_policies(subject_class_id, term_id) VALUES ($1,$2)
       ON CONFLICT (subject_class_id, term_id) DO UPDATE SET subject_class_id = EXCLUDED.subject_class_id RETURNING *`,
      [subjectClassId, termId],
    )).rows[0];
  }
  if (!policy.active_version_id) {
    const version = (await db.query(
      `INSERT INTO grading_policy_versions(policy_id, version, scale, rounding_digits, created_by)
       VALUES ($1, (SELECT COALESCE(max(version),0)+1 FROM grading_policy_versions WHERE policy_id = $1), 10, 2, $2) RETURNING *`,
      [policy.id, userId],
    )).rows[0];
    for (const t of DEFAULT_ASSESSMENT_TYPES) {
      await db.query(
        `INSERT INTO assessment_types(policy_version_id, code, label, weight, mode, required) VALUES ($1,$2,$3,$4,$5,$6)`,
        [version.id, t.code, t.label, t.weight, t.mode, t.required],
      );
    }
    policy = (await db.query(`UPDATE grading_policies SET active_version_id = $2 WHERE id = $1 RETURNING *`, [policy.id, version.id])).rows[0];
  }
  return policy;
}

const CATEGORY_TYPE = { oral: 'TX', quiz: 'TX', assignment: 'TX', other: 'TX', test: 'TX', midterm: 'GK', final: 'CK' };

/**
 * Cột điểm của bài giao trong bảng điểm (tạo nếu chưa có). Điểm chấm xong sẽ ghi vào cột này.
 * Trả về null nếu lớp chưa có học kỳ (quản trị viên chưa tạo năm học).
 */
export async function ensureAssignmentAssessment(db, assignment, { maxScore, userId, category = 'assignment' } = {}) {
  const existing = (await db.query(`SELECT * FROM assessments WHERE assignment_id = $1`, [assignment.id])).rows[0];
  if (existing) {
    if (maxScore && Number(existing.max_score) !== Number(maxScore)) {
      return (await db.query(`UPDATE assessments SET max_score = $2 WHERE id = $1 RETURNING *`, [existing.id, maxScore])).rows[0];
    }
    return existing;
  }
  if (!assignment.subject_class_id || !assignment.term_id) return null;
  const policy = await ensureGradingPolicy(db, assignment.subject_class_id, assignment.term_id, userId);
  const code = CATEGORY_TYPE[category] || 'TX';
  const type = (await db.query(
    `SELECT * FROM assessment_types WHERE policy_version_id = $1 ORDER BY (code = $2) DESC, weight LIMIT 1`,
    [policy.active_version_id, code],
  )).rows[0];
  if (!type) return null;
  return (await db.query(
    `INSERT INTO assessments(subject_class_id, term_id, type_id, title, assessed_on, max_score, status, created_by, assignment_id)
     VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$8) RETURNING *`,
    [assignment.subject_class_id, assignment.term_id, type.id, assignment.title, ymd(), maxScore || 10, userId, assignment.id],
  )).rows[0];
}

/** Ghi điểm một học sinh vào cột điểm của bài giao (có lưu lịch sử sửa điểm). */
export async function writeAssignmentGrade(db, { assignment, enrollmentId, score, maxScore, userId, source = 'MANUAL', reason }) {
  const assessment = await ensureAssignmentAssessment(db, assignment, { maxScore, userId });
  if (!assessment) return null;
  const old = (await db.query(`SELECT * FROM student_grades WHERE assessment_id = $1 AND enrollment_id = $2 FOR UPDATE`, [assessment.id, enrollmentId])).rows[0];
  const value = round2(Math.min(Number(score), Number(assessment.max_score || score)));
  const grade = old
    ? (await db.query(
        `UPDATE student_grades SET score = $2, state = 'SCORED', source = $3, row_version = row_version + 1, updated_by = $4, updated_at = now() WHERE id = $1 RETURNING *`,
        [old.id, value, source, userId],
      )).rows[0]
    : (await db.query(
        `INSERT INTO student_grades(assessment_id, enrollment_id, score, state, source, updated_by) VALUES ($1,$2,$3,'SCORED',$4,$5) RETURNING *`,
        [assessment.id, enrollmentId, value, source, userId],
      )).rows[0];
  const revision = Number((await db.query(`SELECT COALESCE(max(revision),0)+1 n FROM student_grade_revisions WHERE grade_id = $1`, [grade.id])).rows[0].n);
  await db.query(
    `INSERT INTO student_grade_revisions(grade_id, revision, before_value, after_value, actor_id, reason) VALUES ($1,$2,$3,$4,$5,$6)`,
    [grade.id, revision, JSON.stringify(old || {}), JSON.stringify(grade), userId, reason || null],
  );
  return { assessment, grade };
}

/**
 * Tài khoản nhận thông báo của các học sinh: chính học sinh (nếu có tài khoản)
 * và phụ huynh đã liên kết, quan hệ ACTIVE, cho phép nhận thông báo.
 */
export async function learnerRecipients(db, studentIds) {
  const ids = [...new Set((studentIds || []).filter(Boolean))];
  if (!ids.length) return { students: [], guardians: [] };
  const students = await db.query(`SELECT id AS student_id, user_id FROM students WHERE id = ANY($1::uuid[]) AND user_id IS NOT NULL`, [ids]);
  const guardians = await db.query(
    `SELECT sg.student_id, u.id AS user_id FROM student_guardians sg JOIN users u ON u.person_id = sg.guardian_id
      WHERE sg.student_id = ANY($1::uuid[]) AND sg.status = 'ACTIVE' AND sg.can_notify AND u.status = 'active'`,
    [ids],
  );
  return { students: students.rows, guardians: guardians.rows };
}

/**
 * Gửi thông báo cho học sinh và phụ huynh: luôn trên web; email/SMS/đẩy theo cấu hình kênh của quản trị hệ thống.
 * `emailBody` (nếu có) dùng nội dung riêng cho email/SMS (vd. kèm nhận xét chi tiết từng câu),
 * còn `body` là nội dung gọn hiển thị trên web.
 */
export async function notifyLearners(db, { studentIds, workspaceId, type, title, body, emailBody = null, link, guardianTitle }) {
  const { students, guardians } = await learnerRecipients(db, studentIds);
  const names = new Map();
  if (guardians.length) {
    const r = await db.query(`SELECT id, full_name FROM students WHERE id = ANY($1::uuid[])`, [guardians.map((g) => g.student_id)]);
    for (const s of r.rows) names.set(s.id, s.full_name);
  }
  const sent = new Set();
  const insert = async (userId, t, b) => {
    const key = `${userId}:${t}`;
    if (sent.has(key)) return;
    sent.add(key);
    // Nội dung chi tiết (vd. nhận xét chấm bài) chỉ đưa vào kênh đẩy đi (email/SMS), giữ thông báo web gọn.
    const richBody = emailBody && emailBody !== b ? emailBody : null;
    await createNotification(db, {
      userId, workspaceId: workspaceId || null, type, title: t, body: b || null,
      link: link || null, category: 'LEARNING', emailBody: richBody,
    });
  };
  for (const s of students) await insert(s.user_id, title, body);
  for (const g of guardians) {
    const child = names.get(g.student_id);
    await insert(g.user_id, guardianTitle ? guardianTitle(child) : child ? `${title} (con: ${child})` : title, body);
  }
  return { students: students.length, guardians: guardians.length };
}

/** Thông báo cho giáo viên của lớp. */
export async function notifyClassTeachers(db, { classId, workspaceId, type, title, body, link }) {
  const { rows } = await db.query(`SELECT user_id FROM class_teachers WHERE class_id = $1`, [classId]);
  for (const r of rows) {
    await createNotification(db, { userId: r.user_id, workspaceId: workspaceId || null, type, title, body: body || null, link: link || null, category: 'LEARNING' });
  }
  return rows.length;
}

/**
 * Đồng bộ phòng chat của lớp: giáo viên (điều phối), học sinh có tài khoản và phụ huynh
 * đã liên kết. Gọi lại an toàn nhiều lần.
 */
export async function syncClassChat(db, classId) {
  let room = (await db.query(`SELECT * FROM chat_rooms WHERE kind = 'CLASS' AND scope_id = $1`, [classId])).rows[0];
  if (!room) {
    room = (await db.query(
      `INSERT INTO chat_rooms(kind, scope_id) VALUES ('CLASS', $1)
       ON CONFLICT (kind, scope_id) WHERE scope_id IS NOT NULL DO UPDATE SET status = chat_rooms.status RETURNING *`,
      [classId],
    )).rows[0];
  }
  await db.query(
    `INSERT INTO chat_members(room_id, account_id, role, joined_seq)
     SELECT $1, ct.user_id, 'MODERATOR', $2 FROM class_teachers ct WHERE ct.class_id = $3
     ON CONFLICT (room_id, account_id) DO UPDATE SET role = 'MODERATOR', left_at = NULL`,
    [room.id, room.next_seq, classId],
  );
  await db.query(
    `INSERT INTO chat_members(room_id, account_id, role, joined_seq)
     SELECT DISTINCT $1::uuid, member.user_id, 'MEMBER', $2::bigint FROM (
       SELECT s.user_id FROM class_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.class_id = $3 AND e.status = 'active' AND s.user_id IS NOT NULL
       UNION
       SELECT u.id FROM class_enrollments e JOIN student_guardians sg ON sg.student_id = e.student_id AND sg.status = 'ACTIVE'
         JOIN users u ON u.person_id = sg.guardian_id
        WHERE e.class_id = $3 AND e.status = 'active' AND u.status = 'active'
     ) member
     WHERE NOT EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.class_id = $3 AND ct.user_id = member.user_id)
     ON CONFLICT (room_id, account_id) DO UPDATE SET left_at = NULL`,
    [room.id, room.next_seq, classId],
  );
  return room;
}

/** Đồng bộ phòng chat cho mọi lớp đang học của các học sinh (sau khi liên kết phụ huynh/tài khoản). */
export async function syncChatForStudents(db, studentIds) {
  const ids = [...new Set((studentIds || []).filter(Boolean))];
  if (!ids.length) return;
  const { rows } = await db.query(
    `SELECT DISTINCT class_id FROM class_enrollments WHERE student_id = ANY($1::uuid[]) AND status = 'active'`,
    [ids],
  );
  for (const r of rows) await syncClassChat(db, r.class_id);
}

// ===== Câu hỏi & câu trả lời của bài giao =====

/** Câu hỏi đề thi → nội dung câu hỏi của bài giao (giữ loại câu, phương án; đáp án để riêng). */
export function examQuestionToAssignment(q) {
  return {
    content: { text: q.content, type: q.type, options: Array.isArray(q.options) ? q.options : [], explanation: q.explanation || null, illustration: q.illustration || null },
    maxPoints: Number(q.points) || 0,
    answerKey: q.correct_answer === undefined ? null : q.correct_answer,
    rubric: q.rubric || null,
  };
}

export const questionType = (q) => q?.content?.type || 'essay';

/** Giá trị trả lời: lựa chọn / nhiều lựa chọn / đúng-sai / văn bản. */
export function answerValue(content) {
  if (content == null) return null;
  if (typeof content !== 'object') return content;
  if (content.choices !== undefined) return content.choices;
  if (content.choice !== undefined) return content.choice;
  if (content.value !== undefined) return content.value;
  return content.text ?? null;
}

const keyValue = (key) => (key && typeof key === 'object' && !Array.isArray(key) && 'text' in key ? key.text : key);

/** Chấm tự động một câu khách quan. Trả về điểm, hoặc null nếu cần giáo viên/AI chấm. */
export function autoScoreQuestion(q, answerContent) {
  const type = questionType(q);
  if (!OBJECTIVE_TYPES.includes(type)) return null;
  const key = keyValue(q.answer_key);
  if (key === null || key === undefined || (Array.isArray(key) && !key.length)) return null;
  const ok = autoGradeAnswer(type, key, answerValue(answerContent));
  if (ok === null) return null;
  return ok ? Number(q.max_points || 0) : 0;
}

export function assertTermAvailable(term) {
  if (!term) throw badRequest('ACADEMIC_TERM_REQUIRED', 'Quản trị viên chưa tạo năm học / học kỳ hiện hành');
}

/**
 * Điểm trung bình (thang của chính sách điểm, mặc định 10) của học sinh trong lớp, theo bảng điểm v2:
 * trung bình có trọng số (TX/GK/CK) của các cột điểm đã có điểm. Trả về Map(enrollmentId → điểm TB).
 * termId null = mọi học kỳ.
 */
export async function enrollmentAverages(db, { classId, termId = null, enrollmentIds = null }) {
  const { rows } = await db.query(
    `SELECT g.enrollment_id,
            round((sum(g.score / a.max_score * t.weight) / NULLIF(sum(t.weight), 0) * max(COALESCE(v.scale, 10)))::numeric, 2) AS average,
            count(*)::int AS graded_count
       FROM student_grades g
       JOIN assessments a ON a.id = g.assessment_id
       JOIN assessment_types t ON t.id = a.type_id
       JOIN subject_classes sc ON sc.id = a.subject_class_id
       LEFT JOIN grading_policies p ON p.subject_class_id = a.subject_class_id AND p.term_id = a.term_id
       LEFT JOIN grading_policy_versions v ON v.id = p.active_version_id
      WHERE sc.physical_class_id = $1 AND ($2::uuid IS NULL OR a.term_id = $2)
        AND ($3::uuid[] IS NULL OR g.enrollment_id = ANY($3::uuid[]))
        AND g.state = 'SCORED' AND g.score IS NOT NULL AND a.max_score > 0
      GROUP BY g.enrollment_id`,
    [classId, termId, enrollmentIds],
  );
  return new Map(rows.map((r) => [r.enrollment_id, { average: r.average == null ? null : Number(r.average), graded_count: r.graded_count }]));
}
