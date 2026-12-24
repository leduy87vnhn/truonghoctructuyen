import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound, validate } from '../lib/http.js';
import { saveFileAssets, uploadImages, deleteUploadFiles } from '../lib/uploads.js';
import { normalizeName } from '../lib/identity.js';
import { registerStudentName, findStudentByNameInClass } from '../lib/studentNames.js';
import { learnerAssignmentDetail } from './studentPortalV2.js';
import { submitRevision, autoGradeAfterSubmit } from '../lib/submissions.js';

const r = Router();
const hash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

async function assignment(db, token, { lock = false } = {}) {
  const row = (await db.query(
    `SELECT a.*,a.current_version_id assigned_version_id,v.content,c.id class_id,c.name class_name,c.workspace_id
       FROM assignments a JOIN assignment_versions v ON v.id=a.current_version_id JOIN classes c ON c.id=a.class_id
      WHERE a.public_token=$1 AND a.status IN ('PUBLISHED','CLOSED') ${lock ? 'FOR UPDATE OF a' : ''}`,
    [token],
  )).rows[0];
  if (!row) throw notFound('PUBLIC_ASSIGNMENT_NOT_FOUND');
  return row;
}

const pastDue = (a) => a.due_at && new Date() > new Date(a.due_at);

async function mappedStudents(db, a, user) {
  if (!user) return [];
  if (user.accountType === 'student') return (await db.query(
    `SELECT s.id,s.full_name FROM students s JOIN class_enrollments e ON e.student_id=s.id AND e.status='active' WHERE s.user_id=$1 AND e.class_id=$2`, [user.id, a.class_id],
  )).rows;
  if (user.accountType === 'parent') return (await db.query(
    `SELECT DISTINCT s.id,s.full_name FROM users u JOIN student_guardians sg ON sg.guardian_id=u.person_id AND sg.status='ACTIVE'
       JOIN students s ON s.id=sg.student_id JOIN class_enrollments e ON e.student_id=s.id AND e.status='active'
      WHERE u.id=$1 AND e.class_id=$2`, [user.id, a.class_id],
  )).rows;
  return [];
}

async function ensureRecipient(db, a, studentId) {
  const enrollment = (await db.query(`SELECT id FROM class_enrollments WHERE class_id=$1 AND student_id=$2 AND status='active'`, [a.class_id, studentId])).rows[0];
  if (!enrollment) throw badRequest('STUDENT_NOT_IN_CLASS');
  await db.query(
    `INSERT INTO assignment_recipients(assignment_id,enrollment_id,assigned_version_id) VALUES($1,$2,$3)
     ON CONFLICT(assignment_id,enrollment_id) DO NOTHING`, [a.id, enrollment.id, a.current_version_id],
  );
  return (await db.query(
    `SELECT s.*,ar.assigned_version_id,ar.enrollment_id FROM assignment_recipients ar JOIN submissions s ON s.recipient_id=ar.id
      WHERE ar.assignment_id=$1 AND ar.enrollment_id=$2 FOR UPDATE OF s`, [a.id, enrollment.id],
  )).rows[0];
}

async function createGuestStudent(db, a, name) {
  // Tên gõ vào trùng (đã chuẩn hóa) với học sinh đang active trong lớp -> dùng lại hồ sơ đó
  // thay vì tạo hồ sơ dự thính mới (kể cả khác chữ hoa/thường, thiếu/thừa dấu).
  const existing = await findStudentByNameInClass(db, { classId: a.class_id, fullName: name });
  if (existing) return { id: existing.id, full_name: existing.full_name, student_code: existing.student_code, is_guest: existing.is_guest, matched_existing: true };
  const code = `DT-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const student = (await db.query(
    `INSERT INTO students(workspace_id,student_code,full_name,is_guest,note) VALUES($1,$2,$3,true,'Học sinh dự thính tạo từ link nộp bài') RETURNING *`,
    [a.workspace_id, code, name],
  )).rows[0];
  await db.query(`INSERT INTO class_enrollments(class_id,student_id,status) VALUES($1,$2,'active')`, [a.class_id, student.id]);
  await registerStudentName(db, { workspaceId: a.workspace_id, classId: a.class_id, studentId: student.id, fullName: name });
  return student;
}

async function accessSubmission(db, token, submissionId, user, accessToken) {
  const a = await assignment(db, token);
  const sub = (await db.query(
    `SELECT s.*,ar.assigned_version_id,ar.enrollment_id,st.full_name student_name
       FROM submissions s JOIN assignment_recipients ar ON ar.id=s.recipient_id JOIN students st ON st.id=s.student_id
      WHERE s.id=$1 AND s.assignment_id=$2`, [submissionId, a.id],
  )).rows[0];
  if (!sub) throw notFound('SUBMISSION_NOT_FOUND');
  if (sub.claimed_by_user_id) {
    if (!user || sub.claimed_by_user_id !== user.id) throw forbidden('SUBMISSION_LOGIN_REQUIRED', 'Bài này đã được khóa cho một tài khoản. Hãy đăng nhập bằng đúng tài khoản để nộp lại.');
  } else if (!accessToken || !sub.guest_access_hash || !crypto.timingSafeEqual(Buffer.from(hash(accessToken)), Buffer.from(sub.guest_access_hash))) {
    throw forbidden('SUBMISSION_ACCESS_DENIED');
  }
  return { a, sub };
}

r.get('/:token', async (req, res) => {
  const a = await assignment({ query }, req.params.token);
  const [students, mapped] = await Promise.all([
    query(`SELECT s.id,s.full_name,s.student_code,s.is_guest,
                  EXISTS(SELECT 1 FROM submissions sub JOIN assignment_recipients ar ON ar.id=sub.recipient_id WHERE ar.assignment_id=$2 AND ar.enrollment_id=e.id AND sub.claimed_by_user_id IS NOT NULL) locked
             FROM class_enrollments e JOIN students s ON s.id=e.student_id WHERE e.class_id=$1 AND e.status='active' ORDER BY s.is_guest,s.full_name`, [a.class_id, a.id]),
    mappedStudents({ query }, a, req.user),
  ]);
  res.json({ assignment: { id: a.id, title: a.title, class_name: a.class_name, due_at: a.due_at, status: a.status }, students: students.rows, mappedStudents: mapped, pastDue: pastDue(a) });
});

// Gợi ý học sinh trong lớp theo tên (search-like, không phân biệt hoa thường/dấu) — hạn chế gõ trùng tên.
r.get('/:token/students/suggest', async (req, res) => {
  const a = await assignment({ query }, req.params.token);
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ students: [] });
  const { rows } = await query(
    `SELECT s.id, s.full_name, s.student_code, s.is_guest,
            (SELECT count(*) FROM student_guardians sg WHERE sg.student_id = s.id AND sg.status = 'ACTIVE') AS guardian_count
       FROM class_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_id = $1 AND e.status = 'active'
        AND (translate(lower(s.full_name),
               'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ',
               'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')
             LIKE '%' || translate(lower($2),
               'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ',
               'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd') || '%'
             OR s.full_name ILIKE '%' || $2 || '%')
      ORDER BY s.is_guest, s.full_name LIMIT 12`,
    [a.class_id, q],
  );
  res.json({ students: rows });
});

r.post('/:token/identity', async (req, res) => {
  const d = validate(z.object({ studentId: z.string().uuid().optional(), name: z.string().trim().min(2).max(120).optional(), accessToken: z.string().min(20).max(200).optional() }).refine((x) => x.studentId || x.name, 'studentId or name required'), req.body);
  const result = await tx(async (db) => {
    const a = await assignment(db, req.params.token, { lock: true });
    if (a.status !== 'PUBLISHED') throw conflict('ASSIGNMENT_CLOSED');
    if (pastDue(a)) throw conflict('DUE_PASSED');
    const student = d.studentId
      ? (await db.query(`SELECT s.* FROM students s JOIN class_enrollments e ON e.student_id=s.id WHERE s.id=$1 AND e.class_id=$2 AND e.status='active'`, [d.studentId, a.class_id])).rows[0]
      : await createGuestStudent(db, a, d.name);
    if (!student) throw badRequest('STUDENT_NOT_IN_CLASS');
    const sub = await ensureRecipient(db, a, student.id);
    let accessToken = null;
    if (sub.claimed_by_user_id) {
      if (!req.user || sub.claimed_by_user_id !== req.user.id) throw forbidden('SUBMISSION_LOGIN_REQUIRED');
    } else if (sub.guest_access_hash) {
      if (!d.accessToken || !crypto.timingSafeEqual(Buffer.from(hash(d.accessToken)), Buffer.from(sub.guest_access_hash))) throw forbidden('SUBMISSION_LOGIN_REQUIRED');
      accessToken = d.accessToken;
    } else {
      accessToken = crypto.randomBytes(32).toString('base64url');
      await db.query(`UPDATE submissions SET guest_access_hash=$2 WHERE id=$1`, [sub.id, hash(accessToken)]);
    }
    // Khi tên gõ vào tự khớp hồ sơ có sẵn: nếu bài chưa bị khóa cho tài khoản nào thì cấp access token mới,
    // để user này vào được bài do chính họ nộp trước đó với tên gõ khác (trùng chuẩn hóa).
    let handedOut = false;
    if (student.matched_existing && !sub.claimed_by_user_id && !sub.guest_access_hash) {
      accessToken = crypto.randomBytes(32).toString('base64url');
      await db.query(`UPDATE submissions SET guest_access_hash=$2 WHERE id=$1`, [sub.id, hash(accessToken)]);
      handedOut = true;
    }
    return { a, sub, student, accessToken, matchedExisting: !!student.matched_existing, handedOut };
  });
  const row = { ...result.a, submission_id: result.sub.id, assigned_version_id: result.sub.assigned_version_id, student_name: result.student.full_name };
  res.json({ accessToken: result.accessToken, submissionId: result.sub.id, matchedExisting: result.matchedExisting, detail: await learnerAssignmentDetail({ query }, row) });
});

r.get('/:token/submissions/:id', async (req, res) => {
  const { a, sub } = await accessSubmission({ query }, req.params.token, req.params.id, req.user, req.query.accessToken);
  const st = (await query(`SELECT full_name FROM students WHERE id=$1`, [sub.student_id])).rows[0];
  res.json(await learnerAssignmentDetail({ query }, { ...a, submission_id: sub.id, assigned_version_id: sub.assigned_version_id, student_name: st?.full_name }));
});

r.post('/:token/submissions/:id/files', uploadImages.array('images', 10), async (req, res) => {
  const accessToken = req.body?.accessToken;
  const { a, sub } = await accessSubmission({ query }, req.params.token, req.params.id, req.user, accessToken);
  if (a.status !== 'PUBLISHED' || pastDue(a)) throw conflict('DUE_PASSED');
  if (!req.files?.length) throw badRequest('FILE_REQUIRED');
  const files = await saveFileAssets(req.files, { workspaceId: a.workspace_id, userId: req.user?.id || null });
  await query(`UPDATE file_assets SET public_submission_id=$2 WHERE id=ANY($1::uuid[])`, [files.map((f) => f.file_id), sub.id]);
  res.status(201).json(files.map((f) => ({ id: f.file_id, url: f.url, name: f.name, mime: f.mime })));
});

r.post('/:token/submissions/:id/submit', async (req, res) => {
  const d = validate(z.object({ accessToken: z.string().max(200).nullish(), answers: z.array(z.object({ questionId: z.string().uuid(), content: z.any() })).max(200).default([]), fileIds: z.array(z.string().uuid()).max(20).default([]) }), req.body);
  await accessSubmission({ query }, req.params.token, req.params.id, req.user, d.accessToken);
  const out = await tx((db) => submitRevision(db, { submissionId: req.params.id, user: req.user || null, answers: d.answers, fileIds: d.fileIds, publicAccess: true, replacePrevious: true }));
  autoGradeAfterSubmit({ query }, { submissionId: req.params.id, user: req.user || null, locale: req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi' });
  if (out.obsoleteFiles?.length) await deleteUploadFiles(out.obsoleteFiles);
  const { obsoleteFiles, ...response } = out;
  res.status(201).json(response);
});

export default r;
