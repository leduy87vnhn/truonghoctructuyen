// "Chấm bài tự do" (trang Trợ lý): chụp ảnh bài làm → AI chấm và phân tích. Dùng hạn mức "Chấm bài từ ảnh" của gói.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { badRequest, notFound, validate } from '../lib/http.js';
import { fileToDataUrl, saveFileAssets, uploadImages } from '../lib/uploads.js';
import { selfGradeWork } from '../lib/ai.js';
import { withAiQuota } from '../lib/subscriptionPolicy.js';

const r = Router();
const localeOf = (req) => (req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi');

r.post('/', uploadImages.array('images', 6), async (req, res) => {
  const d = validate(z.object({
    subject: z.string().trim().max(100).nullish(),
    gradeLevel: z.string().trim().max(20).nullish(),
    note: z.string().trim().max(3000).nullish(),
  }), req.body || {});
  if (!req.files?.length) throw badRequest('FILE_REQUIRED', 'Hãy chụp hoặc chọn ít nhất 1 ảnh bài làm');
  const urls = req.files.map((f) => `/uploads/${f.filename}`);
  // Ghi nhận vào file_assets để worker dọn dẹp theo chính sách lưu trữ của gói
  // (FREE 30 ngày / VIP 1 năm / SUPER_VIP không xóa — xem lib/uploadRetention.js).
  await saveFileAssets(req.files, { workspaceId: null, userId: req.user.id });
  const images = [];
  for (let i = 0; i < req.files.length; i += 1) images.push(await fileToDataUrl(urls[i], req.files[i].mimetype));
  let provider = null;
  const result = await withAiQuota({ query }, { accountId: req.user.id, capability: 'GRADE_VISION' }, (route) => {
    provider = route.provider;
    return selfGradeWork({ images, subject: d.subject || null, gradeLevel: d.gradeLevel || null, note: d.note || null, locale: localeOf(req), route });
  });
  const { rows } = await query(
    `INSERT INTO self_grading_sessions(user_id, subject, grade_level, note, images, result, provider) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, created_at`,
    [req.user.id, d.subject || result.subject || null, d.gradeLevel || result.grade_level || null, d.note || null, urls, JSON.stringify(result), provider],
  );
  res.status(201).json({ id: rows[0].id, created_at: rows[0].created_at, images: urls, ...result });
});

r.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT id, subject, grade_level, created_at, images[1] AS thumb, (result->>'score_10')::numeric AS score_10, result->>'summary' AS summary
       FROM self_grading_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json(rows);
});

r.get('/:id', async (req, res) => {
  const { rows } = await query(`SELECT * FROM self_grading_sessions WHERE id = $1 AND user_id = $2`, [req.params.id, req.user.id]);
  if (!rows[0]) throw notFound('SELF_GRADING_NOT_FOUND');
  const s = rows[0];
  res.json({ id: s.id, created_at: s.created_at, images: s.images, note: s.note, ...s.result });
});

r.delete('/:id', async (req, res) => {
  await query(`DELETE FROM self_grading_sessions WHERE id = $1 AND user_id = $2`, [req.params.id, req.user.id]);
  res.json({ ok: true });
});

export default r;
