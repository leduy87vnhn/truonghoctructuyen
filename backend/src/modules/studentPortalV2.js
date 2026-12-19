// Cổng học sinh v2 (+ nộp bài / tải ảnh dùng chung cho phụ huynh nộp thay con).
// Dữ liệu luôn lọc theo hồ sơ học sinh gắn với tài khoản đăng nhập.
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound, validate } from '../lib/http.js';
import { saveFileAssets, uploadImages } from '../lib/uploads.js';
import { assertCanSubmit, autoGradeAfterSubmit, latestVersion, learnerResult, loadSubmission, publicQuestion, submitRevision, versionDetail, versionQuestions } from '../lib/submissions.js';
import { audit } from '../lib/util.js';
import { syncChatForStudents } from '../lib/learning.js';
import { createNotification } from '../lib/notifyChannels.js';

const r = Router();
const studentOnly = (req) => { if (req.user.accountType !== 'student') throw forbidden('STUDENT_ONLY'); };
const localeOf = (req) => (req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi');

r.get('/portal/me', async (req, res) => {
  studentOnly(req);
  const { rows } = await query(
    `SELECT s.id, s.full_name, s.student_code, s.workspace_id, w.name workspace_name FROM students s JOIN workspaces w ON w.id = s.workspace_id
      WHERE s.user_id = $1 ORDER BY s.created_at`,
    [req.user.id],
  );
  res.json(rows);
});

r.get('/portal/classes', async (req, res) => {
  studentOnly(req);
  const { rows } = await query(
    `SELECT c.id, c.name, c.color, c.subject, w.name workspace_name, s.student_code,
            (SELECT string_agg(u.full_name, ', ') FROM class_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.class_id = c.id) AS teachers
       FROM students s JOIN class_enrollments e ON e.student_id = s.id AND e.status = 'active'
       JOIN classes c ON c.id = e.class_id JOIN workspaces w ON w.id = c.workspace_id
      WHERE s.user_id = $1 AND c.status = 'ACTIVE' ORDER BY c.name`,
    [req.user.id],
  );
  res.json(rows);
});

const ASSIGNMENT_LIST = `
  SELECT a.id, a.title, a.due_at, a.status assignment_status, a.late_policy, ar.status recipient_status, ar.assigned_version_id,
         sub.id submission_id, sub.status submission_status, sub.current_revision, sub.submitted_at, sub.is_late,
         CASE WHEN sub.status = 'graded' THEN sub.final_score END AS final_score,
         CASE WHEN sub.status = 'graded' THEN sub.max_score END AS max_score,
         c.name class_name, su.name subject_name,
         (SELECT COALESCE(sum(q.max_points),0) FROM assignment_questions q WHERE q.version_id = ar.assigned_version_id) AS total_points
    FROM class_enrollments e
    JOIN assignment_recipients ar ON ar.enrollment_id = e.id AND ar.status <> 'CANCELLED'
    JOIN assignments a ON a.id = ar.assignment_id AND a.status IN ('PUBLISHED','CLOSED')
    JOIN subject_classes sc ON sc.id = a.subject_class_id
    JOIN classes c ON c.id = sc.physical_class_id
    JOIN subjects su ON su.id = sc.subject_id
    LEFT JOIN submissions sub ON sub.recipient_id = ar.id`;
export const ORDER_ASSIGNMENTS = `ORDER BY (ar.status = 'ASSIGNED') DESC, a.due_at NULLS LAST, a.created_at DESC`;
export { ASSIGNMENT_LIST };

r.get('/portal/assignments', async (req, res) => {
  studentOnly(req);
  const { rows } = await query(
    `${ASSIGNMENT_LIST} JOIN students st ON st.id = e.student_id WHERE st.user_id = $1 ${ORDER_ASSIGNMENTS}`,
    [req.user.id],
  );
  res.json(rows);
});

/** Chi tiết bài giao cho người học: câu hỏi (không có đáp án), lần nộp gần nhất, kết quả (khi đã chấm). */
export async function learnerAssignmentDetail(db, row) {
  const [questions, version, sub] = await Promise.all([
    versionQuestions(db, row.assigned_version_id),
    row.submission_id ? latestVersion(db, row.submission_id) : null,
    row.submission_id ? db.query(`SELECT * FROM submissions WHERE id = $1`, [row.submission_id]).then((x) => x.rows[0]) : null,
  ]);
  const { content, ...rest } = row;
  return {
    ...rest,
    content: { instructions: content?.instructions || '', durationMinutes: content?.durationMinutes ?? null },
    submission_status: sub?.status || null,
    questions: questions.map(publicQuestion),
    latestSubmission: await versionDetail(db, version),
    result: sub ? await learnerResult(db, sub) : null,
  };
}

r.get('/portal/assignments/:id', async (req, res) => {
  studentOnly(req);
  const a = (await query(
    `SELECT a.id, a.title, a.due_at, a.late_policy, a.status, a.workspace_id, ar.assigned_version_id, ar.status recipient_status,
            sub.id submission_id, sub.current_revision, sub.submitted_at, sub.is_late, v.content, c.name class_name
       FROM students st JOIN class_enrollments e ON e.student_id = st.id
       JOIN assignment_recipients ar ON ar.enrollment_id = e.id
       JOIN assignments a ON a.id = ar.assignment_id AND a.status IN ('PUBLISHED','CLOSED')
       JOIN assignment_versions v ON v.id = ar.assigned_version_id
       JOIN classes c ON c.id = e.class_id
       LEFT JOIN submissions sub ON sub.recipient_id = ar.id
      WHERE st.user_id = $1 AND a.id = $2`,
    [req.user.id, req.params.id],
  )).rows[0];
  if (!a) throw notFound('ASSIGNMENT_NOT_FOUND');
  res.json(await learnerAssignmentDetail({ query }, a));
});

// Ảnh chụp bài làm (học sinh hoặc phụ huynh). Trả về id file để đính kèm khi nộp.
r.post('/portal/submissions/:id/files', uploadImages.array('images', 10), async (req, res) => {
  const sub = await loadSubmission({ query }, req.params.id);
  await assertCanSubmit({ query }, sub, req.user);
  if (!req.files?.length) throw badRequest('FILE_REQUIRED');
  const files = await saveFileAssets(req.files, { workspaceId: sub.workspace_id, userId: req.user.id });
  res.status(201).json(files.map((f) => ({ id: f.file_id, url: f.url, name: f.name, mime: f.mime })));
});

const submitSchema = z.object({
  answers: z.array(z.object({ questionId: z.string().uuid(), content: z.any() })).max(200).default([]),
  fileIds: z.array(z.string().uuid()).max(20).default([]),
  assignmentVersionId: z.string().uuid().nullish(),
});

r.post('/portal/submissions/:id/versions', async (req, res) => {
  const d = validate(submitSchema, req.body);
  const out = await tx((c) => submitRevision(c, { submissionId: req.params.id, user: req.user, answers: d.answers, fileIds: d.fileIds, assignmentVersionId: d.assignmentVersionId || null }));
  // Nộp xong tự động chấm AI nền: điểm tạm tính cho người học, giáo viên duyệt mới thành chính thức.
  autoGradeAfterSubmit({ query }, { submissionId: req.params.id, user: req.user, locale: localeOf(req) });
  res.status(201).json(out);
});

// Điểm theo kỳ đã công bố (bảng điểm chính thức).
// ===== Lời mời gán tài khoản học sinh vào hồ sơ học sinh của lớp (do giáo viên gửi) =====
r.get('/portal/link-requests', async (req, res) => {
  if (req.user.accountType !== 'student') return res.json([]);
  const { rows } = await query(
    `SELECT lr.id, lr.created_at, s.full_name AS student_name, s.student_code, w.name AS workspace_name, cu.full_name AS teacher_name,
            (SELECT string_agg(c.name, ', ') FROM class_enrollments e JOIN classes c ON c.id = e.class_id WHERE e.student_id = s.id AND e.status = 'active') AS classes
       FROM account_link_requests lr
       JOIN students s ON s.person_id = lr.target_person_id AND s.workspace_id = lr.workspace_id
       JOIN workspaces w ON w.id = lr.workspace_id
       LEFT JOIN users cu ON cu.id = lr.created_by
      WHERE lr.requester_id = $1 AND lr.status = 'PENDING' AND lr.initiated_by = 'STAFF'
      ORDER BY lr.created_at DESC`,
    [req.user.id],
  );
  res.json(rows);
});

r.post('/portal/link-requests/:id/decision', async (req, res) => {
  if (req.user.accountType !== 'student') throw forbidden('STUDENT_ONLY');
  const d = validate(z.object({ decision: z.enum(['accept', 'reject']) }), req.body);
  const out = await tx(async (c) => {
    const lr = (await c.query(
      `SELECT * FROM account_link_requests WHERE id = $1 AND requester_id = $2 AND initiated_by = 'STAFF' FOR UPDATE`,
      [req.params.id, req.user.id],
    )).rows[0];
    if (!lr) throw notFound('LINK_REQUEST_NOT_FOUND');
    if (lr.status !== 'PENDING') throw conflict('LINK_REQUEST_TERMINAL');
    const st = (await c.query(`SELECT * FROM students WHERE person_id = $1 AND workspace_id = $2 FOR UPDATE`, [lr.target_person_id, lr.workspace_id])).rows[0];
    if (!st) throw notFound('STUDENT_NOT_FOUND');
    if (d.decision === 'accept') {
      if (st.user_id && st.user_id !== req.user.id) throw conflict('STUDENT_ALREADY_LINKED', 'Hồ sơ học sinh này đã có tài khoản khác');
      const other = (await c.query(`SELECT 1 FROM students WHERE workspace_id = $1 AND user_id = $2 AND id <> $3`, [lr.workspace_id, req.user.id, st.id])).rows[0];
      if (other) throw conflict('ACCOUNT_ALREADY_LINKED', 'Tài khoản của bạn đã gắn với một hồ sơ học sinh khác ở trường/lớp này — hãy báo giáo viên');
      await c.query(`UPDATE students SET user_id = $2 WHERE id = $1`, [st.id, req.user.id]);
      const role = await c.query(`SELECT id FROM roles WHERE key = 'student' AND workspace_id IS NULL`);
      await c.query(
        `INSERT INTO workspace_members(workspace_id, user_id, role_id, status, joined_at) VALUES ($1,$2,$3,'active',now())
         ON CONFLICT (workspace_id, user_id) WHERE user_id IS NOT NULL DO NOTHING`,
        [lr.workspace_id, req.user.id, role.rows[0].id],
      );
      await syncChatForStudents(c, [st.id]);
    }
    const status = d.decision === 'accept' ? 'APPROVED' : 'REJECTED';
    await c.query(
      `UPDATE account_link_requests SET status = $2, decided_by = $3, decided_at = now(), row_version = row_version + 1, updated_at = now() WHERE id = $1`,
      [lr.id, status, req.user.id],
    );
    if (lr.created_by) {
      await createNotification(c, {
        userId: lr.created_by, workspaceId: lr.workspace_id, type: 'student_link', link: '/classes', category: 'LEARNING',
        title: `${st.full_name} đã ${d.decision === 'accept' ? 'xác nhận' : 'từ chối'} liên kết tài khoản học sinh`,
      });
    }
    await audit(c, { workspaceId: lr.workspace_id, userId: req.user.id, action: `student.link_${d.decision}`, entity: 'student', entityId: st.id });
    return { status };
  });
  res.json(out);
});

r.get('/portal/grades', async (req, res) => {
  studentOnly(req);
  const { rows } = await query(
    `SELECT sc.id subject_class_id, c.name class_name, su.name subject_name, gp.term_id, gp.published_at, gps.average, gps.payload
       FROM students st JOIN class_enrollments e ON e.student_id = st.id
       JOIN subject_classes sc ON sc.physical_class_id = e.class_id JOIN classes c ON c.id = e.class_id JOIN subjects su ON su.id = sc.subject_id
       JOIN LATERAL (SELECT gp.* FROM grade_publications gp WHERE gp.subject_class_id = sc.id ORDER BY gp.published_at DESC LIMIT 1) gp ON true
       JOIN grade_period_snapshots gps ON gps.publication_id = gp.id AND gps.enrollment_id = e.id
      WHERE st.user_id = $1 AND e.status = 'active' ORDER BY c.name, su.name`,
    [req.user.id],
  );
  res.json(rows);
});

/** Điểm từng bài đã chấm (lấy từ bảng điểm của lớp). */
export const ASSIGNMENT_GRADES = `
  SELECT a.id assignment_id, a.title, c.name class_name, su.name subject_name, t.name term_name,
         g.score, asm.max_score, round(g.score / NULLIF(asm.max_score,0) * 10, 2) AS score10, g.updated_at graded_at
    FROM class_enrollments e
    JOIN student_grades g ON g.enrollment_id = e.id AND g.state = 'SCORED'
    JOIN assessments asm ON asm.id = g.assessment_id
    JOIN assignments a ON a.id = asm.assignment_id
    JOIN subject_classes sc ON sc.id = asm.subject_class_id
    JOIN classes c ON c.id = sc.physical_class_id
    JOIN subjects su ON su.id = sc.subject_id
    JOIN academic_terms t ON t.id = asm.term_id`;

r.get('/portal/assignment-grades', async (req, res) => {
  studentOnly(req);
  const { rows } = await query(
    `${ASSIGNMENT_GRADES} JOIN students st ON st.id = e.student_id WHERE st.user_id = $1 ORDER BY g.updated_at DESC`,
    [req.user.id],
  );
  res.json(rows);
});

export default r;
