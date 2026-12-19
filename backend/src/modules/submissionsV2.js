// Chấm bài v2 cho giáo viên: hàng chờ, xem bài nộp (câu trả lời + ảnh), chấm tay, AI chấm, duyệt điểm AI.
// Điểm chốt tự ghi vào bảng điểm của lớp và thông báo cho học sinh, phụ huynh.
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, notFound, validate } from '../lib/http.js';
import { requirePerm } from '../middleware/auth.js';
import { getAccessibleClass } from '../lib/access.js';
import { withAiQuota } from '../lib/subscriptionPolicy.js';
import { aiGradeSubmission, finalizeGrade, latestQuestionScores, latestVersion, loadSubmission, saveDraftScores, submitRevision, versionDetail, versionQuestions } from '../lib/submissions.js';
import { saveFileAssets, uploadImages } from '../lib/uploads.js';
import { enrollmentAverages } from '../lib/learning.js';
import { audit } from '../lib/util.js';
import crypto from 'node:crypto';
import { analyzeClassPerformance } from '../lib/ai.js';
import { config } from '../config.js';

const r = Router();
const localeOf = (req) => (req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi');

async function ownedAssignment(req, id, { manage = false } = {}) {
  const a = (await query(
    `SELECT a.*, sc.physical_class_id FROM assignments a JOIN subject_classes sc ON sc.id = a.subject_class_id WHERE a.id = $1 AND a.workspace_id = $2`,
    [id, req.ws.id],
  )).rows[0];
  if (!a) throw notFound('ASSIGNMENT_NOT_FOUND');
  await getAccessibleClass(req, a.physical_class_id, { manage });
  return a;
}

async function ownedSubmission(req, id, { manage = false } = {}) {
  const sub = await loadSubmission({ query }, id);
  if (sub.workspace_id !== req.ws.id) throw notFound('SUBMISSION_NOT_FOUND');
  await getAccessibleClass(req, sub.class_id, { manage });
  return sub;
}

const totalBands = [
  { key: '0-<2', min: 0, max: 2 }, { key: '2-<4', min: 2, max: 4 }, { key: '4-<5', min: 4, max: 5 },
  { key: '5-<6.5', min: 5, max: 6.5 }, { key: '6.5-<8', min: 6.5, max: 8 }, { key: '8-10', min: 8, max: 10.0001 },
];
const questionBands = [{ key: '0%', min: 0, max: 0.0001 }, { key: '>0-<50%', min: 0.0001, max: 0.5 }, { key: '50-<80%', min: 0.5, max: 0.8 }, { key: '80-<100%', min: 0.8, max: 0.99999 }, { key: '100%', min: 0.99999, max: 1.0001 }];
const distribution = (values, bands) => bands.map((b) => ({ label: b.key, count: values.filter((v) => v >= b.min && v < b.max).length }));
const round = (n) => Math.round(Number(n || 0) * 100) / 100;

async function scoreStatistics(assignmentId) {
  const recipients = (await query(`SELECT count(*)::int total FROM assignment_recipients WHERE assignment_id=$1 AND status<>'CANCELLED'`, [assignmentId])).rows[0].total;
  const students = (await query(`SELECT s.id submission_id,st.id student_id,st.full_name,s.final_score,s.max_score
    FROM submissions s JOIN assignment_recipients ar ON ar.id=s.recipient_id JOIN class_enrollments e ON e.id=ar.enrollment_id JOIN students st ON st.id=e.student_id
    WHERE s.assignment_id=$1 AND s.status='graded' ORDER BY st.full_name`, [assignmentId])).rows.map((x) => ({ ...x, score10: Number(x.max_score)>0?round(Number(x.final_score)/Number(x.max_score)*10):0 }));
  const questions = (await query(`SELECT q.id,q.ordinal,q.content,q.max_points FROM assignment_questions q JOIN assignment_versions v ON v.id=q.version_id JOIN assignments a ON a.current_version_id=v.id WHERE a.id=$1 ORDER BY q.ordinal`, [assignmentId])).rows;
  const scores = (await query(`SELECT DISTINCT ON (s.id,qs.question_id) s.id submission_id,qs.question_id,qs.score,COALESCE(qs.max_score,q.max_points) max_score
    FROM submissions s JOIN submission_versions sv ON sv.submission_id=s.id AND sv.revision=s.current_revision
    JOIN submission_question_scores qs ON qs.submission_version_id=sv.id JOIN assignment_questions q ON q.id=qs.question_id
    WHERE s.assignment_id=$1 AND s.status='graded'
    ORDER BY s.id,qs.question_id,CASE qs.source WHEN 'teacher' THEN 1 WHEN 'ai' THEN 2 ELSE 3 END,qs.created_at DESC`, [assignmentId])).rows;
  const byQuestion = new Map(); for(const x of scores){const a=byQuestion.get(x.question_id)||[];a.push(Number(x.max_score)>0?Number(x.score)/Number(x.max_score):0);byQuestion.set(x.question_id,a);}
  const values=students.map((x)=>x.score10),avg=values.length?round(values.reduce((a,b)=>a+b,0)/values.length):null;
  const sorted=[...students].sort((a,b)=>b.score10-a.score10);const candidateIds=new Set();sorted.slice(0,2).forEach(x=>candidateIds.add(x.student_id));sorted.slice(-2).forEach(x=>candidateIds.add(x.student_id));if(avg!=null&&sorted.length)candidateIds.add([...sorted].sort((a,b)=>Math.abs(a.score10-avg)-Math.abs(b.score10-avg))[0].student_id);
  return { assigned: recipients, graded: students.length, complete: recipients>0&&students.length===recipients,
    total: { average: avg, min: values.length?Math.min(...values):null, max: values.length?Math.max(...values):null, distribution: distribution(values,totalBands) },
    questions: questions.map((q)=>{const vals=byQuestion.get(q.id)||[];return { questionId:q.id,ordinal:q.ordinal,text:String(q.content?.text||'').slice(0,240),maxPoints:Number(q.max_points||0),graded:vals.length,averagePercent:vals.length?round(vals.reduce((a,b)=>a+b,0)/vals.length*100):null,distribution:distribution(vals,questionBands) };}),
    typicalCandidates: students.filter(x=>candidateIds.has(x.student_id)).map(x=>({studentId:x.student_id,studentName:x.full_name,score10:x.score10})) };
}

async function runScoreAnalysis(req, a, triggeredBy='MANUAL') {
  if(!config.localAi.enabled) throw badRequest('AI_LOCAL_UNREACHABLE','Local AI chưa được bật hoặc chưa cấu hình');
  const statistics=await scoreStatistics(a.id);if(!statistics.graded)throw badRequest('NO_GRADED_SUBMISSIONS','Chưa có bài đã chấm để phân tích');
  const hash=crypto.createHash('sha256').update(JSON.stringify(statistics)).digest('hex');
  const old=(await query(`SELECT * FROM assignment_score_analyses WHERE assignment_id=$1 AND data_hash=$2`,[a.id,hash])).rows[0];if(old&&triggeredBy==='AUTO')return old;
  const ai=await analyzeClassPerformance({assignment:{id:a.id,title:a.title},statistics});
  return (await query(`INSERT INTO assignment_score_analyses(assignment_id,workspace_id,data_hash,statistics,ai_analysis,model,triggered_by,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(assignment_id,data_hash) DO UPDATE SET statistics=EXCLUDED.statistics,ai_analysis=EXCLUDED.ai_analysis,model=EXCLUDED.model,triggered_by=EXCLUDED.triggered_by,created_by=EXCLUDED.created_by,created_at=now() RETURNING *`,[a.id,a.workspace_id,hash,JSON.stringify(statistics),JSON.stringify(ai),config.localAi.model,triggeredBy,req.user.id])).rows[0];
}

r.get('/assignments/:id/score-analytics', async(req,res)=>{const a=await ownedAssignment(req,req.params.id);const statistics=await scoreStatistics(a.id);const hash=crypto.createHash('sha256').update(JSON.stringify(statistics)).digest('hex');const latest=(await query(`SELECT id,data_hash,ai_analysis,provider,model,triggered_by,created_at FROM assignment_score_analyses WHERE assignment_id=$1 ORDER BY created_at DESC LIMIT 1`,[a.id])).rows[0]||null;res.json({statistics,analysis:latest,stale:!!latest&&latest.data_hash!==hash,shouldAutoAnalyze:statistics.complete&&(!latest||latest.data_hash!==hash),localAiEnabled:config.localAi.enabled});});
r.post('/assignments/:id/score-analytics',requirePerm('grade.update','ai.use'),async(req,res)=>{const a=await ownedAssignment(req,req.params.id,{manage:true});res.json(await runScoreAnalysis(req,a,'MANUAL'));});

// Hàng chờ chấm: bài giao còn bài nộp chưa chốt điểm.
r.get('/grading/queue', async (req, res) => {
  const { rows } = await query(
    `SELECT a.id, a.title, a.due_at, a.status, c.id class_id, c.name class_name, c.color class_color,
            count(ar.id)::int assigned,
            count(s.id) FILTER (WHERE s.status = 'submitted')::int pending,
            count(s.id) FILTER (WHERE s.status = 'ai_processing')::int ai_processing,
            count(s.id) FILTER (WHERE s.status = 'ai_suggested')::int review,
            count(s.id) FILTER (WHERE s.status = 'graded')::int graded
       FROM assignments a
       JOIN subject_classes sc ON sc.id = a.subject_class_id
       JOIN classes c ON c.id = sc.physical_class_id
       JOIN assignment_recipients ar ON ar.assignment_id = a.id
       LEFT JOIN submissions s ON s.recipient_id = ar.id
      WHERE a.workspace_id = $1 AND a.status IN ('PUBLISHED','CLOSED')
        AND (EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.class_id = c.id AND ct.user_id = $2) OR $3::boolean)
      GROUP BY a.id, c.id
      ORDER BY count(s.id) FILTER (WHERE s.status IN ('submitted','ai_suggested')) DESC, a.due_at NULLS LAST, a.created_at DESC
      LIMIT 200`,
    [req.ws.id, req.user.id, req.can('class.view_all')],
  );
  res.json(rows);
});

// Danh sách bài nộp của một bài giao.
r.get('/assignments/:id/submissions', async (req, res) => {
  const a = await ownedAssignment(req, req.params.id);
  const { rows } = await query(
    `SELECT s.id, s.status, s.current_revision, s.submitted_at, s.is_late, s.auto_score, s.final_score, s.max_score, s.ai_error,
            st.id student_id, st.full_name, st.student_code, st.is_guest, (st.user_id IS NOT NULL) has_account, ar.status recipient_status,
            (SELECT count(*)::int FROM submission_versions sv JOIN submission_attachments sa ON sa.submission_version_id = sv.id
              WHERE sv.submission_id = s.id AND sv.revision = s.current_revision) AS photo_count,
            (SELECT u.account_type FROM submission_versions sv JOIN users u ON u.id = sv.submitted_by
              WHERE sv.submission_id = s.id AND sv.revision = s.current_revision) AS submitted_by_type,
            (SELECT u.full_name FROM submission_versions sv JOIN users u ON u.id = sv.submitted_by
              WHERE sv.submission_id = s.id AND sv.revision = s.current_revision) AS submitted_by_name,
            (SELECT count(*)::int FROM submission_versions sv JOIN submission_question_scores q ON q.submission_version_id = sv.id AND q.source = 'teacher'
              WHERE sv.submission_id = s.id AND sv.revision = s.current_revision) AS teacher_score_count,
            ar.enrollment_id
       FROM assignment_recipients ar
       JOIN class_enrollments e ON e.id = ar.enrollment_id
       JOIN students st ON st.id = e.student_id
       LEFT JOIN submissions s ON s.recipient_id = ar.id
      WHERE ar.assignment_id = $1
      ORDER BY CASE s.status WHEN 'ai_suggested' THEN 0 WHEN 'submitted' THEN 1 WHEN 'ai_processing' THEN 2 WHEN 'graded' THEN 3 ELSE 4 END, st.full_name`,
    [a.id],
  );
  // Điểm trung bình hiện tại của từng học sinh trong học kỳ của bài giao (tính lại sau mỗi lần chấm)
  const avgs = await enrollmentAverages({ query }, { classId: a.physical_class_id, termId: a.term_id || null });
  for (const row of rows) {
    row.average = avgs.get(row.enrollment_id)?.average ?? null;
    row.graded_count = avgs.get(row.enrollment_id)?.graded_count ?? 0;
  }
  res.json({ assignment: { id: a.id, title: a.title, status: a.status, due_at: a.due_at, class_id: a.physical_class_id }, submissions: rows });
});

// Giáo viên gán bài của học sinh dự thính vào một học sinh chính thức trong cùng lớp.
r.post('/assignments/:id/submissions/:submissionId/reassign', requirePerm('grade.update'), async (req, res) => {
  const d = validate(z.object({ targetStudentId: z.string().uuid() }), req.body);
  const a = await ownedAssignment(req, req.params.id, { manage: true });
  const result = await tx(async (db) => {
    const source = (await db.query(
      `SELECT s.*,ar.id source_recipient_id,ar.status recipient_status,ar.assigned_version_id,ar.due_override,
              e.id source_enrollment_id,st.is_guest
         FROM submissions s JOIN assignment_recipients ar ON ar.id=s.recipient_id
         JOIN class_enrollments e ON e.id=ar.enrollment_id JOIN students st ON st.id=e.student_id
        WHERE s.id=$1 AND s.assignment_id=$2 FOR UPDATE OF s,ar`,
      [req.params.submissionId, a.id],
    )).rows[0];
    if (!source) throw notFound('SUBMISSION_NOT_FOUND');
    if (!source.is_guest) throw badRequest('SOURCE_NOT_GUEST', 'Chỉ có thể gán lại học sinh dự thính');
    const target = (await db.query(
      `SELECT e.id enrollment_id,st.id student_id,st.full_name FROM class_enrollments e JOIN students st ON st.id=e.student_id
        WHERE e.class_id=$1 AND e.student_id=$2 AND e.status='active' AND st.is_guest=false`,
      [a.physical_class_id, d.targetStudentId],
    )).rows[0];
    if (!target) throw badRequest('TARGET_STUDENT_INVALID');
    await db.query(
      `INSERT INTO assignment_recipients(assignment_id,enrollment_id,assigned_version_id,due_override,status)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT(assignment_id,enrollment_id) DO NOTHING`,
      [a.id, target.enrollment_id, source.assigned_version_id, source.due_override, source.recipient_status],
    );
    const targetRecipient = (await db.query(
      `SELECT ar.*,s.id target_submission_id,s.current_revision FROM assignment_recipients ar JOIN submissions s ON s.recipient_id=ar.id
        WHERE ar.assignment_id=$1 AND ar.enrollment_id=$2 FOR UPDATE OF ar,s`, [a.id, target.enrollment_id],
    )).rows[0];
    if (Number(targetRecipient.current_revision) > 0) throw conflict('TARGET_ALREADY_SUBMITTED', 'Học sinh đích đã có bài nộp');
    await db.query(`DELETE FROM submissions WHERE id=$1`, [targetRecipient.target_submission_id]);
    await db.query(`UPDATE assignment_recipients SET assigned_version_id=$2,due_override=$3,status=$4,row_version=row_version+1 WHERE id=$1`,
      [targetRecipient.id, source.assigned_version_id, source.due_override, source.recipient_status]);
    await db.query(`UPDATE submissions SET recipient_id=$2,student_id=$3,row_version=row_version+1 WHERE id=$1`,
      [source.id, targetRecipient.id, target.student_id]);
    await db.query(`DELETE FROM assignment_recipients WHERE id=$1`, [source.source_recipient_id]);
    return { submissionId: source.id, studentId: target.student_id, studentName: target.full_name };
  });
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: 'submission.reassign_guest', entity: 'submission', entityId: result.submissionId, data: { targetStudentId: result.studentId } });
  res.json(result);
});

// Chi tiết bài nộp để chấm (giáo viên thấy đáp án, hướng dẫn chấm, đề xuất AI).
r.get('/submissions/:id', async (req, res) => {
  const sub = await ownedSubmission(req, req.params.id);
  const version = await latestVersion({ query }, sub.id);
  const [detail, questions, scores, siblings] = await Promise.all([
    versionDetail({ query }, version),
    versionQuestions({ query }, sub.assigned_version_id),
    version ? latestQuestionScores({ query }, version.id) : {},
    query(
      `SELECT s.id FROM submissions s JOIN assignment_recipients ar ON ar.id = s.recipient_id JOIN class_enrollments e ON e.id = ar.enrollment_id
         JOIN students st ON st.id = e.student_id
        WHERE s.assignment_id = $1 AND s.current_revision > 0 ORDER BY st.full_name`,
      [sub.assignment_id],
    ),
  ]);
  const answers = new Map((detail?.answers || []).map((a) => [a.questionId, a.content]));
  const ids = siblings.rows.map((x) => x.id);
  const idx = ids.indexOf(sub.id);
  res.json({
    submission: {
      id: sub.id, status: sub.status, current_revision: sub.current_revision, submitted_at: sub.submitted_at, is_late: sub.is_late,
      auto_score: sub.auto_score, final_score: sub.final_score, max_score: sub.max_score, teacher_comment: sub.teacher_comment, ai_error: sub.ai_error,
      graded_at: sub.graded_at,
    },
    student: { id: sub.enrolled_student_id, full_name: sub.student_name, student_code: sub.student_code },
    assignment: { id: sub.assignment_id, title: sub.assignment_title, due_at: sub.due_at, class_id: sub.class_id },
    version: detail,
    questions: questions.map((q) => ({
      id: q.id, ordinal: q.ordinal, content: q.content, max_points: q.max_points, answer_key: q.answer_key, rubric: q.rubric,
      answer: answers.has(q.id) ? answers.get(q.id) : null,
      scores: scores[q.id] || {},
    })),
    prev_id: idx > 0 ? ids[idx - 1] : null,
    next_id: idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null,
  });
});

const gradeSchema = z.object({
  scores: z.array(z.object({ questionId: z.string().uuid(), score: z.number().min(0), feedback: z.string().max(3000).nullish() })).max(200).default([]),
  comment: z.string().max(5000).nullish(),
  acceptAi: z.boolean().default(false),
  expectedRevision: z.number().int().positive().nullish(),
});

// Giáo viên chấm / duyệt điểm → điểm chính thức, tự lên bảng điểm, thông báo học sinh + phụ huynh.
r.put('/submissions/:id/grade', requirePerm('grade.update'), async (req, res) => {
  await ownedSubmission(req, req.params.id, { manage: true });
  const d = validate(gradeSchema, req.body);
  const out = await tx((c) => finalizeGrade(c, {
    submissionId: req.params.id, scores: d.scores, userId: req.user.id, comment: d.comment, acceptAi: d.acceptAi, expectedRevision: d.expectedRevision ?? null,
  }));
  res.json(out);
});

// Lưu điểm từng câu (chưa chốt): học sinh chưa thấy, chưa lên bảng điểm. Chốt bằng "Chấm điểm".
r.put('/submissions/:id/scores', requirePerm('grade.update'), async (req, res) => {
  await ownedSubmission(req, req.params.id, { manage: true });
  const d = validate(gradeSchema.omit({ acceptAi: true }), req.body);
  const out = await tx((c) => saveDraftScores(c, {
    submissionId: req.params.id, scores: d.scores, userId: req.user.id, comment: d.comment, expectedRevision: d.expectedRevision ?? null,
  }));
  res.json(out);
});

// Giáo viên nạp bài làm (ảnh chụp bài trên giấy) thay cho học sinh.
r.post('/submissions/:id/teacher-upload', requirePerm('grade.update'), uploadImages.array('images', 10), async (req, res) => {
  const sub = await ownedSubmission(req, req.params.id, { manage: true });
  if (!req.files?.length) throw badRequest('FILE_REQUIRED', 'Chọn ít nhất 1 ảnh bài làm');
  const out = await tx(async (c) => {
    const files = await saveFileAssets(req.files, { workspaceId: sub.workspace_id, userId: req.user.id }, c);
    const version = await submitRevision(c, { submissionId: sub.id, user: req.user, fileIds: files.map((f) => f.file_id), asTeacher: true });
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: 'submission.teacher_upload', entity: 'submission', entityId: sub.id, data: { photos: files.length, revision: version.revision } });
    return version;
  });
  res.status(201).json(out);
});

// "Chấm điểm": chốt điểm cho các bài giáo viên đã chọn. Điểm từng câu lấy theo thứ tự:
// giáo viên đã nhập > AI đề xuất > điểm trắc nghiệm tính sẵn. Bài còn câu chưa có điểm sẽ bị bỏ qua.
r.post('/assignments/:id/grade-selected', requirePerm('grade.update'), async (req, res) => {
  const a = await ownedAssignment(req, req.params.id, { manage: true });
  const d = validate(z.object({ submissionIds: z.array(z.string().uuid()).min(1).max(2000) }), req.body || {});
  const { rows } = await query(
    `SELECT s.id, s.status, s.current_revision, st.full_name, ar.enrollment_id
       FROM submissions s JOIN assignment_recipients ar ON ar.id = s.recipient_id
       JOIN class_enrollments e ON e.id = ar.enrollment_id JOIN students st ON st.id = e.student_id
      WHERE s.assignment_id = $1 AND s.id = ANY($2::uuid[]) ORDER BY st.full_name`,
    [a.id, d.submissionIds],
  );
  const graded = [];
  const skipped = [];
  const REASON = {
    MISSING_SCORES: 'còn câu chưa có điểm — mở bài để chấm tay hoặc dùng AI chấm',
    NOT_SUBMITTED: 'chưa nộp bài', AI_IN_PROGRESS: 'AI đang chấm', ALREADY_GRADED: 'đã chấm trước đó',
  };
  for (const row of rows) {
    if (!Number(row.current_revision)) { skipped.push({ id: row.id, name: row.full_name, reason: REASON.NOT_SUBMITTED }); continue; }
    if (row.status === 'graded') { skipped.push({ id: row.id, name: row.full_name, reason: REASON.ALREADY_GRADED }); continue; }
    try {
      const out = await tx((c) => finalizeGrade(c, { submissionId: row.id, userId: req.user.id, acceptAi: true }));
      graded.push({ id: row.id, name: row.full_name, enrollment_id: row.enrollment_id, ...out });
    } catch (err) {
      if (!err.status || err.status >= 500) throw err;
      skipped.push({ id: row.id, name: row.full_name, reason: REASON[err.code] || err.message || err.code });
    }
  }
  const avgs = graded.length
    ? await enrollmentAverages({ query }, { classId: a.physical_class_id, termId: a.term_id || null, enrollmentIds: graded.map((g) => g.enrollment_id) })
    : new Map();
  for (const g of graded) g.average = avgs.get(g.enrollment_id)?.average ?? null;
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: 'assignment.grade_selected', entity: 'assignment', entityId: a.id, data: { graded: graded.length, skipped: skipped.length } });
  res.json({ graded: graded.length, skipped, results: graded });
});

// Trừ 1 lượt AI theo loại bài (có ảnh → GRADE_VISION) rồi chấm; chấm lỗi thì hoàn lại lượt.
async function aiGradeWithQuota(user, sub, locale) {
  const version = await latestVersion({ query }, sub.id);
  const photos = version ? Number((await query(`SELECT count(*) n FROM submission_attachments WHERE submission_version_id = $1`, [version.id])).rows[0].n) : 0;
  return withAiQuota({ query }, { accountId: user.id, capability: photos ? 'GRADE_VISION' : 'GRADE_TEXT' },
    (route) => aiGradeSubmission({ query }, { submissionId: sub.id, route, locale }));
}

// AI chấm một bài (đọc cả ảnh bài làm). Kết quả là đề xuất để giáo viên duyệt.
r.post('/submissions/:id/ai-grade', requirePerm('grade.update', 'ai.use'), async (req, res) => {
  const sub = await ownedSubmission(req, req.params.id, { manage: true });
  if (sub.status === 'ai_processing') throw conflict('AI_IN_PROGRESS');
  if (!Number(sub.current_revision)) throw badRequest('NOT_SUBMITTED');
  const out = await aiGradeWithQuota(req.user, sub, localeOf(req));
  res.json(out);
});

// AI chấm tất cả bài đã nộp chưa chấm (chạy nền). Giáo viên theo dõi ở danh sách bài nộp.
/**
 * Chốt điểm một bài giao: bài chuyển sang CLOSED, học sinh/phụ huynh không nộp hay nộp lại được nữa,
 * kể cả khi chưa đến hạn. Giáo viên của lớp hoặc chính người ra đề / người giao bài vẫn chấm,
 * nộp bài thay học sinh và có thể mở chốt để cho nộp tiếp.
 */
async function lockableAssignment(req, id) {
  const a = (await query(
    `SELECT a.*, sc.physical_class_id, e.created_by AS exam_author_id
       FROM assignments a JOIN subject_classes sc ON sc.id = a.subject_class_id
       LEFT JOIN exams e ON e.id = a.exam_id
      WHERE a.id = $1 AND a.workspace_id = $2`,
    [id, req.ws.id],
  )).rows[0];
  if (!a) throw notFound('ASSIGNMENT_NOT_FOUND');
  const author = [a.created_by, a.exam_author_id].includes(req.user.id);
  if (!author) await getAccessibleClass(req, a.physical_class_id, { manage: true });
  return a;
}

async function setGradeLock(req, res, lock) {
  const a = await lockableAssignment(req, req.params.id);
  const from = lock ? 'PUBLISHED' : 'CLOSED';
  if (a.status !== from) throw conflict(lock ? 'ASSIGNMENT_NOT_OPEN' : 'ASSIGNMENT_NOT_LOCKED');
  const row = await tx(async (c) => {
    const updated = (await c.query(
      `UPDATE assignments SET status = $2, row_version = row_version + 1, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id, status, updated_at`,
      [a.id, lock ? 'CLOSED' : 'PUBLISHED', from],
    )).rows[0];
    if (!updated) throw conflict('ASSIGNMENT_STALE');
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: lock ? 'assignment.grades_lock' : 'assignment.grades_unlock', entity: 'assignment', entityId: a.id });
    return updated;
  });
  res.json(row);
}

r.post('/assignments/:id/lock-grades', requirePerm('grade.update'), (req, res) => setGradeLock(req, res, true));
r.post('/assignments/:id/unlock-grades', requirePerm('grade.update'), (req, res) => setGradeLock(req, res, false));

r.post('/assignments/:id/ai-grade-all', requirePerm('grade.update', 'ai.use'), async (req, res) => {
  const a = await ownedAssignment(req, req.params.id, { manage: true });
  const { rows } = await query(`SELECT id FROM submissions WHERE assignment_id = $1 AND status = 'submitted' AND current_revision > 0`, [a.id]);
  const user = req.user;
  const locale = localeOf(req);
  (async () => {
    for (const row of rows) {
      try {
        const sub = await loadSubmission({ query }, row.id);
        await aiGradeWithQuota(user, sub, locale);
      } catch (err) {
        console.error('[AI grade-all]', row.id, err.code || err.message);
      }
    }
  })();
  res.status(202).json({ queued: rows.length });
});

// Duyệt hàng loạt điểm AI đề xuất (giáo viên đã xem) → điểm chính thức.
r.post('/assignments/:id/approve-ai', requirePerm('grade.update'), async (req, res) => {
  const a = await ownedAssignment(req, req.params.id, { manage: true });
  const d = validate(z.object({ submissionIds: z.array(z.string().uuid()).max(2000).optional() }), req.body || {});
  const { rows } = await query(
    `SELECT id FROM submissions WHERE assignment_id = $1 AND status = 'ai_suggested' AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))`,
    [a.id, d.submissionIds || null],
  );
  const results = [];
  for (const row of rows) {
    results.push({ id: row.id, ...(await tx((c) => finalizeGrade(c, { submissionId: row.id, userId: req.user.id, acceptAi: true }))) });
  }
  res.json({ approved: results.length, results });
});

export default r;
