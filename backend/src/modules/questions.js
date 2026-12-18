import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { badRequest, forbidden, notFound, validate } from '../lib/http.js';
import { normalizeGrade, resolveSubject } from '../lib/subjects.js';
import { scaleSteps } from '../lib/ai.js';
import { normalizeIllustrationValue, renderFigure } from '../lib/figures/index.js';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { uploadImages } from '../lib/uploads.js';

const router = Router();

const optionSchema = z.object({ id: z.string().min(1).max(5), text: z.string().max(2000) });
const legacyIllustrationSchema = z.object({
  width: z.number().min(200).max(800).default(480), height: z.number().min(120).max(600).default(280),
  lines: z.array(z.object({ x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), label: z.string().max(30).optional() })).max(30).default([]),
  circles: z.array(z.object({ cx: z.number(), cy: z.number(), r: z.number().positive(), label: z.string().max(30).optional() })).max(15).default([]),
  labels: z.array(z.object({ x: z.number(), y: z.number(), text: z.string().max(80) })).max(30).default([]),
});
// Hình minh họa: dựng từ mô tả (server tự vẽ SVG), ảnh cắt từ đề gốc, hoặc dạng tọa độ cũ
const illustrationSchema = z.union([
  z.object({ type: z.literal('figure'), spec: z.string().trim().min(1).max(4000), kind: z.enum(['plane', 'space', 'plot', 'vartable']).nullish(), caption: z.string().max(200).nullish() }),
  z.object({ type: z.literal('image'), url: z.string().max(300), width: z.number().nullish(), height: z.number().nullish(), caption: z.string().max(200).nullish() }),
  legacyIllustrationSchema,
]).nullish();

export const questionSchema = z
  .object({
    type: z.enum(['single_choice', 'multiple_choice', 'true_false', 'short_answer', 'essay']),
    content: z.string().trim().min(1).max(10000),
    options: z.array(optionSchema).max(10).default([]),
    correctAnswer: z.any().nullish(),
    explanation: z.string().max(5000).nullish(),
    rubric: z.string().max(5000).nullish(),
    points: z.number().positive().max(100).default(1),
    subject: z.string().trim().max(100).nullish(),
    subjectId: z.string().uuid().nullish(),
    gradeLevel: z.string().trim().max(50).nullish(),
    topic: z.string().trim().max(200).nullish(),
    difficulty: z.enum(['recognition', 'comprehension', 'application_low', 'application_high']).default('comprehension'),
    tags: z.array(z.string().max(50)).max(20).default([]),
    // Lời giải từng bước (câu tự luận) do AI sinh lúc tạo câu hỏi/đề — dùng làm đáp án khi xuất PDF/DOCX
    answerSteps: z.array(z.object({ content: z.string().max(3000), points: z.number().min(0).max(100) })).max(40).optional(),
    illustration: illustrationSchema,
  })
  .superRefine((q, ctx) => {
    const ids = q.options.map((o) => o.id);
    const bad = (m) => ctx.addIssue({ code: 'custom', message: m, path: ['correctAnswer'] });
    if (q.type === 'single_choice') {
      if (q.options.length < 2) bad('At least 2 options');
      if (!ids.includes(String(q.correctAnswer))) bad('Correct answer must be one of the options');
    }
    if (q.type === 'multiple_choice') {
      if (q.options.length < 2) bad('At least 2 options');
      if (!Array.isArray(q.correctAnswer) || !q.correctAnswer.length || !q.correctAnswer.every((a) => ids.includes(String(a)))) {
        bad('Correct answers must be options');
      }
    }
    if (q.type === 'true_false' && typeof q.correctAnswer !== 'boolean') bad('Correct answer must be true/false');
    if (q.type === 'short_answer') {
      if (!Array.isArray(q.correctAnswer) || !q.correctAnswer.filter((s) => String(s).trim()).length) bad('Accepted answers required');
    }
  });

function normalizeForSave(d, { lenient = false } = {}) {
  let correct = d.correctAnswer ?? null;
  if (d.type === 'essay') correct = null;
  if (d.type === 'short_answer') correct = correct.map((s) => String(s).trim()).filter(Boolean);
  if (d.type === 'single_choice') correct = String(correct);
  if (d.type === 'multiple_choice') correct = [...new Set(correct.map(String))].sort();
  const options = ['single_choice', 'multiple_choice'].includes(d.type) ? d.options : [];
  let illustration = null;
  try {
    illustration = normalizeIllustrationValue(d.illustration, { strict: !lenient });
  } catch (e) {
    throw badRequest('FIGURE_INVALID', `Hình minh họa chưa đúng: ${e.message}`);
  }
  return { ...d, correctAnswer: correct, options, illustration };
}

/** Tạo câu hỏi + phiên bản 1. Dùng chung cho tạo đơn lẻ, tạo hàng loạt, sao chép. */
/**
 * Môn/khối của câu hỏi: câu mới phải chọn môn trong danh mục (không bắt buộc chọn);
 * khi sao chép (lenient) thì giữ nguyên dữ liệu cũ nếu không ghép được vào danh mục.
 */
export async function questionSubject(db, d, { lenient = false } = {}) {
  if (lenient) {
    const s = await resolveSubject(db, { subjectId: d.subjectId, subject: d.subject }).catch(() => null);
    return { subject: s?.name ?? d.subject ?? null, subjectId: s?.id ?? null, gradeLevel: d.gradeLevel ?? null };
  }
  const gradeLevel = normalizeGrade(d.gradeLevel);
  const s = await resolveSubject(db, { subjectId: d.subjectId, subject: d.subject, gradeLevel });
  return { subject: s?.name ?? null, subjectId: s?.id ?? null, gradeLevel };
}

export async function createQuestion(db, wsId, userId, raw, sourceQuestionId = null, contentOrigin = 'USER') {
  const d = normalizeForSave(raw, { lenient: !!sourceQuestionId });
  const sub = await questionSubject(db, d, { lenient: !!sourceQuestionId });
  const { rows } = await db.query(
    `INSERT INTO questions(workspace_id, type, subject, grade_level, topic, difficulty, tags, source_question_id, created_by, subject_id, content_origin)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [wsId, d.type, sub.subject, sub.gradeLevel, d.topic ?? null, d.difficulty, d.tags || [], sourceQuestionId, userId, sub.subjectId, contentOrigin],
  );
  const v = await db.query(
    `INSERT INTO question_versions(question_id, version, content, options, correct_answer, explanation, rubric, default_points, created_by, illustration)
     VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [rows[0].id, d.content, JSON.stringify(d.options), JSON.stringify(d.correctAnswer), d.explanation ?? null, d.rubric ?? null, d.points, userId, d.illustration ? JSON.stringify(d.illustration) : null],
  );
  await saveAnswerSteps(db, v.rows[0].id, d, userId);
  return { ...rows[0], version: v.rows[0] };
}

const SELECT_Q = `
  SELECT q.*, qv.id AS version_id, qv.content, qv.options, qv.correct_answer, qv.explanation, qv.rubric, qv.default_points, qv.illustration,
         u.full_name AS created_by_name,
         (SELECT count(DISTINCT eq.exam_id) FROM exam_questions eq JOIN question_versions v2 ON v2.id = eq.question_version_id
           WHERE v2.question_id = q.id) AS used_in_exams
    FROM questions q
    JOIN question_versions qv ON qv.question_id = q.id AND qv.version = q.current_version
    LEFT JOIN users u ON u.id = q.created_by`;

router.get('/', async (req, res) => {
  const { q, type, subject, gradeLevel, topic, difficulty } = req.query;
  const params = [req.ws.id];
  const where = ['q.workspace_id = $1', 'NOT q.archived'];
  const add = (cond, val) => {
    params.push(val);
    where.push(cond.replace('?', `$${params.length}`));
  };
  if (q) {
    params.push(`%${q}%`);
    where.push(`(qv.content ILIKE $${params.length} OR q.topic ILIKE $${params.length})`);
  }
  if (type) add('q.type = ?', type);
  if (req.query.subjectId) add('q.subject_id = ?', req.query.subjectId);
  if (subject === '__none__') where.push('q.subject IS NULL');
  else if (subject) add('q.subject ILIKE ?', subject);
  if (gradeLevel) add('q.grade_level = ?', gradeLevel);
  if (topic) add('q.topic ILIKE ?', `%${topic}%`);
  if (difficulty) add('q.difficulty = ?', difficulty);
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const { rows } = await query(`${SELECT_Q} WHERE ${where.join(' AND ')} ORDER BY q.updated_at DESC LIMIT ${limit}`, params);
  const facets = await query(
    `SELECT array_remove(array_agg(DISTINCT subject), NULL) AS subjects, array_remove(array_agg(DISTINCT topic), NULL) AS topics,
            array_remove(array_agg(DISTINCT grade_level), NULL) AS grade_levels
       FROM questions WHERE workspace_id = $1 AND NOT archived`,
    [req.ws.id],
  );
  const counts = await query(
    `SELECT subject, count(*)::int AS n FROM questions WHERE workspace_id = $1 AND NOT archived GROUP BY subject`,
    [req.ws.id],
  );
  res.json({ items: rows, facets: { ...facets.rows[0], subject_counts: counts.rows } });
});

// Xem trước hình dựng từ mô tả (trình soạn câu hỏi)
router.post('/figure-preview', async (req, res) => {
  const { spec, kind } = validate(z.object({ spec: z.string().max(4000), kind: z.enum(['plane', 'space', 'plot', 'vartable']).nullish() }), req.body);
  const r = renderFigure(spec, { kind });
  res.json({ kind: r.kind, svg: r.svg, width: r.width, height: r.height, errors: r.errors });
});

// Ảnh minh họa giáo viên tải lên: chuẩn hóa về PNG (xoay theo EXIF, bỏ metadata, tối đa 1400px)
router.post('/illustration-image', requirePerm('question.manage'), uploadImages.single('image'), async (req, res) => {
  if (!req.file) throw badRequest('IMAGE_REQUIRED', 'Vui lòng chọn ảnh');
  try {
    const { data, info } = await sharp(req.file.path).rotate().flatten({ background: '#ffffff' })
      .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    const name = `fig-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.png`;
    await fsp.writeFile(path.join(config.uploadDir, name), data);
    res.status(201).json({ type: 'image', url: `/uploads/${name}`, width: info.width, height: info.height });
  } catch {
    throw badRequest('IMAGE_INVALID', 'Không đọc được ảnh');
  } finally {
    await fsp.unlink(req.file.path).catch(() => {});
  }
});

router.post('/', requirePerm('question.manage'), async (req, res) => {
  const d = validate(questionSchema, req.body);
  const q = await tx((c) => createQuestion(c, req.ws.id, req.user.id, d, null, req.user.isSystemAdmin ? 'ADMIN' : 'USER'));
  res.status(201).json(q);
});

router.post('/bulk', requirePerm('question.manage'), async (req, res) => {
  const body = validate(z.object({ questions: z.array(z.any()).min(1).max(50), generatedByAi: z.boolean().default(false) }), req.body);
  const list = body.questions;
  const parsed = list.map((x) => validate(questionSchema, x));
  const created = await tx(async (c) => {
    const out = [];
    for (const d of parsed) out.push(await createQuestion(c, req.ws.id, req.user.id, d, null, body.generatedByAi ? 'AI' : (req.user.isSystemAdmin ? 'ADMIN' : 'USER')));
    return out;
  });
  res.status(201).json({ created: created.length, ids: created.map((q) => q.id) });
});

async function getQuestion(req, id) {
  const { rows } = await query(`${SELECT_Q} WHERE q.id = $1 AND q.workspace_id = $2`, [id, req.ws.id]);
  if (!rows[0]) throw notFound('QUESTION_NOT_FOUND');
  return rows[0];
}

router.get('/:id', async (req, res) => {
  const q = await getQuestion(req, req.params.id);
  const versions = await query(
    `SELECT qv.version, qv.created_at, u.full_name AS created_by_name FROM question_versions qv LEFT JOIN users u ON u.id = qv.created_by
      WHERE qv.question_id = $1 ORDER BY qv.version DESC`,
    [q.id],
  );
  res.json({ ...q, versions: versions.rows });
});

// Sửa câu hỏi = tạo phiên bản mới. Đề đã giao vẫn giữ phiên bản cũ.
router.put('/:id', requirePerm('question.manage'), async (req, res) => {
  const old = await getQuestion(req, req.params.id);
  const d = normalizeForSave(validate(questionSchema, req.body));
  if (d.type !== old.type) throw badRequest('CANNOT_CHANGE_TYPE');
  const sub = await questionSubject({ query }, d);
  const result = await tx(async (c) => {
    const next = old.current_version + 1;
    const v = await c.query(
      `INSERT INTO question_versions(question_id, version, content, options, correct_answer, explanation, rubric, default_points, created_by, illustration)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [old.id, next, d.content, JSON.stringify(d.options), JSON.stringify(d.correctAnswer), d.explanation ?? null, d.rubric ?? null, d.points, req.user.id, d.illustration ? JSON.stringify(d.illustration) : null],
    );
    await c.query(
      `UPDATE questions SET current_version = $2, subject = $3, grade_level = $4, topic = $5, difficulty = $6, tags = $7, subject_id = $8, updated_at = now() WHERE id = $1`,
      [old.id, next, sub.subject, sub.gradeLevel, d.topic ?? null, d.difficulty, d.tags || [], sub.subjectId],
    );
    // Cập nhật sang phiên bản mới cho các đề còn NHÁP và chưa được giao
    const upd = await c.query(
      `UPDATE exam_questions eq SET question_version_id = $2
         FROM question_versions qv, exams e
        WHERE eq.question_version_id = qv.id AND qv.question_id = $1 AND e.id = eq.exam_id
          AND e.status = 'draft' AND NOT EXISTS (SELECT 1 FROM assignments a WHERE a.exam_id = e.id)`,
      [old.id, v.rows[0].id],
    );
    return { version: next, updated_draft_exams: upd.rowCount };
  });
  res.json(result);
});

router.delete('/:id', requirePerm('question.manage'), async (req, res) => {
  const q = await getQuestion(req, req.params.id);
  await query('UPDATE questions SET archived = true, updated_at = now() WHERE id = $1', [q.id]);
  res.json({ ok: true });
});

/** Kiểm tra người dùng có quyền ghi vào workspace đích (để sao chép học liệu). */
export async function assertTargetWorkspace(userId, targetWsId, perm) {
  const { rows } = await query(
    `SELECT 1 FROM workspace_members m JOIN role_permissions rp ON rp.role_id = m.role_id
      WHERE m.workspace_id = $1 AND m.user_id = $2 AND m.status = 'active' AND rp.permission_key = $3`,
    [targetWsId, userId, perm],
  );
  if (!rows[0]) throw forbidden('TARGET_WORKSPACE_DENIED');
}

export function versionToInput(row) {
  return {
    type: row.type,
    content: row.content,
    options: row.options,
    correctAnswer: row.correct_answer,
    explanation: row.explanation,
    rubric: row.rubric,
    points: Number(row.default_points),
    subject: row.subject,
    subjectId: row.subject_id || null,
    gradeLevel: row.grade_level,
    topic: row.topic,
    difficulty: row.difficulty,
    tags: row.tags,
    illustration: row.illustration || null,
  };
}

// Sao chép câu hỏi sang không gian khác (bản độc lập, không ảnh hưởng bản gốc)
router.post('/:id/copy-to', requirePerm('content.share'), async (req, res) => {
  const { workspaceId } = validate(z.object({ workspaceId: z.string().uuid() }), req.body);
  if (workspaceId === req.ws.id) throw badRequest('SAME_WORKSPACE');
  await assertTargetWorkspace(req.user.id, workspaceId, 'question.manage');
  const q = await getQuestion(req, req.params.id);
  const created = await tx((c) => createQuestion(c, workspaceId, req.user.id, versionToInput(q), q.id, q.content_origin || 'USER'));
  res.status(201).json({ id: created.id });
});

export default router;

/** Lưu lời giải từng bước của câu tự luận (AI sinh khi tạo câu/đề) làm đáp án cho phiên bản câu hỏi. */
export async function saveAnswerSteps(db, versionId, d, userId) {
  if (d.type !== 'essay' || !Array.isArray(d.answerSteps) || !d.answerSteps.length) return;
  const steps = scaleSteps(d.answerSteps.filter((x) => String(x.content || '').trim()), Number(d.points));
  if (!steps.length) return;
  await db.query(
    `INSERT INTO question_answer_keys(question_version_id, points, answer, steps, model, created_by)
     VALUES ($1,$2,NULL,$3,'ai-generation',$4)
     ON CONFLICT (question_version_id, (COALESCE(points, -1))) DO UPDATE SET steps = EXCLUDED.steps, model = EXCLUDED.model, created_at = now()`,
    [versionId, Number(d.points), JSON.stringify(steps), userId],
  );
}
