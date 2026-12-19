// Cổng phụ huynh: xem con, lớp, bài giao, điểm; nộp bài thay con; vào lớp bằng mã lớp;
// liên kết tài khoản với hồ sơ phụ huynh giáo viên đã nhập.
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound, validate } from '../lib/http.js';
import { normalizeEmail, normalizePhone } from '../lib/identity.js';
import { linkGuardianToStudent, linkUserToPerson } from '../lib/guardians.js';
import { notifyClassTeachers } from '../lib/learning.js';
import { submitRevision, autoGradeAfterSubmit } from '../lib/submissions.js';
import { ASSIGNMENT_GRADES, ASSIGNMENT_LIST, ORDER_ASSIGNMENTS, learnerAssignmentDetail } from './studentPortalV2.js';
import { createNotification } from '../lib/notifyChannels.js';
import { audit } from '../lib/util.js';

const r = Router();
const parentOnly = (req) => { if (req.user.accountType !== 'parent') throw forbidden('PARENT_ONLY'); };
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');

async function relation(req, studentId, permission) {
  parentOnly(req);
  const { rows } = await query(
    `SELECT sg.*, s.full_name, s.student_code FROM users u JOIN student_guardians sg ON sg.guardian_id = u.person_id AND sg.status = 'ACTIVE'
       JOIN students s ON s.id = sg.student_id WHERE u.id = $1 AND s.id = $2`,
    [req.user.id, studentId],
  );
  const x = rows[0];
  if (!x) throw notFound('CHILD_NOT_FOUND');
  if (permission && !x[permission]) throw forbidden('GUARDIAN_PERMISSION_DENIED');
  return x;
}

r.get('/children', async (req, res) => {
  parentOnly(req);
  const { rows } = await query(
    `SELECT s.id, s.full_name, s.student_code, sg.relationship, sg.can_view_grades, sg.can_submit, sg.can_notify, w.id workspace_id, w.name workspace_name
       FROM users u JOIN student_guardians sg ON sg.guardian_id = u.person_id AND sg.status = 'ACTIVE'
       JOIN students s ON s.id = sg.student_id JOIN workspaces w ON w.id = s.workspace_id
      WHERE u.id = $1 ORDER BY s.full_name`,
    [req.user.id],
  );
  res.json(rows);
});

r.get('/children/:id/classes', async (req, res) => {
  await relation(req, req.params.id);
  const { rows } = await query(
    `SELECT c.id, c.name, c.color, c.subject, w.name workspace_name, e.status enrollment_status,
            (SELECT string_agg(u.full_name, ', ') FROM class_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.class_id = c.id) AS teachers
       FROM class_enrollments e JOIN classes c ON c.id = e.class_id JOIN workspaces w ON w.id = c.workspace_id
      WHERE e.student_id = $1 AND e.status = 'active' ORDER BY c.name`,
    [req.params.id],
  );
  res.json(rows);
});

r.get('/children/:id/grades', async (req, res) => {
  await relation(req, req.params.id, 'can_view_grades');
  const { rows } = await query(
    `SELECT sc.id subject_class_id, c.name class_name, su.name subject_name, gp.term_id, gp.published_at, gps.average, gps.payload
       FROM class_enrollments e JOIN subject_classes sc ON sc.physical_class_id = e.class_id JOIN classes c ON c.id = e.class_id
       JOIN subjects su ON su.id = sc.subject_id
       JOIN LATERAL (SELECT gp.* FROM grade_publications gp WHERE gp.subject_class_id = sc.id ORDER BY gp.published_at DESC LIMIT 1) gp ON true
       JOIN grade_period_snapshots gps ON gps.publication_id = gp.id AND gps.enrollment_id = e.id
      WHERE e.student_id = $1 AND e.status = 'active' ORDER BY c.name, su.name`,
    [req.params.id],
  );
  res.json(rows);
});

r.get('/children/:id/assignment-grades', async (req, res) => {
  await relation(req, req.params.id, 'can_view_grades');
  const { rows } = await query(`${ASSIGNMENT_GRADES} WHERE e.student_id = $1 ORDER BY g.updated_at DESC`, [req.params.id]);
  res.json(rows);
});

r.get('/children/:id/assignments', async (req, res) => {
  const rel = await relation(req, req.params.id);
  const { rows } = await query(`${ASSIGNMENT_LIST} WHERE e.student_id = $1 ${ORDER_ASSIGNMENTS}`, [req.params.id]);
  res.json(rows.map((x) => (rel.can_view_grades ? x : { ...x, final_score: null, max_score: null })));
});

r.get('/assignments/:id', async (req, res) => {
  parentOnly(req);
  const childId = String(req.query.childId || '');
  const { rows } = await query(
    `SELECT a.id, a.title, a.due_at, a.late_policy, a.status, a.workspace_id, ar.assigned_version_id, ar.status recipient_status,
            sub.id submission_id, sub.current_revision, sub.submitted_at, sub.is_late, v.content, c.name class_name,
            s.id student_id, s.full_name student_name, sg.can_submit, sg.can_view_grades
       FROM users u
       JOIN student_guardians sg ON sg.guardian_id = u.person_id AND sg.status = 'ACTIVE'
       JOIN students s ON s.id = sg.student_id
       JOIN class_enrollments e ON e.student_id = sg.student_id
       JOIN assignment_recipients ar ON ar.enrollment_id = e.id
       JOIN assignments a ON a.id = ar.assignment_id AND a.status IN ('PUBLISHED','CLOSED')
       JOIN assignment_versions v ON v.id = ar.assigned_version_id
       JOIN classes c ON c.id = e.class_id
       LEFT JOIN submissions sub ON sub.recipient_id = ar.id
      WHERE u.id = $1 AND a.id = $2 AND ($3 = '' OR s.id::text = $3)
      ORDER BY s.full_name LIMIT 1`,
    [req.user.id, req.params.id, childId],
  );
  if (!rows[0]) throw notFound('ASSIGNMENT_NOT_FOUND');
  const detail = await learnerAssignmentDetail({ query }, rows[0]);
  if (!rows[0].can_view_grades) detail.result = null;
  res.json(detail);
});

// Nộp bài thay con (giữ đường dẫn cũ; logic dùng chung với học sinh).
r.post('/submissions/:id/versions', async (req, res) => {
  parentOnly(req);
  const d = validate(z.object({
    answers: z.array(z.object({ questionId: z.string().uuid(), content: z.any() })).max(200).default([]),
    fileIds: z.array(z.string().uuid()).max(20).default([]),
  }), req.body);
  const out = await tx((c) => submitRevision(c, { submissionId: req.params.id, user: req.user, answers: d.answers, fileIds: d.fileIds }));
  // Nộp xong tự động chấm AI nền (trừ lượt AI theo tài khoản phụ huynh nộp thay).
  autoGradeAfterSubmit({ query }, { submissionId: req.params.id, user: req.user, locale: req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi' });
  res.status(201).json(out);
});

// ===== Vào lớp bằng mã lớp =====
// Phụ huynh nhập mã lớp + mã học sinh của con → yêu cầu chờ giáo viên duyệt.
r.post('/join', async (req, res) => {
  parentOnly(req);
  const d = validate(z.object({
    code: z.string().trim().min(4).max(12),
    studentCode: z.string().trim().min(1).max(30),
    relationship: z.string().trim().min(2).max(30).default('Phụ huynh'),
  }), req.body);
  const out = await tx(async (c) => {
    const cls = (await c.query(`SELECT * FROM classes WHERE join_code = $1 AND NOT archived`, [d.code.toUpperCase()])).rows[0];
    if (!cls) throw notFound('CLASS_CODE_INVALID');
    const student = (await c.query(
      `SELECT s.* FROM class_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.class_id = $1 AND e.status = 'active' AND upper(s.student_code) = upper($2)`,
      [cls.id, d.studentCode],
    )).rows[0];
    if (!student) throw notFound('STUDENT_CODE_INVALID');
    const user = (await c.query(`SELECT * FROM users WHERE id = $1`, [req.user.id])).rows[0];
    let personId = user.person_id;
    if (!personId) {
      personId = (await c.query(`INSERT INTO persons(full_name) VALUES ($1) RETURNING id`, [user.full_name])).rows[0].id;
      await c.query(`UPDATE users SET person_id = $2 WHERE id = $1`, [user.id, personId]);
    }
    const rel = await linkGuardianToStudent(c, {
      workspaceId: cls.workspace_id, studentId: student.id, guardianPersonId: personId, relationship: d.relationship,
      status: 'PENDING', source: 'JOIN_CODE', requestedBy: user.id,
    });
    if (rel.status === 'PENDING') {
      await notifyClassTeachers(c, {
        classId: cls.id, workspaceId: cls.workspace_id, type: 'guardian_request',
        title: `${user.full_name} xin làm phụ huynh của ${student.full_name}`,
        body: `Lớp ${cls.name} · quan hệ: ${d.relationship}. Vào lớp → Phụ huynh để duyệt.`,
        link: `/classes/${cls.id}/guardians`,
      });
    }
    return { status: rel.status, class_name: cls.name, student_name: student.full_name };
  });
  res.status(out.status === 'ACTIVE' ? 200 : 202).json(out);
});

// Các yêu cầu vào lớp của tôi đang chờ duyệt.
r.get('/join-requests', async (req, res) => {
  parentOnly(req);
  const { rows } = await query(
    `SELECT sg.id, sg.status, sg.relationship, sg.created_at, s.full_name student_name, s.student_code,
            (SELECT string_agg(c.name, ', ') FROM class_enrollments e JOIN classes c ON c.id = e.class_id WHERE e.student_id = s.id AND e.status = 'active') AS class_names
       FROM users u JOIN student_guardians sg ON sg.guardian_id = u.person_id JOIN students s ON s.id = sg.student_id
      WHERE u.id = $1 AND sg.status = 'PENDING' ORDER BY sg.created_at DESC`,
    [req.user.id],
  );
  res.json(rows);
});

// ===== Liên kết tài khoản với hồ sơ phụ huynh giáo viên đã nhập =====

// Yêu cầu do giáo viên khởi tạo, chờ phụ huynh xác nhận.
r.get('/link-requests', async (req, res) => {
  parentOnly(req);
  const { rows } = await query(
    `SELECT lr.id, lr.created_at, p.full_name guardian_name, w.name workspace_name, cu.full_name teacher_name,
            (SELECT string_agg(s.full_name, ', ') FROM student_guardians sg JOIN students s ON s.id = sg.student_id
              WHERE sg.guardian_id = p.id AND sg.status = 'ACTIVE') AS children
       FROM account_link_requests lr JOIN persons p ON p.id = lr.target_person_id JOIN workspaces w ON w.id = lr.workspace_id
       LEFT JOIN users cu ON cu.id = lr.created_by
      WHERE lr.requester_id = $1 AND lr.status = 'PENDING' AND lr.initiated_by = 'STAFF' ORDER BY lr.created_at DESC`,
    [req.user.id],
  );
  res.json(rows);
});

r.post('/link-requests/:id/decision', async (req, res) => {
  parentOnly(req);
  const d = validate(z.object({ decision: z.enum(['accept', 'reject']) }), req.body);
  const out = await tx(async (c) => {
    const lr = (await c.query(
      `SELECT * FROM account_link_requests WHERE id = $1 AND requester_id = $2 AND initiated_by = 'STAFF' FOR UPDATE`,
      [req.params.id, req.user.id],
    )).rows[0];
    if (!lr) throw notFound('LINK_REQUEST_NOT_FOUND');
    if (lr.status !== 'PENDING') throw conflict('LINK_REQUEST_TERMINAL');
    if (d.decision === 'accept') await linkUserToPerson(c, { userId: req.user.id, targetPersonId: lr.target_person_id });
    const status = d.decision === 'accept' ? 'APPROVED' : 'REJECTED';
    await c.query(
      `UPDATE account_link_requests SET status = $2, decided_by = $3, decided_at = now(), row_version = row_version + 1, updated_at = now() WHERE id = $1`,
      [lr.id, status, req.user.id],
    );
    await audit(c, { workspaceId: lr.workspace_id, userId: req.user.id, action: `guardian.link_${d.decision}`, entity: 'person', entityId: lr.target_person_id });
    if (lr.created_by) {
      await createNotification(c, {
        userId: lr.created_by, workspaceId: lr.workspace_id, type: 'guardian_link', link: '/classes', category: 'LEARNING',
        title: `Phụ huynh đã ${d.decision === 'accept' ? 'xác nhận' : 'từ chối'} liên kết tài khoản`,
      });
    }
    return { status };
  });
  res.json(out);
});

// Phụ huynh nhập mã mời (giáo viên tạo ở trang Danh tính). Nếu email/SĐT của tài khoản trùng
// với liên hệ giáo viên đã khai báo khi mời thì liên kết ngay; nếu không, chờ giáo viên duyệt.
r.post('/link-invitations', async (req, res) => {
  parentOnly(req);
  const d = validate(z.object({ token: z.string().trim().min(20).max(200) }), req.body);
  const out = await tx(async (c) => {
    const inv = (await c.query(
      `SELECT * FROM account_invitations WHERE token_hash = $1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > now() FOR UPDATE`,
      [sha(d.token)],
    )).rows[0];
    if (!inv) throw notFound('INVITATION_INVALID');
    const taken = await c.query(`SELECT 1 FROM users WHERE person_id = $1 AND id <> $2`, [inv.target_person_id, req.user.id]);
    if (taken.rows[0]) throw conflict('PERSON_ALREADY_LINKED');
    const user = (await c.query(`SELECT * FROM users WHERE id = $1`, [req.user.id])).rows[0];
    const candidates = [user.email && sha(normalizeEmail(user.email)), user.phone && sha(user.phone), user.phone && sha(user.phone.replace(/^\+84/, '0'))].filter(Boolean);
    const matches = candidates.includes(inv.contact_hash);
    const lr = (await c.query(
      `INSERT INTO account_link_requests(requester_id, target_person_id, workspace_id, invitation_id, initiated_by, status)
       VALUES ($1,$2,$3,$4,'ACCOUNT',$5) RETURNING *`,
      [user.id, inv.target_person_id, inv.workspace_id, inv.id, matches ? 'APPROVED' : 'PENDING'],
    )).rows[0];
    if (matches) {
      await linkUserToPerson(c, { userId: user.id, targetPersonId: inv.target_person_id });
      await c.query(`UPDATE account_invitations SET consumed_at = now() WHERE id = $1`, [inv.id]);
      await c.query(`UPDATE account_link_requests SET decided_at = now(), decided_by = $2 WHERE id = $1`, [lr.id, user.id]);
    }
    return { status: lr.status };
  });
  res.status(out.status === 'APPROVED' ? 200 : 202).json(out);
});

export default r;
