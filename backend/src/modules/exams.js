import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { badRequest, conflict, forbidden, notFound, validate } from '../lib/http.js';
import { loadExamQuestions } from '../lib/grading.js';
import { audit, notify } from '../lib/util.js';
import { assertTargetWorkspace, createQuestion, questionSchema, versionToInput } from './questions.js';
import { buildExamPaper } from '../lib/examPaper.js';
import { buildExamPaperDocx } from '../lib/examPaperDocx.js';
import { buildExamPaperPdf } from '../lib/examPaperPdf.js';
import { normalizeGrade, resolveSubject } from '../lib/subjects.js';

const router = Router();

const examInfoSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(100).nullish(),
  subjectId: z.string().uuid().nullish(),
  gradeLevel: z.string().trim().max(50).nullish(),
  kind: z.enum(['exercise', 'test']).default('exercise'),
  description: z.string().max(5000).nullish(),
  durationMinutes: z.number().int().min(1).max(600).nullish(),
  shuffleQuestions: z.boolean().optional(),
  showScoreCommentBox: z.boolean().optional(),
  assessmentType: z.enum(['PRACTICE', 'ORAL', 'FIFTEEN_MINUTE', 'FORTY_FIVE_MINUTE', 'MIDTERM_1', 'FINAL_1', 'MIDTERM_2', 'FINAL_2', 'OTHER']).default('OTHER'),
});

const librarySearchSchema = z.object({
  gradeLevel: z.string().trim().max(50).nullish(), subjectId: z.string().uuid().nullish(),
  assessmentType: z.enum(['PRACTICE', 'ORAL', 'FIFTEEN_MINUTE', 'FORTY_FIVE_MINUTE', 'MIDTERM_1', 'FINAL_1', 'MIDTERM_2', 'FINAL_2', 'OTHER']).nullish(),
  publishedFrom: z.string().date().nullish(), publishedTo: z.string().date().nullish(),
});

router.get('/library/search', requirePerm('exam.manage'), async (req, res) => {
  const d = validate(librarySearchSchema, req.query);
  const params = [req.ws.id];
  const where = [`e.status = 'published'`, `e.workspace_id <> $1`, `e.source_exam_id IS NULL`];
  const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
  if (d.gradeLevel) add('e.grade_level = ?', normalizeGrade(d.gradeLevel));
  if (d.subjectId) add('e.subject_id = ?', d.subjectId);
  if (d.assessmentType) add('e.assessment_type = ?', d.assessmentType);
  if (d.publishedFrom) add('e.published_at >= ?::date', d.publishedFrom);
  if (d.publishedTo) add(`e.published_at < (?::date + interval '1 day')`, d.publishedTo);
  params.push(req.user.id);
  const userParam = `$${params.length}`;
  // Không đưa đề do chính tài khoản này tạo (kể cả ở workspace khác) vào kết quả tìm kiếm.
  where.push(`e.created_by <> ${userParam}`);
  const { rows } = await query(
    `SELECT e.id,e.share_code,e.title,e.subject,e.subject_id,e.grade_level,e.kind,e.assessment_type,e.duration_minutes,
            e.published_at,e.content_origin,u.full_name AS created_by_name,
            (SELECT count(*)::int FROM exam_questions eq WHERE eq.exam_id=e.id) question_count,
            (SELECT COALESCE(sum(points),0) FROM exam_questions eq WHERE eq.exam_id=e.id) total_points,
            EXISTS(SELECT 1 FROM exams mine WHERE mine.workspace_id=$1 AND mine.source_exam_id=e.id AND mine.created_by=${userParam}) saved
       FROM exams e LEFT JOIN users u ON u.id=e.created_by
      WHERE ${where.join(' AND ')} ORDER BY random() LIMIT 10`, params);
  res.json(rows);
});

async function publicExamById(req, id) {
  const { rows } = await query(`SELECT * FROM exams WHERE id=$1 AND status='published' AND workspace_id<>$2`, [id, req.ws.id]);
  if (!rows[0]) throw notFound('PUBLIC_EXAM_NOT_FOUND', 'Không tìm thấy đề công khai');
  return rows[0];
}

router.post('/library/:id/save', requirePerm('exam.manage', 'question.manage'), async (req, res) => {
  const source = await publicExamById(req, req.params.id);
  const result = await tx(async (c) => {
    // Khóa theo cặp workspace/đề nguồn để hai cú click đồng thời cũng chỉ tạo một bản.
    await c.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`${req.ws.id}:${source.id}`]);
    const existing = await c.query(
      `SELECT * FROM exams WHERE workspace_id=$1 AND source_exam_id=$2 ORDER BY created_at LIMIT 1`,
      [req.ws.id, source.id],
    );
    if (existing.rows[0]) return { exam: existing.rows[0], alreadySaved: true };
    const saved = await copyExam(c, source, req.ws.id, req.user.id, { copyQuestions: true, reuseQuestions: true, status: 'published' });
    return { exam: saved, alreadySaved: false };
  });
  if (result.alreadySaved) return res.json({ ...result.exam, alreadySaved: true });
  const saved = result.exam;
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: 'exam.library_save', entity: 'exam', entityId: source.id, data: { savedExamId: saved.id } });
  res.status(201).json(saved);
});

router.get('/', async (req, res) => {
  const params = [req.ws.id];
  // public=1: "Xem toàn bộ kho đề" — toàn bộ đề gốc đã xuất bản (không phải bản sao), trừ workspace hiện tại.
  const publicAll = req.query.public === '1';
  let savedExpr = 'false AS saved';
  let where;
  if (publicAll) {
    params.push(req.user.id);
    const userIdx = params.length;
    where = `e.status = 'published' AND e.workspace_id <> $1 AND e.source_exam_id IS NULL AND e.created_by <> $${userIdx}`;
    savedExpr = `(EXISTS(SELECT 1 FROM exam_bookmarks b WHERE b.exam_id = e.id AND b.user_id = $${userIdx})) AS saved`;
  } else {
    where = `e.workspace_id = $1 AND e.status <> 'archived'`;
  }
  if (!publicAll && req.query.status) {
    params.push(req.query.status);
    where += ` AND e.status = $${params.length}`;
  }
  if (req.query.q) {
    // Tìm theo tên đề hoặc mã đề (DE-XXXXXX, có thể gõ thiếu "DE-" / khoảng trắng / chữ thường)
    params.push(`%${req.query.q}%`, normalizeShareCode(req.query.q));
    where += ` AND (e.title ILIKE $${params.length - 1} OR e.share_code = $${params.length})`;
  }
  if (!publicAll && req.query.mine === '1') {
    params.push(req.user.id);
    where += ` AND e.created_by = $${params.length}`;
  }
  // Lọc theo tab bộ môn (giống /questions): '__none__' nghĩa là "Chưa phân môn".
  if (req.query.subject === '__none__') where += ' AND e.subject IS NULL';
  else if (req.query.subject) {
    params.push(req.query.subject);
    where += ` AND e.subject ILIKE $${params.length}`;
  }
  if (req.query.gradeLevel) {
    params.push(normalizeGrade(req.query.gradeLevel));
    where += ` AND e.grade_level = $${params.length}`;
  }
  if (req.query.assessmentType) {
    params.push(req.query.assessmentType);
    where += ` AND e.assessment_type = $${params.length}`;
  }
  const COLS = `e.*, u.full_name AS created_by_name,
            (SELECT count(*) FROM exam_questions eq WHERE eq.exam_id = e.id) AS question_count,
            (SELECT COALESCE(sum(points),0) FROM exam_questions eq WHERE eq.exam_id = e.id) AS total_points`;
  // Phân trang limit/offset (mặc định 300 để giữ tương thích nơi gọi cũ); total đếm theo đúng bộ lọc đang áp dụng.
  const limit = Math.min(Math.max(Number(req.query.limit) || 300, 1), 300);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const { rows: cntRows } = await query(`SELECT count(*)::int AS n FROM exams e WHERE ${where}`, params);
  const total = cntRows[0].n;
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT ${COLS}, ${savedExpr},
            (SELECT count(*) FROM assignments a WHERE a.exam_id = e.id AND a.workspace_id = e.workspace_id) AS assignment_count
       FROM exams e LEFT JOIN users u ON u.id = e.created_by
      WHERE ${where} ORDER BY e.updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  // Đề đã "Lưu" (của người khác, đã xuất bản): hiện cùng Kho đề, không sao chép.
  // Chế độ public=1 đã gồm sẵn đề công khai trong danh sách chính, không gộp riêng nữa.
  let saved = [];
  if (offset === 0 && !publicAll && req.query.mine !== '1' && (!req.query.status || req.query.status === 'published')) {
    const sp = [req.user.id, req.ws.id];
    let sw = '';
    if (req.query.q) { sp.push(`%${req.query.q}%`, normalizeShareCode(req.query.q)); sw = ` AND (e.title ILIKE $3 OR e.share_code = $4)`; }
    if (req.query.subject === '__none__') sw += ' AND e.subject IS NULL';
    else if (req.query.subject) { sp.push(req.query.subject); sw += ` AND e.subject ILIKE $${sp.length}`; }
    if (req.query.gradeLevel) { sp.push(normalizeGrade(req.query.gradeLevel)); sw += ` AND e.grade_level = $${sp.length}`; }
    if (req.query.assessmentType) { sp.push(req.query.assessmentType); sw += ` AND e.assessment_type = $${sp.length}`; }
    saved = (await query(
      `SELECT ${COLS}, true AS saved, b.created_at AS saved_at,
              (SELECT count(*) FROM assignments a WHERE a.exam_id = e.id AND a.workspace_id = $2) AS assignment_count
         FROM exam_bookmarks b JOIN exams e ON e.id = b.exam_id LEFT JOIN users u ON u.id = e.created_by
        WHERE b.user_id = $1 AND e.workspace_id <> $2 AND e.status = 'published'${sw}
        ORDER BY b.created_at DESC LIMIT 300`,
      sp,
    )).rows;
  }
  // Số lượt làm mỗi đề (tự ôn tập + bài nộp bài giao) để hiện badge trên thẻ đề.
  const all = [...rows, ...saved];
  const taken = await participationCounts(all.map((r) => r.id));
  for (const r of all) r.taken_count = taken.get(r.id) || 0;
  res.json({ items: all, total });
});

// Số đề theo từng bộ môn — cho thanh tab bộ môn ở Kho đề (gồm cả đề đã lưu của người khác).
router.get('/subject-counts', async (req, res) => {
  // public=1: số đề đã xuất bản theo bộ môn trên toàn thư viện công khai (khi bật "Xem toàn bộ kho đề").
  if (req.query.public === '1') {
    const { rows } = await query(
      `SELECT subject, count(*)::int AS n FROM exams
        WHERE status = 'published' AND workspace_id <> $1 AND source_exam_id IS NULL AND created_by <> $2
        GROUP BY subject`,
      [req.ws.id, req.user.id],
    );
    return res.json(rows);
  }
  const { rows } = await query(
    `SELECT subject, count(*)::int AS n FROM (
       SELECT subject FROM exams WHERE workspace_id = $1 AND status <> 'archived'
       UNION ALL
       SELECT e.subject FROM exam_bookmarks b JOIN exams e ON e.id = b.exam_id
        WHERE b.user_id = $2 AND e.workspace_id <> $1 AND e.status = 'published'
     ) x GROUP BY subject`,
    [req.ws.id, req.user.id],
  );
  res.json(rows);
});

// ---------- Thống kê làm đề (hiển thị khi hover trên Kho đề) ----------
// Mọi lượt làm đều quy về thang 10: tự ôn tập (score/max_score) hoặc bài giao (điểm chốt/AI trên điểm tối đa).
const SCORED_SELF_STUDY = `status = 'COMPLETED' AND score IS NOT NULL AND max_score > 0`;
const SCORED_SUBMISSION = `s.status IN ('submitted','ai_processing','ai_suggested','graded') AND s.max_score > 0 AND COALESCE(s.final_score, s.auto_score) IS NOT NULL`;
// Dải điểm thang 10, dùng chung cách chia với "Phổ điểm toàn bài" của bài giao.
const SCORE_BANDS = [
  { key: '0-2', min: 0, max: 2 }, { key: '2-4', min: 2, max: 4 }, { key: '4-5', min: 4, max: 5 },
  { key: '5-6.5', min: 5, max: 6.5 }, { key: '6.5-8', min: 6.5, max: 8 }, { key: '8-10', min: 8, max: 10.0001 },
];
const TOP_PERCENTS = [10, 20, 50];
const round1 = (n) => Math.round(Number(n) * 10) / 10;

// Số lượt làm của nhiều đề một lúc (badge trong danh sách Kho đề).
async function participationCounts(examIds) {
  const counts = new Map();
  if (!examIds.length) return counts;
  const [ss, sub] = await Promise.all([
    query(`SELECT exam_id, count(*)::int AS n FROM self_study_attempts WHERE exam_id = ANY($1::uuid[]) AND ${SCORED_SELF_STUDY} GROUP BY exam_id`, [examIds]),
    query(`SELECT a.exam_id, count(*)::int AS n FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE a.exam_id = ANY($1::uuid[]) AND ${SCORED_SUBMISSION} GROUP BY a.exam_id`, [examIds]),
  ]);
  for (const row of [...ss.rows, ...sub.rows]) counts.set(row.exam_id, (counts.get(row.exam_id) || 0) + row.n);
  return counts;
}

// Phổ điểm (thang 10), trung bình/thấp nhất/cao nhất, vị trí "top X%" và vị trí của người xem nếu tự làm đề.
function scoreStats(scores, ownScores) {
  const n = scores.length;
  const sortedDesc = [...scores].sort((a, b) => b - a);
  const distribution = SCORE_BANDS.map((b) => ({ label: b.key, count: scores.filter((v) => v >= b.min && v < b.max).length }));
  const percentiles = n ? TOP_PERCENTS.map((p) => {
    const threshold = sortedDesc[Math.max(1, Math.ceil((n * p) / 100)) - 1];
    return { p, at_least: threshold, count: scores.filter((v) => v >= threshold).length };
  }) : [];
  let mine = null;
  if (n && ownScores.length) {
    const best = Math.max(...ownScores);
    mine = { score10: best, top_percent: Math.max(1, Math.ceil(((sortedDesc.filter((v) => v > best).length + 1) / n) * 100)) };
  }
  return {
    taken: n,
    average: n ? round1(scores.reduce((a, b) => a + b, 0) / n) : null,
    min: n ? Math.min(...scores) : null,
    max: n ? Math.max(...scores) : null,
    distribution, percentiles, mine,
  };
}

// Thống kê một đề: chủ đề trong kho, đề đã xuất bản, hoặc đề người xem đã lưu đều xem được (số liệu ẩn danh).
router.get('/:id/stats', async (req, res) => {
  const visible = (await query(
    `SELECT e.id FROM exams e WHERE e.id = $1
       AND (e.workspace_id = $2 OR e.status = 'published'
            OR EXISTS(SELECT 1 FROM exam_bookmarks b WHERE b.exam_id = e.id AND b.user_id = $3))`,
    [req.params.id, req.ws.id, req.user.id],
  )).rows[0];
  if (!visible) throw notFound('EXAM_NOT_FOUND');
  const [ss, sub] = await Promise.all([
    query(`SELECT user_id, round(score / max_score * 10, 1) AS score10 FROM self_study_attempts WHERE exam_id = $1 AND ${SCORED_SELF_STUDY}`, [req.params.id]),
    query(`SELECT s.student_id, round(COALESCE(s.final_score, s.auto_score) / s.max_score * 10, 1) AS score10 FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE a.exam_id = $1 AND ${SCORED_SUBMISSION}`, [req.params.id]),
  ]);
  const scores = [...ss.rows, ...sub.rows].map((x) => Number(x.score10)).filter((v) => Number.isFinite(v));
  const own = ss.rows.filter((x) => x.user_id === req.user.id).map((x) => Number(x.score10)).filter((v) => Number.isFinite(v));
  res.json(scoreStats(scores, own));
});

/** "de-ab 12cd" → "DE-AB12CD"; null nếu không giống mã đề. */
export function normalizeShareCode(raw) {
  const v = String(raw || '').toUpperCase().replace(/[\s-]/g, '');
  const body = v.startsWith('DE') ? v.slice(2) : v;
  return /^[A-Z0-9]{6}$/.test(body) ? `DE-${body}` : null;
}

/** Đề tra được bằng mã: đề của không gian hiện tại, hoặc đề ĐÃ XUẤT BẢN của bất kỳ ai. */
async function sharedExamByCode(req, raw) {
  const code = normalizeShareCode(raw);
  if (!code) throw badRequest('SHARE_CODE_INVALID', 'Mã đề có dạng DE-XXXXXX');
  const { rows } = await query(
    `SELECT e.*, u.full_name AS created_by_name, w.name AS workspace_name,
            (SELECT count(*)::int FROM exam_questions eq WHERE eq.exam_id = e.id) AS question_count,
            (SELECT COALESCE(sum(points),0) FROM exam_questions eq WHERE eq.exam_id = e.id) AS total_points,
            (SELECT count(*)::int FROM exams c WHERE c.source_exam_id = e.id) AS copy_count
       FROM exams e LEFT JOIN users u ON u.id = e.created_by LEFT JOIN workspaces w ON w.id = e.workspace_id
      WHERE e.share_code = $1 AND (e.workspace_id = $2 OR e.status = 'published')`,
    [code, req.ws.id],
  );
  if (!rows[0]) throw notFound('SHARED_EXAM_NOT_FOUND', 'Không tìm thấy đề đã xuất bản với mã này');
  return rows[0];
}

// Xem trước đề được chia sẻ bằng mã (chỉ giáo viên có quyền soạn đề).
router.get('/shared/:code', requirePerm('exam.manage'), async (req, res) => {
  const exam = await sharedExamByCode(req, req.params.code);
  const questions = await loadExamQuestions({ query }, exam.id);
  res.json({
    exam: {
      id: exam.id, share_code: exam.share_code, title: exam.title, subject: exam.subject, grade_level: exam.grade_level, kind: exam.kind,
      description: exam.description, duration_minutes: exam.duration_minutes, status: exam.status, question_count: exam.question_count,
      total_points: exam.total_points, copy_count: exam.copy_count, created_by_name: exam.created_by_name, updated_at: exam.updated_at,
      mine: exam.workspace_id === req.ws.id,
      saved: !!(await query(`SELECT 1 FROM exam_bookmarks WHERE user_id = $1 AND exam_id = $2`, [req.user.id, exam.id])).rows[0],
    },
    questions,
  });
});

// "Lưu đề": đánh dấu đề (không sao chép) để hiện trong Kho đề của mình; bỏ lưu bất kỳ lúc nào.
router.post('/shared/:code/save', requirePerm('exam.manage'), async (req, res) => {
  const exam = await sharedExamByCode(req, req.params.code);
  if (exam.workspace_id === req.ws.id) throw badRequest('EXAM_ALREADY_MINE', 'Đề này đã có trong kho của bạn');
  const existing = await query(`SELECT * FROM exams WHERE workspace_id=$1 AND source_exam_id=$2 AND created_by=$3 ORDER BY created_at LIMIT 1`, [req.ws.id, exam.id, req.user.id]);
  if (existing.rows[0]) return res.json({ saved: true, exam_id: existing.rows[0].id, alreadySaved: true });
  const saved = await tx((c) => copyExam(c, exam, req.ws.id, req.user.id, { copyQuestions: true, reuseQuestions: true, status: 'published' }));
  res.status(201).json({ saved: true, exam_id: saved.id });
});

router.delete('/saved/:examId', async (req, res) => {
  await query(`DELETE FROM exam_bookmarks WHERE user_id = $1 AND exam_id = $2`, [req.user.id, req.params.examId]);
  res.json({ saved: false });
});

// Sao chép đề được chia sẻ về kho đề của không gian hiện tại (kèm câu hỏi vào ngân hàng câu hỏi).
router.post('/shared/:code/copy', requirePerm('exam.manage', 'question.manage'), async (req, res) => {
  const exam = await sharedExamByCode(req, req.params.code);
  const copy = await tx((c) => copyExam(c, exam, req.ws.id, req.user.id, { copyQuestions: true }));
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: 'exam.copy_by_code', entity: 'exam', entityId: exam.id, data: { code: exam.share_code, newId: copy.id } });
  res.status(201).json(copy);
});

router.post('/', requirePerm('exam.manage'), async (req, res) => {
  const d = validate(examInfoSchema, req.body);
  const gradeLevel = normalizeGrade(d.gradeLevel);
  const subject = await resolveSubject({ query }, { subjectId: d.subjectId, subject: d.subject, gradeLevel, required: true });
  const { rows } = await query(
    `INSERT INTO exams(workspace_id, title, subject, grade_level, kind, description, duration_minutes, shuffle_questions, created_by, subject_id, assessment_type, content_origin)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [req.ws.id, d.title, subject.name, gradeLevel, d.kind, d.description ?? null, d.durationMinutes ?? null, d.shuffleQuestions ?? false, req.user.id, subject.id, d.assessmentType, req.user.isSystemAdmin ? 'ADMIN' : 'USER'],
  );
  res.status(201).json(rows[0]);
});

// Tạo đề từ danh sách câu hỏi mới (dùng cho "Tạo đề bằng AI"):
// lưu từng câu vào ngân hàng câu hỏi rồi tạo đề NHÁP chứa các câu đó — trong một transaction.
router.post('/from-questions', requirePerm('exam.manage', 'question.manage'), async (req, res) => {
  const { exam: info, questions } = validate(
    z.object({ exam: examInfoSchema, questions: z.array(z.any()).min(1).max(60) }),
    req.body,
  );
  const parsed = questions.map((q) => validate(questionSchema, q));
  const exam = await tx(async (c) => {
    const gradeLevel = normalizeGrade(info.gradeLevel);
    const subject = await resolveSubject(c, { subjectId: info.subjectId, subject: info.subject, gradeLevel, required: true });
    const { rows } = await c.query(
      `INSERT INTO exams(workspace_id, title, subject, grade_level, kind, description, duration_minutes, shuffle_questions, created_by, subject_id, assessment_type, content_origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'AI') RETURNING *`,
      [req.ws.id, info.title, subject.name, gradeLevel, info.kind, info.description ?? null, info.durationMinutes ?? null, info.shuffleQuestions ?? false, req.user.id, subject.id, info.assessmentType],
    );
    let pos = 1;
    for (const q of parsed) {
      const created = await createQuestion(c, req.ws.id, req.user.id, { ...q, subject: subject.name, gradeLevel }, null, 'AI');
      await c.query(`INSERT INTO exam_questions(exam_id, question_version_id, position, points) VALUES ($1,$2,$3,$4)`, [rows[0].id, created.version.id, pos++, q.points]);
    }
    await audit(c, { workspaceId: req.ws.id, userId: req.user.id, action: 'exam.create_from_questions', entity: 'exam', entityId: rows[0].id, data: { count: parsed.length } });
    return rows[0];
  });
  res.status(201).json(exam);
});

async function getExam(req, id) {
  const { rows } = await query(
    `SELECT e.*,
            EXISTS (SELECT 1 FROM submissions s JOIN assignments a ON a.id = s.assignment_id
                     WHERE a.exam_id = e.id AND s.status <> 'in_progress') AS locked,
            (SELECT count(*) FROM assignments a WHERE a.exam_id = e.id) AS assignment_count
       FROM exams e WHERE e.id = $1 AND e.workspace_id = $2`,
    [id, req.ws.id],
  );
  if (!rows[0]) throw notFound('EXAM_NOT_FOUND');
  return rows[0];
}

function assertCanEdit(req, exam) {
  if (!req.can('exam.manage')) throw forbidden('PERMISSION_DENIED');
  if (exam.created_by !== req.user.id && !req.can('exam.approve')) throw forbidden('NOT_EXAM_OWNER');
}

router.get('/:id', async (req, res) => {
  const exam = await getExam(req, req.params.id);
  const questions = await loadExamQuestions({ query }, exam.id);
  res.json({
    ...exam,
    questions,
    total_points: questions.reduce((s, q) => s + Number(q.points), 0),
    can_edit: req.can('exam.manage') && (exam.created_by === req.user.id || req.can('exam.approve')),
  });
});

router.patch('/:id', async (req, res) => {
  const exam = await getExam(req, req.params.id);
  assertCanEdit(req, exam);
  const d = validate(examInfoSchema.partial(), req.body);
  const gradeLevel = d.gradeLevel !== undefined ? normalizeGrade(d.gradeLevel) : exam.grade_level;
  const subject = (d.subject !== undefined || d.subjectId !== undefined || d.gradeLevel !== undefined)
    ? await resolveSubject({ query }, { subjectId: d.subjectId ?? (d.subject === undefined ? exam.subject_id : null), subject: d.subject ?? exam.subject, gradeLevel, required: true })
    : null;
  const { rows } = await query(
    `UPDATE exams SET title = COALESCE($2,title), subject = COALESCE($3,subject), grade_level = COALESCE($4,grade_level),
            kind = COALESCE($5,kind), description = COALESCE($6,description), duration_minutes = COALESCE($7,duration_minutes),
            shuffle_questions = COALESCE($8,shuffle_questions), subject_id = COALESCE($9,subject_id), assessment_type = COALESCE($10,assessment_type),
            show_score_comment_box = COALESCE($11,show_score_comment_box), updated_at = now()
      WHERE id = $1 RETURNING *`,
    [exam.id, d.title ?? null, subject?.name ?? null, d.gradeLevel !== undefined ? gradeLevel : null, d.kind ?? null, d.description ?? null, d.durationMinutes ?? null, d.shuffleQuestions ?? null, subject?.id ?? null, d.assessmentType ?? null, d.showScoreCommentBox ?? null],
  );
  res.json(rows[0]);
});

const questionsSchema = z.object({
  items: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        questionVersionId: z.string().uuid().nullish(),
        points: z.number().min(0).max(100),
      }),
    )
    .max(200),
});

// Thay toàn bộ danh sách câu hỏi trong đề. Bị khóa khi đã có học sinh nộp bài.
router.put('/:id/questions', async (req, res) => {
  const exam = await getExam(req, req.params.id);
  assertCanEdit(req, exam);
  if (exam.locked) throw conflict('EXAM_LOCKED', 'Exam already has submissions; duplicate it to edit');
  const { items } = validate(questionsSchema, req.body);
  await tx(async (c) => {
    await c.query('DELETE FROM exam_questions WHERE exam_id = $1', [exam.id]);
    let pos = 1;
    for (const it of items) {
      const { rows } = await c.query(
        `SELECT qv.id FROM questions q JOIN question_versions qv ON qv.question_id = q.id
          WHERE q.id = $1 AND q.workspace_id = $2
            AND (CASE WHEN $3::uuid IS NULL THEN qv.version = q.current_version ELSE qv.id = $3 END)`,
        [it.questionId, req.ws.id, it.questionVersionId || null],
      );
      if (!rows[0]) throw badRequest('QUESTION_NOT_FOUND');
      await c.query(`INSERT INTO exam_questions(exam_id, question_version_id, position, points) VALUES ($1,$2,$3,$4)`, [exam.id, rows[0].id, pos++, it.points]);
    }
    const back = exam.status === 'published' && req.ws.settings?.requireExamApproval && !req.can('exam.approve');
    await c.query(`UPDATE exams SET updated_at = now() ${back ? `, status = 'draft'` : ''} WHERE id = $1`, [exam.id]);
  });
  res.json({ ok: true });
});

router.post('/:id/publish', async (req, res) => {
  const exam = await getExam(req, req.params.id);
  assertCanEdit(req, exam);
  const n = await query('SELECT count(*) AS n FROM exam_questions WHERE exam_id = $1', [exam.id]);
  if (!n.rows[0].n) throw badRequest('EXAM_EMPTY');
  const needReview = req.ws.settings?.requireExamApproval && !req.can('exam.approve');
  const status = needReview ? 'pending_review' : 'published';
  await query(`UPDATE exams SET status = $2, published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END, updated_at = now() WHERE id = $1`, [exam.id, status]);
  if (needReview) {
    const { rows } = await query(
      `SELECT DISTINCT m.user_id FROM workspace_members m JOIN role_permissions rp ON rp.role_id = m.role_id
        WHERE m.workspace_id = $1 AND m.status = 'active' AND rp.permission_key = 'exam.approve'`,
      [req.ws.id],
    );
    await notify(null, {
      userIds: rows.map((r) => r.user_id),
      workspaceId: req.ws.id,
      type: 'exam_review',
      title: `Đề "${exam.title}" chờ duyệt`,
      link: `/exams/${exam.id}`,
    });
  }
  res.json({ status });
});

router.post('/:id/review', requirePerm('exam.approve'), async (req, res) => {
  const exam = await getExam(req, req.params.id);
  const { approve, note } = validate(z.object({ approve: z.boolean(), note: z.string().max(1000).nullish() }), req.body);
  const status = approve ? 'published' : 'draft';
  await query(`UPDATE exams SET status = $2, reviewed_by = $3, reviewed_at = now(), published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END, updated_at = now() WHERE id = $1`, [exam.id, status, req.user.id]);
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: approve ? 'exam.approve' : 'exam.reject', entity: 'exam', entityId: exam.id, data: { note } });
  await notify(null, {
    userIds: [exam.created_by],
    workspaceId: req.ws.id,
    type: 'exam_review',
    title: approve ? `Đề "${exam.title}" đã được duyệt` : `Đề "${exam.title}" cần chỉnh sửa`,
    body: note || null,
    link: `/exams/${exam.id}`,
  });
  res.json({ status });
});

router.post('/:id/unpublish', async (req, res) => {
  const exam = await getExam(req, req.params.id);
  assertCanEdit(req, exam);
  if (Number(exam.assignment_count) > 0) throw conflict('EXAM_ASSIGNED');
  await query(`UPDATE exams SET status = 'draft', updated_at = now() WHERE id = $1`, [exam.id]);
  res.json({ status: 'draft' });
});

/** Nhân bản đề (trong cùng hoặc sang workspace khác). */
async function copyExam(c, exam, targetWsId, userId, { copyQuestions, reuseQuestions = false, status = 'draft' }) {
  const { rows } = await c.query(
    `INSERT INTO exams(workspace_id, title, subject, grade_level, kind, description, duration_minutes, shuffle_questions, source_exam_id, created_by, subject_id, assessment_type, content_origin, status, published_at, show_score_comment_box)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CASE WHEN $14='published' THEN now() END,$15) RETURNING *`,
    [targetWsId, exam.title, exam.subject, exam.grade_level, exam.kind, exam.description, exam.duration_minutes, exam.shuffle_questions, exam.id, userId, exam.subject_id ?? null, exam.assessment_type || 'OTHER', exam.content_origin || 'USER', status, !!exam.show_score_comment_box],
  );
  const qs = await c.query(
    `SELECT eq.points, eq.position, qv.id AS version_id, qv.*, q.type, q.subject, q.subject_id, q.grade_level, q.topic, q.difficulty, q.tags, q.content_origin, q.source_question_id, q.id AS qid
       FROM exam_questions eq JOIN question_versions qv ON qv.id = eq.question_version_id JOIN questions q ON q.id = qv.question_id
      WHERE eq.exam_id = $1 ORDER BY eq.position`,
    [exam.id],
  );
  for (const q of qs.rows) {
    let versionId = q.version_id;
    if (copyQuestions) {
      const sourceId = q.source_question_id || q.qid;
      const reused = reuseQuestions ? (await c.query(
        `SELECT qv.id FROM questions mine JOIN question_versions qv ON qv.question_id=mine.id AND qv.version=mine.current_version
          WHERE mine.workspace_id=$1 AND mine.source_question_id=$2 AND NOT mine.archived ORDER BY mine.created_at LIMIT 1`, [targetWsId, sourceId])).rows[0] : null;
      if (reused) versionId = reused.id;
      else {
        const created = await createQuestion(c, targetWsId, userId, versionToInput(q), sourceId, q.content_origin || exam.content_origin || 'USER');
        versionId = created.version.id;
      }
    }
    await c.query(`INSERT INTO exam_questions(exam_id, question_version_id, position, points) VALUES ($1,$2,$3,$4)`, [rows[0].id, versionId, q.position, q.points]);
  }
  return rows[0];
}

router.post('/:id/duplicate', requirePerm('exam.manage'), async (req, res) => {
  const exam = await getExam(req, req.params.id);
  const copy = await tx((c) => copyExam(c, { ...exam, title: `${exam.title} (bản sao)` }, req.ws.id, req.user.id, { copyQuestions: false }));
  res.status(201).json(copy);
});

router.post('/:id/copy-to', requirePerm('content.share'), async (req, res) => {
  const { workspaceId } = validate(z.object({ workspaceId: z.string().uuid() }), req.body);
  if (workspaceId === req.ws.id) throw badRequest('SAME_WORKSPACE');
  await assertTargetWorkspace(req.user.id, workspaceId, 'exam.manage');
  const exam = await getExam(req, req.params.id);
  const copy = await tx((c) => copyExam(c, exam, workspaceId, req.user.id, { copyQuestions: true }));
  await audit(null, { workspaceId: req.ws.id, userId: req.user.id, action: 'exam.copy_to', entity: 'exam', entityId: exam.id, data: { target: workspaceId, newId: copy.id } });
  res.status(201).json({ id: copy.id });
});

router.delete('/:id', async (req, res) => {
  const exam = await getExam(req, req.params.id);
  assertCanEdit(req, exam);
  if (Number(exam.assignment_count) > 0) {
    await query(`UPDATE exams SET status = 'archived', updated_at = now() WHERE id = $1`, [exam.id]);
    return res.json({ archived: true });
  }
  await query('DELETE FROM exams WHERE id = $1', [exam.id]);
  res.json({ deleted: true });
});

// Tải tờ đề (DOCX theo mẫu trường / PDF) kèm "Hướng dẫn chấm và đáp án" lấy từ dữ liệu đã lưu.
// KHÔNG gọi AI khi xuất file (nhanh, không tốn lượt AI). ?format=docx|pdf
router.get('/:id/export', requirePerm('exam.manage'), async (req, res) => {
  const exam = await getExam(req, req.params.id);
  const format = req.query.format === 'pdf' ? 'pdf' : 'docx';
  const paper = await buildExamPaper({ exam });
  const buffer = format === 'pdf' ? await buildExamPaperPdf(paper) : await buildExamPaperDocx(paper);
  const type = format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const utf8Name = encodeURIComponent(`${exam.title || 'de-thi'}.${format}`);
  res.set('Access-Control-Expose-Headers', 'Content-Disposition, X-Answer-Key-Error');
  if (paper.answerKeyError) res.set('X-Answer-Key-Error', paper.answerKeyError);
  res.type(type).set('Content-Disposition', `attachment; filename="${paper.fileBase}.${format}"; filename*=UTF-8''${utf8Name}`).send(buffer);
});

export default router;
