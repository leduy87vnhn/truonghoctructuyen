import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { badRequest, conflict, forbidden, notFound, validate } from '../lib/http.js';
import { classScope, getAccessibleClass } from '../lib/access.js';
import { audit, randomCode, round2 } from '../lib/util.js';
import { uploadSheet } from '../lib/uploads.js';
import { ExcelJS, guardianTemplateBuffer, parseGuardianSheet, parseStudentSheet, studentTemplateBuffer } from '../lib/sheets.js';
import { enrollmentAverages, ensureClassContext, notifyLearners, syncClassChat } from '../lib/learning.js';
import { findStudentByNameInClass, registerStudentName } from '../lib/studentNames.js';
import { accountForLink, checkLookupRate, findParentAccount, linkGuardianToStudent, upsertGuardianPerson } from '../lib/guardians.js';
import { normalizePhone } from '../lib/identity.js';
import { createNotification } from '../lib/notifyChannels.js';
import { normalizeGrade, resolveSubject } from '../lib/subjects.js';

const router = Router();

// ================= LỚP HỌC =================

router.get('/', async (req, res) => {
  const includeArchived = req.query.archived === '1';
  const mine = req.query.mine === '1';
  // Placeholder động theo nhánh: admin hệ thống không lọc theo workspace ($1)
  // nên nếu giữ cố định sẽ gây lỗi "could not determine data type of parameter $1".
  const isAdmin = !!req.user.isSystemAdmin;
  const pUser = isAdmin ? '$1' : '$2';
  const pArchived = isAdmin ? '$2' : '$3';
  const params = isAdmin
    ? [req.user.id, includeArchived]
    : [req.ws.id, req.user.id, includeArchived];
  const { rows } = await query(
    `SELECT c.*,
            (SELECT count(*) FROM class_enrollments e WHERE e.class_id = c.id AND e.status = 'active') AS student_count,
            (SELECT count(*) FROM assignments a WHERE a.class_id = c.id AND a.status = 'active') AS active_assignments,
            (SELECT count(*) FROM submissions s JOIN assignments a ON a.id = s.assignment_id
              WHERE a.class_id = c.id AND s.status IN ('submitted','ai_suggested')) AS pending_grading,
            (SELECT json_agg(json_build_object('user_id', u.id, 'full_name', u.full_name, 'role', ct.role))
               FROM class_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.class_id = c.id) AS teachers,
            EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.class_id = c.id AND ct.user_id = ${pUser}) AS is_teacher
       FROM classes c
       JOIN workspaces w ON w.id = c.workspace_id
      WHERE ${isAdmin
        // Quản trị hệ thống: thấy mọi lớp của mọi không gian (yêu cầu "quản lý được mọi lớp").
        // JOIN workspaces chỉ để phục vụ ORDER BY/lọc nếu cần về sau.
        ? `TRUE AND (${pArchived}::boolean OR NOT c.archived)`
        : `c.workspace_id = $1 AND (${pArchived}::boolean OR NOT c.archived)
           AND ${mine ? `EXISTS (SELECT 1 FROM class_teachers ct2 WHERE ct2.class_id = c.id AND ct2.user_id = ${pUser})` : classScope(req, 'c', pUser)}`}
      ORDER BY c.archived, c.created_at DESC`,
    params,
  );
  res.json(rows);
});

const classSchema = z.object({
  name: z.string().trim().min(1).max(100),
  schoolMode: z.enum(['INDEPENDENT','UNLINKED','LINKED']).optional(),
  schoolId: z.string().uuid().nullish(),
  schoolName: z.string().trim().max(250).nullish(),
  academicYearId: z.string().uuid().nullish(),
  classCode: z.string().trim().max(100).nullish(),
  subject: z.string().trim().max(100).nullish(),
  subjectId: z.string().uuid().nullish(),
  gradeLevel: z.string().trim().max(50).nullish(),
  schoolYear: z.string().trim().max(20).nullish(),
  description: z.string().trim().max(1000).nullish(),
  color: z.string().trim().max(20).nullish(),
});

async function uniqueJoinCode(db) {
  for (let i = 0; i < 10; i++) {
    const code = randomCode(6);
    const { rows } = await db.query('SELECT 1 FROM classes WHERE join_code = $1', [code]);
    if (!rows[0]) return code;
  }
  throw new Error('Cannot generate join code');
}

router.post('/', requirePerm('class.create'), async (req, res) => {
  const d = validate(classSchema, req.body);
  const cls = await tx(async (c) => {
    const mode = d.schoolMode || (d.schoolId ? 'LINKED' : d.schoolName ? 'UNLINKED' : 'INDEPENDENT');
    if (mode === 'LINKED' && !d.schoolId) throw badRequest('SCHOOL_REQUIRED');
    if (mode === 'UNLINKED' && !d.schoolName) throw badRequest('SCHOOL_NAME_REQUIRED');
    if (d.academicYearId) {
      const year = await c.query(`SELECT 1 FROM academic_years WHERE id=$1 AND (workspace_id=$2 OR school_id=$3)`, [d.academicYearId,req.ws.id,d.schoolId||null]);
      if (!year.rows[0]) throw badRequest('YEAR_SCOPE_MISMATCH');
    }
    const classCode = d.classCode || d.name;
    const gradeLevel = normalizeGrade(d.gradeLevel);
    const subject = await resolveSubject(c, { subjectId: d.subjectId, subject: d.subject, gradeLevel, required: true });
    const { rows } = await c.query(
      `INSERT INTO classes(workspace_id,name,subject,grade_level,school_year,description,color,join_code,created_by,
        school_id,school_name_snapshot,school_link_status,academic_year_id,class_code_norm,subject_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,upper(trim($14)),$15) RETURNING *`,
      [req.ws.id,d.name,subject.name,gradeLevel,d.schoolYear??null,d.description??null,d.color??null,await uniqueJoinCode(c),req.user.id,
       mode==='LINKED'?d.schoolId:null,mode==='UNLINKED'?d.schoolName:null,mode,d.academicYearId||null,classCode,subject.id],
    );
    // Trong không gian cá nhân hoặc khi người tạo là giáo viên: tự gán làm GV chủ nhiệm lớp
    if (req.ws.type === 'personal' || req.ws.role_key === 'teacher' || req.body.assignSelf !== false) {
      await c.query(`INSERT INTO class_teachers(class_id, user_id, role) VALUES ($1,$2,'main')`, [rows[0].id, req.user.id]);
    }
    // Gắn năm học hiện hành (do quản trị viên tạo), tạo lớp bộ môn chính và phòng chat của lớp.
    const context = await ensureClassContext(c, rows[0].id, req.user.id);
    await syncClassChat(c, rows[0].id);
    return context?.cls || rows[0];
  });
  res.status(201).json(cls);
});

router.get('/:id', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const [teachers, counts, upcoming] = await Promise.all([
    query(
      `SELECT u.id AS user_id, u.full_name, u.email, ct.role FROM class_teachers ct JOIN users u ON u.id = ct.user_id
        WHERE ct.class_id = $1 ORDER BY ct.role DESC, u.full_name`,
      [cls.id],
    ),
    query(
      `SELECT (SELECT count(*) FROM class_enrollments WHERE class_id = $1 AND status = 'active') AS student_count,
              (SELECT count(*) FROM assignments WHERE class_id = $1) AS assignment_count,
              (SELECT count(*) FROM submissions s JOIN assignments a ON a.id = s.assignment_id
                WHERE a.class_id = $1 AND s.status IN ('submitted','ai_suggested')) AS pending_grading,
              (SELECT round(100.0 * count(*) FILTER (WHERE status IN ('present','late')) / NULLIF(count(*),0), 1)
                 FROM attendance_records WHERE class_id = $1) AS attendance_rate`,
      [cls.id],
    ),
    query(
      `SELECT a.id, a.title, a.due_at, a.mode,
              (SELECT count(*) FROM submissions s WHERE s.assignment_id = a.id AND s.status <> 'in_progress') AS submitted_count
         FROM assignments a WHERE a.class_id = $1 AND a.status = 'active'
        ORDER BY a.due_at NULLS LAST LIMIT 5`,
      [cls.id],
    ),
  ]);
  res.json({
    ...cls,
    teachers: teachers.rows,
    ...counts.rows[0],
    upcoming_assignments: upcoming.rows,
    can_manage: cls.is_teacher || req.can('class.manage_all'),
  });
});

router.patch('/:id', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(classSchema.partial().extend({ archived: z.boolean().optional() }), req.body);
  const row = await tx(async (c) => {
    const gradeLevel = d.gradeLevel !== undefined ? normalizeGrade(d.gradeLevel) : cls.grade_level;
    // Đổi môn hoặc khối: môn phải thuộc danh mục và có trong chương trình của khối
    const subject = (d.subject !== undefined || d.subjectId !== undefined || d.gradeLevel !== undefined)
      ? await resolveSubject(c, { subjectId: d.subjectId ?? (d.subject === undefined ? cls.subject_id : null), subject: d.subject ?? cls.subject, gradeLevel, required: true })
      : null;
    const { rows } = await c.query(
      `UPDATE classes SET name = COALESCE($2,name), subject = COALESCE($3,subject), grade_level = COALESCE($4,grade_level),
              school_year = COALESCE($5,school_year), description = COALESCE($6,description), color = COALESCE($7,color),
              archived = COALESCE($8,archived), status=CASE WHEN COALESCE($8,archived) THEN 'ARCHIVED' ELSE status END,
              subject_id = COALESCE($9,subject_id), row_version=row_version+1,updated_at=now()
        WHERE id = $1 RETURNING *`,
      [cls.id, d.name ?? null, subject?.name ?? null, d.gradeLevel !== undefined ? gradeLevel : null, d.schoolYear ?? null, d.description ?? null, d.color ?? null, d.archived ?? null, subject?.id ?? null],
    );
    // Lớp bộ môn chính đi theo môn của lớp (nếu không trùng với một lớp bộ môn khác)
    if (subject) {
      await c.query(
        `UPDATE subject_classes sc SET subject_id = $2, updated_at = now(), row_version = row_version + 1
          WHERE sc.physical_class_id = $1 AND sc.group_code = 'MAIN' AND sc.subject_id <> $2
            AND NOT EXISTS (SELECT 1 FROM subject_classes x WHERE x.physical_class_id = $1 AND x.subject_id = $2 AND x.group_code = 'MAIN')`,
        [cls.id, subject.id],
      );
    }
    return rows[0];
  });
  res.json(row);
});

router.post('/:id/join-code', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const code = await uniqueJoinCode({ query });
  await query('UPDATE classes SET join_code = $2 WHERE id = $1', [cls.id, code]);
  res.json({ join_code: code });
});

router.delete('/:id', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  await query(`UPDATE classes SET archived=true,status='ARCHIVED',row_version=row_version+1,updated_at=now() WHERE id=$1`,[cls.id]);
  await audit(null,{workspaceId:req.ws.id,userId:req.user.id,action:'class.archive',entity:'class',entityId:cls.id,data:{name:cls.name}});
  res.json({ archived:true });
});

router.get('/:id/subjects', async (req,res)=>{
  const cls=await getAccessibleClass(req,req.params.id);
  const {rows}=await query(`SELECT sc.id,sc.group_code,sc.status,sc.row_version,s.id AS subject_id,s.code,s.name
    FROM subject_classes sc JOIN subjects s ON s.id=sc.subject_id WHERE sc.physical_class_id=$1 ORDER BY s.name`,[cls.id]);
  res.json(rows);
});

router.post('/:id/subjects', async (req,res)=>{
  const cls=await getAccessibleClass(req,req.params.id,{manage:true});
  const d=validate(z.object({subjectId:z.string().uuid(),groupCode:z.string().trim().max(30).default('MAIN')}),req.body);
  const {rows}=await query(`INSERT INTO subject_classes(physical_class_id,subject_id,group_code,created_by) VALUES($1,$2,upper($3),$4) RETURNING *`,[cls.id,d.subjectId,d.groupCode,req.user.id]);
  res.status(201).json(rows[0]);
});

router.post('/:id/join-requests',async(req,res)=>{
  const cls=(await query(`SELECT id FROM classes WHERE id=$1 AND workspace_id=$2 AND status='ACTIVE'`,[req.params.id,req.ws.id])).rows[0];
  if(!cls)throw notFound('CLASS_NOT_FOUND');
  const d=validate(z.object({role:z.enum(['MAIN_TEACHER','SUBJECT_TEACHER','ASSISTANT']),subjectClassId:z.string().uuid().nullish()}),req.body);
  if(d.role==='SUBJECT_TEACHER'&&!d.subjectClassId)throw badRequest('SUBJECT_CLASS_REQUIRED');
  const {rows}=await query(`INSERT INTO class_join_requests(physical_class_id,subject_class_id,requester_id,requested_role) VALUES($1,$2,$3,$4) RETURNING *`,[cls.id,d.subjectClassId||null,req.user.id,d.role]);
  res.status(201).json(rows[0]);
});

router.get('/:id/join-requests',async(req,res)=>{
  const cls=await getAccessibleClass(req,req.params.id,{manage:true});
  const status=String(req.query.status||'PENDING');
  const {rows}=await query(`SELECT r.*,u.full_name,u.email,s.name subject_name
    FROM class_join_requests r JOIN users u ON u.id=r.requester_id
    LEFT JOIN subject_classes sc ON sc.id=r.subject_class_id LEFT JOIN subjects s ON s.id=sc.subject_id
    WHERE r.physical_class_id=$1 AND ($2='' OR r.status=$2) ORDER BY r.created_at`,[cls.id,status]);
  res.json(rows);
});

router.post('/join-requests/:requestId/decision',requirePerm('class.manage_all'),async(req,res)=>{
  const d=validate(z.object({decision:z.enum(['approve','reject']),reason:z.string().trim().max(1000).default(''),version:z.number().int().positive()}),req.body);
  const out=await tx(async(c)=>{const jr=(await c.query(`SELECT r.*,cl.workspace_id FROM class_join_requests r JOIN classes cl ON cl.id=r.physical_class_id WHERE r.id=$1 FOR UPDATE`,[req.params.requestId])).rows[0];
    if(!jr||jr.workspace_id!==req.ws.id)throw notFound('JOIN_REQUEST_NOT_FOUND');if(jr.status!=='PENDING'||Number(jr.row_version)!==d.version)throw conflict('JOIN_REQUEST_STATE_INVALID');
    if(d.decision==='approve'){if(jr.subject_class_id){const person=(await c.query(`SELECT person_id FROM users WHERE id=$1`,[jr.requester_id])).rows[0];await c.query(`INSERT INTO subject_teacher_assignments(subject_class_id,teacher_id,role) VALUES($1,$2,$3)`,[jr.subject_class_id,person.person_id,jr.requested_role==='ASSISTANT'?'ASSISTANT':'SUBJECT_TEACHER']);}else await c.query(`INSERT INTO class_teachers(class_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(class_id,user_id) DO UPDATE SET role=excluded.role`,[jr.physical_class_id,jr.requester_id,jr.requested_role==='ASSISTANT'?'assistant':'main']);}
    return(await c.query(`UPDATE class_join_requests SET status=$2,reason=$3,decided_by=$4,decided_at=now(),row_version=row_version+1 WHERE id=$1 RETURNING *`,[jr.id,d.decision==='approve'?'APPROVED':'REJECTED',d.reason||null,req.user.id])).rows[0];});res.json(out);
});

router.post('/transfers',requirePerm('student.manage'),async(req,res)=>{
  const d=validate(z.object({enrollmentId:z.string().uuid(),targetClassId:z.string().uuid(),effectiveOn:z.string().date(),reason:z.string().trim().max(1000).default('')}),req.body);
  await getAccessibleClass(req,d.targetClassId,{manage:true});const source=(await query(`SELECT c.id FROM class_enrollments e JOIN classes c ON c.id=e.class_id WHERE e.id=$1 AND c.workspace_id=$2 AND e.status='active'`,[d.enrollmentId,req.ws.id])).rows[0];if(!source)throw notFound('ENROLLMENT_NOT_FOUND');await getAccessibleClass(req,source.id,{manage:true});
  const {rows}=await query(`INSERT INTO class_transfer_requests(source_enrollment_id,target_class_id,effective_on,requested_by,reason) VALUES($1,$2,$3,$4,$5) RETURNING *`,[d.enrollmentId,d.targetClassId,d.effectiveOn,req.user.id,d.reason||null]);res.status(201).json(rows[0]);
});

router.get('/transfers/queue',requirePerm('student.manage'),async(req,res)=>{
  const status=String(req.query.status||'PENDING');
  const {rows}=await query(`SELECT tr.*,s.full_name student_name,s.student_code,src.name source_class_name,dst.name target_class_name
    FROM class_transfer_requests tr JOIN class_enrollments e ON e.id=tr.source_enrollment_id
    JOIN students s ON s.id=e.student_id JOIN classes src ON src.id=e.class_id JOIN classes dst ON dst.id=tr.target_class_id
    WHERE src.workspace_id=$1 AND dst.workspace_id=$1 AND ($2='' OR tr.status=$2) ORDER BY tr.created_at`,[req.ws.id,status]);
  res.json(rows);
});

router.post('/transfers/:requestId/approve',requirePerm('student.manage'),async(req,res)=>{
  const d=validate(z.object({version:z.number().int().positive()}),req.body);const result=await tx(async(c)=>{const tr=(await c.query(`SELECT tr.*,e.student_id,e.class_id source_class_id,src.workspace_id FROM class_transfer_requests tr JOIN class_enrollments e ON e.id=tr.source_enrollment_id JOIN classes src ON src.id=e.class_id WHERE tr.id=$1 FOR UPDATE`,[req.params.requestId])).rows[0];
    if(!tr||tr.workspace_id!==req.ws.id)throw notFound('TRANSFER_NOT_FOUND');if(tr.status!=='PENDING'||Number(tr.row_version)!==d.version)throw conflict('TRANSFER_STATE_INVALID');
    await getAccessibleClass(req,tr.source_class_id,{manage:true,db:c});await getAccessibleClass(req,tr.target_class_id,{manage:true,db:c});
    await c.query(`UPDATE class_enrollments SET status='transferred',ended_on=$2,row_version=row_version+1,updated_at=now() WHERE id=$1`,[tr.source_enrollment_id,tr.effective_on]);
    const enrollment=(await c.query(`INSERT INTO class_enrollments(class_id,student_id,started_on) VALUES($1,$2,$3) RETURNING *`,[tr.target_class_id,tr.student_id,tr.effective_on])).rows[0];
    await c.query(`UPDATE class_transfer_requests SET status='APPROVED',approved_by=$2,decided_at=now(),row_version=row_version+1 WHERE id=$1`,[tr.id,req.user.id]);return enrollment;});res.json(result);
});

router.post('/:id/rollover',requirePerm('class.create'),async(req,res)=>{
  const source=await getAccessibleClass(req,req.params.id,{manage:true});const d=validate(z.object({targetYearId:z.string().uuid(),code:z.string().trim().min(1).max(100),name:z.string().trim().min(1).max(100),selectedStudentIds:z.array(z.string().uuid()).max(1000),idempotencyKey:z.string().min(8).max(200)}),req.body);
  const target=await tx(async(c)=>{const prior=await c.query(`SELECT cl.* FROM class_clone_batches b JOIN classes cl ON cl.id=b.target_class_id WHERE b.actor_user_id=$1 AND b.idempotency_key=$2`,[req.user.id,d.idempotencyKey]);if(prior.rows[0])return prior.rows[0];
    const year=(await c.query(`SELECT * FROM academic_years WHERE id=$1 AND (workspace_id=$2 OR school_id=$3)`,[d.targetYearId,req.ws.id,source.school_id])).rows[0];if(!year)throw badRequest('YEAR_SCOPE_MISMATCH');
    const cl=(await c.query(`INSERT INTO classes(workspace_id,name,grade_level,description,color,join_code,created_by,school_id,school_name_snapshot,school_link_status,academic_year_id,class_code_norm,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,upper(trim($12)),'ACTIVE') RETURNING *`,[req.ws.id,d.name,source.grade_level,source.description,source.color,await uniqueJoinCode(c),req.user.id,source.school_id,source.school_name_snapshot,source.school_link_status,d.targetYearId,d.code])).rows[0];
    const batch=(await c.query(`INSERT INTO class_clone_batches(source_class_id,target_class_id,actor_user_id,source_roster_version,idempotency_key) VALUES($1,$2,$3,$4,$5) RETURNING id`,[source.id,cl.id,req.user.id,source.row_version,d.idempotencyKey])).rows[0];
    for(const sid of [...new Set(d.selectedStudentIds)]){const ok=(await c.query(`SELECT 1 FROM class_enrollments WHERE class_id=$1 AND student_id=$2 AND status='active'`,[source.id,sid])).rows[0];if(!ok)throw conflict('ROSTER_STALE');await c.query(`INSERT INTO class_enrollments(class_id,student_id) VALUES($1,$2)`,[cl.id,sid]);await c.query(`INSERT INTO class_clone_items(batch_id,student_id,action) VALUES($1,$2,'KEEP')`,[batch.id,sid]);}
    await c.query(`INSERT INTO class_teachers(class_id,user_id,role) VALUES($1,$2,'main')`,[cl.id,req.user.id]);return cl;});res.status(201).json(target);
});

// ----- Phân công giáo viên -----
router.post('/:id/teachers', requirePerm('class.manage_all'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(z.object({ userId: z.string().uuid(), role: z.enum(['main', 'assistant']).default('main') }), req.body);
  const m = await query(
    `SELECT 1 FROM workspace_members m JOIN roles r ON r.id = m.role_id
      WHERE m.workspace_id = $1 AND m.user_id = $2 AND m.status = 'active' AND r.key NOT IN ('student','parent')`,
    [req.ws.id, d.userId],
  );
  if (!m.rows[0]) throw badRequest('NOT_STAFF_MEMBER');
  await query(
    `INSERT INTO class_teachers(class_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT (class_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
    [cls.id, d.userId, d.role],
  );
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: 'class.assign_teacher', entity: 'class', entityId: cls.id, data: d });
  res.json({ ok: true });
});

router.delete('/:id/teachers/:userId', requirePerm('class.manage_all'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  await query('DELETE FROM class_teachers WHERE class_id = $1 AND user_id = $2', [cls.id, req.params.userId]);
  res.json({ ok: true });
});

// ================= HỌC SINH =================

router.get('/:id/students', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const { rows } = await query(
    `SELECT s.*, (s.user_id IS NOT NULL) AS has_account, e.enrolled_at, e.id AS enrollment_id,
            (SELECT u.full_name FROM users u WHERE u.id = s.user_id) AS account_name,
            (SELECT json_build_object('id', lr.id, 'account_name', u.full_name, 'created_at', lr.created_at)
               FROM account_link_requests lr JOIN users u ON u.id = lr.requester_id
              WHERE lr.target_person_id = s.person_id AND lr.status = 'PENDING' AND lr.initiated_by = 'STAFF'
              ORDER BY lr.created_at DESC LIMIT 1) AS pending_link,
            (SELECT round(sum(g.score / gi.max_score * 10 * gi.weight) / NULLIF(sum(gi.weight),0), 2)
               FROM grades g JOIN grade_items gi ON gi.id = g.grade_item_id
              WHERE gi.class_id = $1 AND g.student_id = s.id AND g.score IS NOT NULL) AS average,
            (SELECT count(*) FROM attendance_records ar WHERE ar.class_id = $1 AND ar.student_id = s.id AND ar.status = 'absent') AS absent_count
       FROM class_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_id = $1 AND e.status = 'active'
      ORDER BY s.full_name`,
    [cls.id],
  );
  // Điểm TB theo bảng điểm v2 (điểm các bài giáo viên đã chấm), ưu tiên hơn sổ điểm cũ
  const avgs = await enrollmentAverages({ query }, { classId: cls.id });
  for (const r of rows) {
    const v2 = avgs.get(r.enrollment_id);
    if (v2?.average != null) r.average = v2.average;
  }
  res.json(rows);
});

const studentSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  studentCode: z.string().trim().max(30).nullish(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal('')),
  gender: z.enum(['male', 'female', 'other']).nullish().or(z.literal('')),
  guardianName: z.string().trim().max(120).nullish(),
  guardianPhone: z.string().trim().max(30).nullish(),
  guardianEmail: z.string().trim().email().nullish().or(z.literal('')),
  note: z.string().trim().max(500).nullish(),
});

async function nextStudentCode(db, wsId) {
  const { rows } = await db.query(
    `SELECT COALESCE(max(substring(student_code from '^HS(\\d+)$')::int), 0) + 1 AS n FROM students WHERE workspace_id = $1`,
    [wsId],
  );
  return `HS${String(rows[0].n).padStart(3, '0')}`;
}

/** Tạo (hoặc lấy lại theo mã) học sinh và ghi danh vào lớp. */
async function upsertAndEnroll(db, wsId, classId, s) {
  // Tên trùng (đã chuẩn hóa: bỏ dấu/gộp khoảng trắng/viết thường) với học sinh đang active trong
  // lớp -> tự tính vào hồ sơ đó theo thứ tự ưu tiên, không tạo hồ sơ mới (khớp với hành vi luồng
  // join mã lớp / nộp bài QR). Kiểm tra này đi trước vì hồ sơ match có thể là hồ sơ guest chưa có mã HS.
  const match = await findStudentByNameInClass(db, { classId, fullName: s.full_name });
  if (match) {
    await db.query(
      `INSERT INTO class_enrollments(class_id, student_id) VALUES ($1,$2)
       ON CONFLICT (class_id, student_id) WHERE status = 'active' DO UPDATE SET updated_at = now()`,
      [classId, match.id],
    );
    await registerStudentName(db, { workspaceId: wsId, classId, studentId: match.id, fullName: s.full_name });
    await db.query(`UPDATE classes SET row_version=row_version+1,updated_at=now() WHERE id=$1`, [classId]);
    return { studentId: match.id, created: false, merged: true };
  }
  const code = s.student_code || (await nextStudentCode(db, wsId));
  const existing = await db.query('SELECT id FROM students WHERE workspace_id = $1 AND student_code = $2', [wsId, code]);
  let studentId;
  let created = false;
  if (existing.rows[0]) {
    studentId = existing.rows[0].id;
  } else {
    const person = await db.query(
      `INSERT INTO persons(full_name,birth_date,origin_workspace_id) VALUES($1,$2,$3) RETURNING id`,
      [s.full_name, s.dob || null, wsId],
    );
    const { rows } = await db.query(
      `INSERT INTO students(workspace_id, person_id, student_code, full_name, dob, gender, guardian_name, guardian_phone, guardian_email, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [wsId, person.rows[0].id, code, s.full_name, s.dob || null, s.gender || null, s.guardian_name || null, s.guardian_phone || null, s.guardian_email || null, s.note || null],
    );
    studentId = rows[0].id;
    created = true;
  }
  await db.query(
    `INSERT INTO class_enrollments(class_id, student_id) VALUES ($1,$2)
     ON CONFLICT (class_id, student_id) WHERE status = 'active' DO UPDATE SET updated_at = now()`,
    [classId, studentId],
  );
  await registerStudentName(db, { workspaceId: wsId, classId, studentId, fullName: s.full_name });
  await db.query(`UPDATE classes SET row_version=row_version+1,updated_at=now() WHERE id=$1`,[classId]);
  return { studentId, created };
}

router.post('/:id/students', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(studentSchema, req.body);
  const r = await tx((c) =>
    upsertAndEnroll(c, req.ws.id, cls.id, {
      full_name: d.fullName,
      student_code: d.studentCode || null,
      dob: d.dob || null,
      gender: d.gender || null,
      guardian_name: d.guardianName,
      guardian_phone: d.guardianPhone,
      guardian_email: d.guardianEmail || null,
      note: d.note,
    }),
  );
  res.status(201).json(r);
});

router.patch('/:id/students/:studentId', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(studentSchema.partial(), req.body);
  const enrolled = await query('SELECT 1 FROM class_enrollments WHERE class_id = $1 AND student_id = $2', [cls.id, req.params.studentId]);
  if (!enrolled.rows[0]) throw notFound('STUDENT_NOT_FOUND');
  const { rows } = await query(
    `UPDATE students SET full_name = COALESCE($2, full_name), student_code = COALESCE($3, student_code),
            dob = CASE WHEN $4::boolean THEN $5::date ELSE dob END,
            gender = CASE WHEN $6::boolean THEN $7 ELSE gender END,
            guardian_name = COALESCE($8, guardian_name), guardian_phone = COALESCE($9, guardian_phone),
            guardian_email = COALESCE($10, guardian_email), note = COALESCE($11, note)
      WHERE id = $1 AND workspace_id = $12 RETURNING *`,
    [
      req.params.studentId, d.fullName ?? null, d.studentCode || null,
      d.dob !== undefined, d.dob || null, d.gender !== undefined, d.gender || null,
      d.guardianName ?? null, d.guardianPhone ?? null, d.guardianEmail || null, d.note ?? null, req.ws.id,
    ],
  );
  if (rows[0] && (d.fullName !== undefined || d.dob !== undefined)) {
    await query(`UPDATE persons SET full_name=COALESCE($2,full_name),birth_date=CASE WHEN $3::boolean THEN $4::date ELSE birth_date END,row_version=row_version+1,updated_at=now() WHERE id=$1`,
      [rows[0].person_id,d.fullName??null,d.dob!==undefined,d.dob||null]);
  }
  res.json(rows[0]);
});

router.delete('/:id/students/:studentId', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  await query(`UPDATE class_enrollments SET status='left',ended_on=CURRENT_DATE,row_version=row_version+1,updated_at=now() WHERE class_id=$1 AND student_id=$2 AND status='active'`, [cls.id, req.params.studentId]);
  res.json({ ok: true });
});

router.get('/:id/students-template', async (req, res) => {
  await getAccessibleClass(req, req.params.id);
  const buf = await studentTemplateBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="mau-danh-sach-hoc-sinh.xlsx"');
  res.send(Buffer.from(buf));
});

router.post('/:id/students/import', requirePerm('student.manage'), uploadSheet.single('file'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  if (!req.file) throw badRequest('FILE_REQUIRED');
  const { rows, error } = await parseStudentSheet(req.file);
  if (error) throw badRequest(error, 'Header row with "Họ tên" column not found');
  if (!rows.length) throw badRequest('NO_ROWS');
  if (rows.length > 1000) throw badRequest('TOO_MANY_ROWS');
  const preview = await tx(async(c)=>{
    const normalized=[];
    for(let i=0;i<rows.length;i++){
      const r=rows[i]; const errors=[];
      if(!r.full_name) errors.push('FULL_NAME_REQUIRED');
      const matched=r.student_code?(await c.query(`SELECT id,person_id,full_name FROM students WHERE workspace_id=$1 AND student_code=$2`,[req.ws.id,r.student_code])).rows[0]:null;
      const resolution=errors.length?'INVALID':matched?'MATCH':'NEW'; normalized.push({rowNo:i+1,data:r,errors,resolution,matched});
    }
    const hash=crypto.createHash('sha256').update(JSON.stringify({classId:cls.id,version:cls.row_version,rows:normalized.map(x=>x.data)})).digest('hex');
    const batch=(await c.query(`INSERT INTO class_import_batches(physical_class_id,created_by,preview_hash,base_version,idempotency_key) VALUES($1,$2,$3,$4,$5) RETURNING *`,[cls.id,req.user.id,hash,cls.row_version,req.headers['idempotency-key']||null])).rows[0];
    for(const x of normalized)await c.query(`INSERT INTO class_import_rows(batch_id,row_no,normalized_data,resolution,matched_person_id,errors) VALUES($1,$2,$3,$4,$5,$6)`,[batch.id,x.rowNo,JSON.stringify(x.data),x.resolution,x.matched?.person_id||null,JSON.stringify(x.errors)]);
    return {batchId:batch.id,previewHash:hash,classVersion:Number(cls.row_version),total:rows.length,rows:normalized.map(x=>({rowNo:x.rowNo,...x.data,resolution:x.resolution,errors:x.errors,matchedName:x.matched?.full_name}))};
  });
  res.status(201).json(preview);
});

router.post('/:id/students/imports/:batchId/commit',requirePerm('student.manage'),async(req,res)=>{
  const cls=await getAccessibleClass(req,req.params.id,{manage:true});const d=validate(z.object({previewHash:z.string().length(64)}),req.body);
  const result=await tx(async(c)=>{const batch=(await c.query(`SELECT * FROM class_import_batches WHERE id=$1 AND physical_class_id=$2 AND created_by=$3 FOR UPDATE`,[req.params.batchId,cls.id,req.user.id])).rows[0];
    if(!batch||batch.status!=='PREVIEW'||batch.expires_at<new Date())throw conflict('IMPORT_PREVIEW_INVALID');if(batch.preview_hash!==d.previewHash||Number(batch.base_version)!==Number(cls.row_version))throw conflict('ROSTER_STALE');
    const staged=(await c.query(`SELECT * FROM class_import_rows WHERE batch_id=$1 ORDER BY row_no`,[batch.id])).rows;if(staged.some(x=>x.resolution==='INVALID'||x.resolution==='CONFLICT'))throw conflict('IMPORT_CONFLICT');
    let created=0;for(const row of staged){const x=await upsertAndEnroll(c,req.ws.id,cls.id,row.normalized_data);if(x.created)created++;}
    await c.query(`UPDATE class_import_batches SET status='COMMITTED',committed_at=now() WHERE id=$1`,[batch.id]);return{total:staged.length,created,enrolled:staged.length};});
  await audit(null,{workspaceId:req.ws.id,userId:req.user.id,action:'student.import.commit',entity:'class_import_batch',entityId:req.params.batchId,data:result});res.json(result);
});

// ================= PHỤ HUYNH CỦA LỚP =================

router.get('/:id/guardians', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const { rows } = await query(
    `SELECT sg.id, sg.status, sg.relationship, sg.source, sg.row_version, sg.created_at, sg.can_view_grades, sg.can_submit, sg.can_notify,
            s.id AS student_id, s.full_name AS student_name, s.student_code,
            p.id AS guardian_person_id, p.full_name AS guardian_name,
            u.id AS account_id, u.full_name AS account_name, (u.id IS NOT NULL) AS has_account,
            (SELECT display_value FROM person_contacts pc WHERE pc.person_id = p.id AND pc.kind = 'phone' AND pc.revoked_at IS NULL ORDER BY pc.created_at LIMIT 1) AS phone,
            (SELECT display_value FROM person_contacts pc WHERE pc.person_id = p.id AND pc.kind = 'email' AND pc.revoked_at IS NULL ORDER BY pc.created_at LIMIT 1) AS email,
            (SELECT lr.id FROM account_link_requests lr WHERE lr.target_person_id = p.id AND lr.status = 'PENDING' ORDER BY lr.created_at DESC LIMIT 1) AS pending_link_id,
            (SELECT pu.full_name FROM account_link_requests lr JOIN users pu ON pu.id = lr.requester_id WHERE lr.target_person_id = p.id AND lr.status = 'PENDING' ORDER BY lr.created_at DESC LIMIT 1) AS pending_account_name,
            ru.full_name AS requested_by_name
       FROM class_enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN student_guardians sg ON sg.student_id = s.id AND sg.status IN ('PENDING','ACTIVE')
       JOIN persons p ON p.id = sg.guardian_id
       LEFT JOIN users u ON u.person_id = p.id
       LEFT JOIN users ru ON ru.id = sg.requested_by
      WHERE e.class_id = $1 AND e.status = 'active'
      ORDER BY (sg.status = 'PENDING') DESC, s.full_name, p.full_name`,
    [cls.id],
  );
  res.json(rows);
});

router.get('/:id/guardians-template', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const { rows } = await query(
    `SELECT s.student_code, s.full_name FROM class_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_id = $1 AND e.status = 'active' ORDER BY s.full_name`,
    [cls.id],
  );
  const buf = await guardianTemplateBuffer(rows);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="mau-danh-sach-phu-huynh.xlsx"');
  res.send(Buffer.from(buf));
});

/** Học sinh của lớp theo mã HS (ưu tiên) hoặc họ tên (khi trùng tên duy nhất). */
async function classStudentLookup(db, classId) {
  const { rows } = await db.query(
    `SELECT s.id, s.student_code, s.full_name FROM class_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_id = $1 AND e.status = 'active'`,
    [classId],
  );
  const byCode = new Map(rows.filter((s) => s.student_code).map((s) => [s.student_code.toUpperCase(), s]));
  const byName = new Map();
  for (const s of rows) {
    const key = s.full_name.trim().toLowerCase();
    byName.set(key, byName.has(key) ? null : s);
  }
  return ({ code, name }) => (code && byCode.get(code.toUpperCase())) || (name && byName.get(name.trim().toLowerCase())) || null;
}

const emailOk = (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

// Nhập danh sách phụ huynh từ Excel/CSV và gán với học sinh của lớp.
//   commit=false (mặc định): chỉ xem trước, báo lỗi từng dòng;  commit=true: ghi vào hệ thống.
router.post('/:id/guardians/import', requirePerm('student.manage'), uploadSheet.single('file'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  if (!req.file) throw badRequest('FILE_REQUIRED');
  const { rows, error } = await parseGuardianSheet(req.file);
  if (error) throw badRequest(error, 'Header row with "Họ tên phụ huynh" and "Mã HS"/"Họ tên học sinh" not found');
  if (!rows.length) throw badRequest('NO_ROWS');
  if (rows.length > 2000) throw badRequest('TOO_MANY_ROWS');
  const commit = String(req.body?.commit || req.query.commit || '') === 'true';
  const result = await tx(async (c) => {
    const findStudent = await classStudentLookup(c, cls.id);
    const preview = rows.map((r, i) => {
      const errors = [];
      const student = findStudent({ code: r.student_code, name: r.student_name });
      if (!r.guardian_name) errors.push('GUARDIAN_NAME_REQUIRED');
      if (!student) errors.push('STUDENT_NOT_IN_CLASS');
      if (r.phone && !normalizePhone(r.phone)) errors.push('PHONE_INVALID');
      if (!emailOk(r.email)) errors.push('EMAIL_INVALID');
      return { rowNo: i + 1, ...r, studentId: student?.id || null, matchedStudent: student?.full_name || null, errors };
    });
    const invalid = preview.filter((x) => x.errors.length).length;
    if (!commit) return { committed: false, total: rows.length, invalid, rows: preview };
    if (invalid) throw badRequest('IMPORT_HAS_ERRORS', 'Fix invalid rows before importing', { rows: preview.filter((x) => x.errors.length) });
    let created = 0;
    let linked = 0;
    for (const x of preview) {
      const g = await upsertGuardianPerson(c, { workspaceId: req.ws.id, fullName: x.guardian_name, phone: x.phone, email: x.email, source: 'import' });
      if (g.created) created += 1;
      const rel = await linkGuardianToStudent(c, {
        workspaceId: req.ws.id, studentId: x.studentId, guardianPersonId: g.personId, relationship: x.relationship,
        status: 'ACTIVE', source: 'IMPORT', requestedBy: req.user.id, approvedBy: req.user.id,
      });
      if (rel) linked += 1;
    }
    await syncClassChat(c, cls.id);
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: 'guardian.import', entity: 'class', entityId: cls.id, data: { total: rows.length, created, linked } });
    return { committed: true, total: rows.length, created, linked };
  });
  res.status(result.committed ? 201 : 200).json(result);
});

const guardianSchema = z.object({
  studentId: z.string().uuid(),
  fullName: z.string().trim().min(1).max(120),
  relationship: z.string().trim().min(2).max(30).default('Phụ huynh'),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().email().max(200).nullish().or(z.literal('')),
});

// Thêm một phụ huynh bằng tay cho một học sinh của lớp.
router.post('/:id/guardians', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(guardianSchema, req.body);
  if (d.phone && !normalizePhone(d.phone)) throw badRequest('PHONE_INVALID');
  const rel = await tx(async (c) => {
    const enrolled = await c.query(`SELECT 1 FROM class_enrollments WHERE class_id = $1 AND student_id = $2 AND status = 'active'`, [cls.id, d.studentId]);
    if (!enrolled.rows[0]) throw notFound('STUDENT_NOT_FOUND');
    const g = await upsertGuardianPerson(c, { workspaceId: req.ws.id, fullName: d.fullName, phone: d.phone, email: d.email || null, source: 'manual' });
    const out = await linkGuardianToStudent(c, {
      workspaceId: req.ws.id, studentId: d.studentId, guardianPersonId: g.personId, relationship: d.relationship,
      status: 'ACTIVE', source: 'MANUAL', requestedBy: req.user.id, approvedBy: req.user.id,
    });
    await syncClassChat(c, cls.id);
    return out;
  });
  res.status(201).json(rel);
});

async function classGuardianRelation(db, classId, relationId) {
  const { rows } = await db.query(
    `SELECT sg.*, s.full_name AS student_name FROM student_guardians sg
       JOIN students s ON s.id = sg.student_id
       JOIN class_enrollments e ON e.student_id = s.id AND e.class_id = $1 AND e.status = 'active'
      WHERE sg.id = $2 FOR UPDATE OF sg`,
    [classId, relationId],
  );
  if (!rows[0]) throw notFound('RELATION_NOT_FOUND');
  return rows[0];
}

// Duyệt / từ chối yêu cầu của phụ huynh vào lớp bằng mã lớp.
router.post('/:id/guardians/:relationId/decision', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(z.object({ decision: z.enum(['approve', 'reject']) }), req.body);
  const rel = await tx(async (c) => {
    const r = await classGuardianRelation(c, cls.id, req.params.relationId);
    if (r.status !== 'PENDING') throw conflict('RELATION_STATE_INVALID');
    const approve = d.decision === 'approve';
    const out = (await c.query(
      `UPDATE student_guardians SET status = $2::text, approved_by = CASE WHEN $2::text = 'ACTIVE' THEN $3::uuid END, approved_at = CASE WHEN $2::text = 'ACTIVE' THEN now() END,
              revoked_at = CASE WHEN $2::text = 'REVOKED' THEN now() END, row_version = row_version + 1, updated_at = now() WHERE id = $1 RETURNING *`,
      [r.id, approve ? 'ACTIVE' : 'REVOKED', req.user.id],
    )).rows[0];
    if (approve) await syncClassChat(c, cls.id);
    if (r.requested_by) {
      await createNotification(c, {
        userId: r.requested_by, workspaceId: req.ws.id, type: 'guardian', link: '/s', category: 'LEARNING',
        title: approve ? `Đã được duyệt làm phụ huynh của ${r.student_name}` : `Yêu cầu làm phụ huynh của ${r.student_name} bị từ chối`, body: `Lớp ${cls.name}`,
      });
    }
    return out;
  });
  res.json(rel);
});

// Giáo viên ghép hồ sơ phụ huynh (đã nhập) với tài khoản phụ huynh đã đăng ký (theo email/SĐT).
// Phụ huynh nhận thông báo và xác nhận thì liên kết mới có hiệu lực.
router.post('/:id/guardians/:relationId/link-account', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(z.object({ contact: z.string().trim().min(3).max(200) }), req.body);
  const out = await tx(async (c) => {
    const r = await classGuardianRelation(c, cls.id, req.params.relationId);
    const linked = await c.query(`SELECT 1 FROM users WHERE person_id = $1`, [r.guardian_id]);
    if (linked.rows[0]) throw conflict('PERSON_ALREADY_LINKED');
    checkLookupRate(req.user.id);
    const account = await accountForLink(c, d.contact, 'parent');
    await c.query(
      `UPDATE account_link_requests SET status = 'CANCELLED', updated_at = now() WHERE target_person_id = $1 AND status = 'PENDING'`,
      [r.guardian_id],
    );
    const lr = (await c.query(
      `INSERT INTO account_link_requests(requester_id, target_person_id, workspace_id, initiated_by, created_by) VALUES ($1,$2,$3,'STAFF',$4) RETURNING *`,
      [account.id, r.guardian_id, req.ws.id, req.user.id],
    )).rows[0];
    const guardian = (await c.query(`SELECT full_name FROM persons WHERE id = $1`, [r.guardian_id])).rows[0];
    await createNotification(c, {
      userId: account.id, workspaceId: req.ws.id, type: 'guardian_link', link: '/s/classes', category: 'LEARNING',
      title: `Xác nhận liên kết phụ huynh của ${r.student_name}`,
      body: `Giáo viên lớp ${cls.name} muốn liên kết tài khoản của bạn với hồ sơ phụ huynh "${guardian?.full_name}". Mở "Lớp của con" để xác nhận.`,
    });
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: 'guardian.link_request', entity: 'person', entityId: r.guardian_id, data: { accountId: account.id, classId: cls.id } });
    return { id: lr.id, status: lr.status, account: { id: account.id, full_name: account.full_name } };
  });
  res.status(201).json(out);
});

/** Học sinh đang học trong lớp (kèm person_id) — để gán tài khoản. */
async function classStudent(db, classId, studentId) {
  const { rows } = await db.query(
    `SELECT s.* FROM class_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_id = $1 AND s.id = $2 AND e.status = 'active' FOR UPDATE OF s`,
    [classId, studentId],
  );
  if (!rows[0]) throw notFound('STUDENT_NOT_IN_CLASS');
  return rows[0];
}

// Trường hợp học sinh CHƯA có hồ sơ phụ huynh (hoặc thêm phụ huynh mới): giáo viên tìm tài khoản phụ huynh thật
// theo email/SĐT → tạo hồ sơ phụ huynh cho học sinh và gửi lời mời; phụ huynh xác nhận thì mới liên kết.
router.post('/:id/students/:studentId/guardians/link-account', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(z.object({
    contact: z.string().trim().min(3).max(200),
    relationship: z.string().trim().max(50).nullish(),
    guardianName: z.string().trim().max(120).nullish(),
  }), req.body);
  checkLookupRate(req.user.id);
  const out = await tx(async (c) => {
    const st = await classStudent(c, cls.id, req.params.studentId);
    const account = await accountForLink(c, d.contact, 'parent');
    const already = await c.query(
      `SELECT 1 FROM student_guardians WHERE student_id = $1 AND guardian_id = $2 AND status IN ('PENDING','ACTIVE')`,
      [st.id, account.person_id],
    );
    if (already.rows[0]) throw conflict('ALREADY_GUARDIAN', 'Tài khoản này đã là phụ huynh của học sinh');
    const pending = await c.query(
      `SELECT 1 FROM account_link_requests lr JOIN student_guardians sg ON sg.guardian_id = lr.target_person_id
        WHERE lr.requester_id = $1 AND lr.status = 'PENDING' AND sg.student_id = $2 AND sg.status IN ('PENDING','ACTIVE')`,
      [account.id, st.id],
    );
    if (pending.rows[0]) throw conflict('LINK_ALREADY_PENDING', 'Đã gửi lời mời cho tài khoản này, đang chờ phụ huynh xác nhận');
    // Hồ sơ phụ huynh mới (chưa có tài khoản) gắn với học sinh; tài khoản chỉ được gắn khi phụ huynh xác nhận.
    const person = (await c.query(`INSERT INTO persons(full_name, origin_workspace_id) VALUES ($1,$2) RETURNING id`, [d.guardianName || account.full_name, req.ws.id])).rows[0];
    await linkGuardianToStudent(c, { workspaceId: req.ws.id, studentId: st.id, guardianPersonId: person.id, relationship: d.relationship || 'Phụ huynh', status: 'ACTIVE', source: 'MANUAL', approvedBy: req.user.id });
    const lr = (await c.query(
      `INSERT INTO account_link_requests(requester_id, target_person_id, workspace_id, initiated_by, created_by) VALUES ($1,$2,$3,'STAFF',$4) RETURNING *`,
      [account.id, person.id, req.ws.id, req.user.id],
    )).rows[0];
    await createNotification(c, {
      userId: account.id, workspaceId: req.ws.id, type: 'guardian_link', link: '/s/classes', category: 'LEARNING',
      title: `Xác nhận làm phụ huynh của ${st.full_name}`,
      body: `Giáo viên lớp ${cls.name} muốn gán tài khoản của bạn làm phụ huynh (${d.relationship || 'Phụ huynh'}) của học sinh ${st.full_name}. Mở "Lớp của con" để xác nhận.`,
    });
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: 'guardian.link_request_new', entity: 'student', entityId: st.id, data: { accountId: account.id, classId: cls.id, personId: person.id } });
    return { id: lr.id, status: lr.status, account: { id: account.id, full_name: account.full_name } };
  });
  res.status(201).json(out);
});

// Gán tài khoản HỌC SINH thật vào hồ sơ học sinh của lớp; học sinh xác nhận thì mới có hiệu lực.
router.post('/:id/students/:studentId/link-account', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(z.object({ contact: z.string().trim().min(3).max(200) }), req.body);
  checkLookupRate(req.user.id);
  const out = await tx(async (c) => {
    const st = await classStudent(c, cls.id, req.params.studentId);
    if (st.user_id) throw conflict('STUDENT_ALREADY_LINKED', 'Hồ sơ học sinh này đã có tài khoản');
    const account = await accountForLink(c, d.contact, 'student');
    const other = (await c.query(`SELECT full_name, student_code FROM students WHERE workspace_id = $1 AND user_id = $2`, [req.ws.id, account.id])).rows[0];
    if (other) throw conflict('ACCOUNT_ALREADY_LINKED', `Tài khoản này đã gắn với hồ sơ học sinh ${other.full_name} (${other.student_code || 'không mã'})`);
    await c.query(
      `UPDATE account_link_requests SET status = 'CANCELLED', updated_at = now() WHERE target_person_id = $1 AND status = 'PENDING'`,
      [st.person_id],
    );
    const lr = (await c.query(
      `INSERT INTO account_link_requests(requester_id, target_person_id, workspace_id, initiated_by, created_by) VALUES ($1,$2,$3,'STAFF',$4) RETURNING *`,
      [account.id, st.person_id, req.ws.id, req.user.id],
    )).rows[0];
    await createNotification(c, {
      userId: account.id, workspaceId: req.ws.id, type: 'student_link', link: '/s/classes', category: 'LEARNING',
      title: `Xác nhận tham gia lớp ${cls.name}`,
      body: `Giáo viên muốn gán tài khoản của bạn vào hồ sơ học sinh "${st.full_name}" (${st.student_code || ''}) của lớp ${cls.name}. Mở "Lớp của tôi" để xác nhận.`,
    });
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: 'student.link_request', entity: 'student', entityId: st.id, data: { accountId: account.id, classId: cls.id } });
    return { id: lr.id, status: lr.status, account: { id: account.id, full_name: account.full_name } };
  });
  res.status(201).json(out);
});

// Giáo viên huỷ lời mời liên kết đang chờ (học sinh hoặc phụ huynh của lớp).
router.post('/:id/link-requests/:requestId/cancel', requirePerm('student.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const { rowCount } = await query(
    `UPDATE account_link_requests SET status = 'CANCELLED', updated_at = now()
      WHERE id = $1 AND workspace_id = $2 AND status = 'PENDING' AND initiated_by = 'STAFF'`,
    [req.params.requestId, cls.workspace_id],
  );
  if (!rowCount) throw notFound('LINK_REQUEST_NOT_FOUND');
  res.json({ cancelled: true });
});

// ================= ĐIỂM DANH =================

const today = () => new Date().toISOString().slice(0, 10);

router.get('/:id/attendance', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
  const { rows } = await query(
    `SELECT s.id AS student_id, s.full_name, s.student_code, ar.status, ar.note
       FROM class_enrollments e JOIN students s ON s.id = e.student_id
       LEFT JOIN attendance_records ar ON ar.class_id = e.class_id AND ar.student_id = s.id AND ar.date = $2
      WHERE e.class_id = $1 AND e.status = 'active'
      ORDER BY s.full_name`,
    [cls.id, date],
  );
  const dates = await query(
    `SELECT date, count(*) FILTER (WHERE status IN ('present','late')) AS present, count(*) AS total
       FROM attendance_records WHERE class_id = $1 GROUP BY date ORDER BY date DESC LIMIT 30`,
    [cls.id],
  );
  res.json({ date, records: rows, history: dates.rows });
});

const attendanceSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  records: z.array(z.object({
    studentId: z.string().uuid(),
    status: z.enum(['present', 'absent', 'late', 'excused']),
    note: z.string().max(300).nullish(),
  })).max(500),
});

router.put('/:id/attendance', requirePerm('attendance.manage'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(attendanceSchema, req.body);
  await tx(async (c) => {
    for (const r of d.records) {
      const ok = await c.query('SELECT 1 FROM class_enrollments WHERE class_id = $1 AND student_id = $2', [cls.id, r.studentId]);
      if (!ok.rows[0]) continue;
      await c.query(
        `INSERT INTO attendance_records(class_id, student_id, date, status, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (class_id, student_id, date) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note,
           recorded_by = EXCLUDED.recorded_by, recorded_at = now()`,
        [cls.id, r.studentId, d.date, r.status, r.note || null, req.user.id],
      );
    }
  });
  res.json({ ok: true, saved: d.records.length });
});

// ================= SỔ ĐIỂM =================

async function buildGradebook(classId) {
  const [items, students, grades] = await Promise.all([
    query('SELECT * FROM grade_items WHERE class_id = $1 ORDER BY position, created_at', [classId]),
    query(
      `SELECT s.id, s.full_name, s.student_code FROM class_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.class_id = $1 AND e.status = 'active' ORDER BY s.full_name`,
      [classId],
    ),
    query(
      `SELECT g.grade_item_id, g.student_id, g.score FROM grades g JOIN grade_items gi ON gi.id = g.grade_item_id WHERE gi.class_id = $1`,
      [classId],
    ),
  ]);
  const itemById = new Map(items.rows.map((i) => [i.id, i]));
  const map = {};
  for (const g of grades.rows) {
    map[g.student_id] ??= {};
    map[g.student_id][g.grade_item_id] = g.score;
  }
  const rows = students.rows.map((s) => {
    const sg = map[s.id] || {};
    let sum = 0;
    let w = 0;
    for (const [itemId, score] of Object.entries(sg)) {
      const it = itemById.get(itemId);
      if (!it || score === null) continue;
      sum += (score / it.max_score) * 10 * it.weight;
      w += Number(it.weight);
    }
    return { ...s, grades: sg, average: w ? round2(sum / w) : null };
  });
  return { items: items.rows, students: rows };
}

router.get('/:id/gradebook', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  res.json(await buildGradebook(cls.id));
});

const gradeItemSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: z.enum(['oral', 'quiz', 'test', 'midterm', 'final', 'assignment', 'other']).default('other'),
  weight: z.number().min(0).max(10).default(1),
  maxScore: z.number().positive().max(1000).default(10),
  term: z.string().trim().max(30).nullish(),
});

router.post('/:id/grade-items', requirePerm('grade.update'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(gradeItemSchema, req.body);
  const { rows } = await query(
    `INSERT INTO grade_items(class_id, name, category, weight, max_score, term, position)
     VALUES ($1,$2,$3,$4,$5,$6, (SELECT COALESCE(max(position),0)+1 FROM grade_items WHERE class_id = $1)) RETURNING *`,
    [cls.id, d.name, d.category, d.weight, d.maxScore, d.term ?? null],
  );
  res.status(201).json(rows[0]);
});

async function getGradeItem(classId, itemId) {
  const { rows } = await query('SELECT * FROM grade_items WHERE id = $1 AND class_id = $2', [itemId, classId]);
  if (!rows[0]) throw notFound('GRADE_ITEM_NOT_FOUND');
  return rows[0];
}

router.patch('/:id/grade-items/:itemId', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const item = await getGradeItem(cls.id, req.params.itemId);
  const d = validate(gradeItemSchema.partial().extend({ locked: z.boolean().optional() }), req.body);
  if (d.locked !== undefined && d.locked !== item.locked && !req.can('grade.lock')) throw forbidden('PERMISSION_DENIED');
  const otherChanges = Object.keys(d).some((k) => k !== 'locked');
  if (otherChanges && !req.can('grade.update')) throw forbidden('PERMISSION_DENIED');
  if (otherChanges && item.locked && d.locked !== false) throw badRequest('GRADE_LOCKED');
  const { rows } = await query(
    `UPDATE grade_items SET name = COALESCE($2,name), category = COALESCE($3,category), weight = COALESCE($4,weight),
            max_score = COALESCE($5,max_score), term = COALESCE($6,term),
            locked = COALESCE($7,locked),
            locked_by = CASE WHEN $7::boolean IS NULL THEN locked_by WHEN $7 THEN $8::uuid ELSE NULL END,
            locked_at = CASE WHEN $7::boolean IS NULL THEN locked_at WHEN $7 THEN now() ELSE NULL END
      WHERE id = $1 RETURNING *`,
    [item.id, d.name ?? null, d.category ?? null, d.weight ?? null, d.maxScore ?? null, d.term ?? null, d.locked ?? null, req.user.id],
  );
  if (d.locked !== undefined) {
    await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: d.locked ? 'grade.lock' : 'grade.unlock', entity: 'grade_item', entityId: item.id });
  }
  res.json(rows[0]);
});

router.delete('/:id/grade-items/:itemId', requirePerm('grade.update'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const item = await getGradeItem(cls.id, req.params.itemId);
  if (item.locked) throw badRequest('GRADE_LOCKED');
  if (item.assignment_id) throw badRequest('GRADE_ITEM_LINKED');
  await query('DELETE FROM grade_items WHERE id = $1', [item.id]);
  res.json({ ok: true });
});

const gradeSchema = z.object({
  gradeItemId: z.string().uuid(),
  studentId: z.string().uuid(),
  score: z.number().min(0).nullable(),
  reason: z.string().max(300).nullish(),
});

router.put('/:id/grades', requirePerm('grade.update'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id, { manage: true });
  const d = validate(gradeSchema, req.body);
  const item = await getGradeItem(cls.id, d.gradeItemId);
  if (item.locked) throw badRequest('GRADE_LOCKED');
  if (d.score !== null && d.score > Number(item.max_score)) throw badRequest('SCORE_TOO_HIGH');
  const enrolled = await query('SELECT 1 FROM class_enrollments WHERE class_id = $1 AND student_id = $2', [cls.id, d.studentId]);
  if (!enrolled.rows[0]) throw notFound('STUDENT_NOT_FOUND');
  await tx(async (c) => {
    const prev = await c.query('SELECT id, score FROM grades WHERE grade_item_id = $1 AND student_id = $2', [item.id, d.studentId]);
    let gradeId;
    if (prev.rows[0]) {
      gradeId = prev.rows[0].id;
      if (prev.rows[0].score === d.score) return;
      await c.query(`UPDATE grades SET score = $2, source = 'manual', updated_by = $3, updated_at = now() WHERE id = $1`, [gradeId, d.score, req.user.id]);
    } else {
      const ins = await c.query(
        `INSERT INTO grades(grade_item_id, student_id, score, source, updated_by) VALUES ($1,$2,$3,'manual',$4) RETURNING id`,
        [item.id, d.studentId, d.score, req.user.id],
      );
      gradeId = ins.rows[0].id;
    }
    await c.query(
      `INSERT INTO grade_history(grade_id, old_score, new_score, reason, changed_by) VALUES ($1,$2,$3,$4,$5)`,
      [gradeId, prev.rows[0]?.score ?? null, d.score, d.reason || null, req.user.id],
    );
  });
  res.json({ ok: true });
});

router.get('/:id/grades/history', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const { rows } = await query(
    `SELECT h.*, u.full_name AS changed_by_name, s.full_name AS student_name, gi.name AS item_name
       FROM grade_history h JOIN grades g ON g.id = h.grade_id JOIN grade_items gi ON gi.id = g.grade_item_id
       JOIN students s ON s.id = g.student_id LEFT JOIN users u ON u.id = h.changed_by
      WHERE gi.class_id = $1 AND ($2::uuid IS NULL OR g.student_id = $2)
      ORDER BY h.changed_at DESC LIMIT 200`,
    [cls.id, req.query.studentId || null],
  );
  res.json(rows);
});

router.get('/:id/gradebook/export', requirePerm('report.view'), async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const gb = await buildGradebook(cls.id);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('So diem');
  ws.addRow([`Sổ điểm lớp ${cls.name}`]).font = { bold: true, size: 14 };
  ws.addRow([]);
  const header = ['STT', 'Mã HS', 'Họ tên', ...gb.items.map((i) => `${i.name} (x${i.weight})`), 'TB'];
  ws.addRow(header).font = { bold: true };
  gb.students.forEach((s, idx) => {
    ws.addRow([idx + 1, s.student_code, s.full_name, ...gb.items.map((i) => s.grades[i.id] ?? ''), s.average ?? '']);
  });
  ws.getColumn(3).width = 28;
  const buf = await wb.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="so-diem.xlsx"`);
  res.send(Buffer.from(buf));
});

// ================= THỐNG KÊ =================

router.get('/:id/stats', async (req, res) => {
  const cls = await getAccessibleClass(req, req.params.id);
  const gb = await buildGradebook(cls.id);
  const dist = { weak: 0, average: 0, good: 0, excellent: 0, none: 0 };
  for (const s of gb.students) {
    if (s.average === null) dist.none++;
    else if (s.average < 5) dist.weak++;
    else if (s.average < 6.5) dist.average++;
    else if (s.average < 8) dist.good++;
    else dist.excellent++;
  }
  const assignments = await query(
    `SELECT a.id, a.title, a.due_at,
            (SELECT count(*) FROM class_enrollments e WHERE e.class_id = a.class_id AND e.status = 'active') AS total,
            count(s.id) FILTER (WHERE s.status <> 'in_progress') AS submitted,
            count(s.id) FILTER (WHERE s.status = 'graded') AS graded,
            round(avg(s.final_score / NULLIF(s.max_score,0) * 10) FILTER (WHERE s.status = 'graded'), 2) AS avg_score
       FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id
      WHERE a.class_id = $1 GROUP BY a.id ORDER BY a.created_at DESC LIMIT 20`,
    [cls.id],
  );
  const att = await query(
    `SELECT count(*) FILTER (WHERE status = 'present') AS present, count(*) FILTER (WHERE status = 'absent') AS absent,
            count(*) FILTER (WHERE status = 'late') AS late, count(*) FILTER (WHERE status = 'excused') AS excused
       FROM attendance_records WHERE class_id = $1`,
    [cls.id],
  );
  const avgs = gb.students.map((s) => s.average).filter((a) => a !== null);
  res.json({
    distribution: dist,
    class_average: avgs.length ? round2(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null,
    top_students: [...gb.students].filter((s) => s.average !== null).sort((a, b) => b.average - a.average).slice(0, 5),
    need_support: gb.students.filter((s) => s.average !== null && s.average < 5),
    assignments: assignments.rows,
    attendance: att.rows[0],
  });
});

export default router;
