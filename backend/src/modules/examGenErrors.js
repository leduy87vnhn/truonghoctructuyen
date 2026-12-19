// Lịch sử lỗi tạo đề: ghi lại mỗi lần tạo đề / nhập đề bị lỗi ở backend, kèm file ma trận Excel
// để quản trị viên tải về, tái hiện và xử lý (trạng thái do admin chuyển).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { config } from '../config.js';
import { notFound, validate } from '../lib/http.js';
import { audit } from '../lib/util.js';

/** File ma trận lưu NGOÀI thư mục /uploads (thư mục đó được phục vụ công khai). */
const MATRIX_DIR = path.resolve(config.uploadDir, '..', 'matrix-files');
const PENDING = path.join(MATRIX_DIR, 'pending'); // vừa tải lên khi đọc ma trận, tự xóa sau 3 ngày
const KEPT = path.join(MATRIX_DIR, 'errors'); // đính kèm lịch sử lỗi, giữ lâu dài
const ID = /^[0-9a-f-]{36}$/;
const PENDING_TTL_MS = 3 * 864e5;

function cleanupPending() {
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(PENDING)) {
      const p = path.join(PENDING, f);
      if (now - fs.statSync(p).mtimeMs > PENDING_TTL_MS) fs.rmSync(p, { force: true });
    }
  } catch { /* thư mục chưa có */ }
}

/** Lưu tạm file ma trận vừa đọc; trả về mã để gửi kèm khi tạo đề. */
export function saveMatrixUpload(file, userId) {
  try {
    fs.mkdirSync(PENDING, { recursive: true });
    cleanupPending();
    const id = crypto.randomUUID();
    fs.writeFileSync(path.join(PENDING, `${id}.xlsx`), file.buffer);
    // multer đọc tên file theo latin1 → đổi lại UTF-8 cho tên tiếng Việt
    let name = String(file.originalname || 'ma-tran.xlsx');
    try { const fixed = Buffer.from(name, 'latin1').toString('utf8'); if (!fixed.includes('\uFFFD')) name = fixed; } catch { /* giữ nguyên */ }
    fs.writeFileSync(path.join(PENDING, `${id}.json`), JSON.stringify({ name, userId }));
    return id;
  } catch (err) {
    console.warn('[exam-errors] không lưu được file ma trận:', err?.message);
    return null;
  }
}

/** Ghi một lần tạo đề lỗi. Không bao giờ ném lỗi (không che lỗi gốc). */
export async function logExamGenError(req, { action, input = {}, err, matrixFileId = null, files = [] }) {
  try {
    let matrixPath = null;
    let matrixName = null;
    if (matrixFileId && ID.test(matrixFileId)) {
      const src = path.join(PENDING, `${matrixFileId}.xlsx`);
      const metaFile = path.join(PENDING, `${matrixFileId}.json`);
      if (fs.existsSync(src)) {
        const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
        if (!meta.userId || meta.userId === req.user?.id) {
          fs.mkdirSync(KEPT, { recursive: true });
          const id = crypto.randomUUID();
          fs.copyFileSync(src, path.join(KEPT, `${id}.xlsx`));
          matrixPath = `${id}.xlsx`;
          matrixName = String(meta.name || 'ma-tran.xlsx').slice(0, 200);
        }
      }
    }
    const status = Number(err?.status || err?.statusCode) || 500;
    const sections = Array.isArray(input.sections) ? input.sections : [];
    const summary = {
      topic: input.topic ? String(input.topic).slice(0, 2000) : undefined,
      notes: input.notes ? String(input.notes).slice(0, 1000) : undefined,
      sections: sections.length ? sections : undefined,
      difficultyCounts: input.difficultyCounts,
      matrixRequirements: Array.isArray(input.matrixRequirements) ? input.matrixRequirements.slice(0, 100) : undefined,
      sourceTextLength: input.sourceText ? String(input.sourceText).length : undefined,
      files: files.length ? files : undefined,
      details: err?.details || undefined,
    };
    await query(
      `INSERT INTO exam_generation_errors(user_id, workspace_id, action, grade_level, subject, exam_kind, assessment_type, title, question_count,
         http_status, error_code, error_message, error_detail, request_summary, matrix_file_path, matrix_file_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [req.user?.id || null, req.ws?.id || null, action, input.gradeLevel ? String(input.gradeLevel).slice(0, 50) : null,
        input.subject ? String(input.subject).slice(0, 100) : null, input.kind ? String(input.kind).slice(0, 30) : null,
        input.assessmentType ? String(input.assessmentType).slice(0, 50) : null, input.title ? String(input.title).slice(0, 200) : null,
        sections.reduce((n, s) => n + (Number(s.count) || 0), 0) || null, status, err?.code ? String(err.code).slice(0, 100) : null,
        `${String(err?.message || err || 'Unknown error')}${err?.details ? ` — ${JSON.stringify(err.details.fieldErrors || err.details)}` : ''}`.slice(0, 4000), status >= 500 && err?.stack ? String(err.stack).split('\n').slice(0, 8).join('\n') : null,
        JSON.stringify(summary), matrixPath, matrixName],
    );
  } catch (logErr) {
    console.error('[exam-errors] không ghi được lịch sử lỗi:', logErr?.message);
  }
}

/** Quản trị: /api/admin/exam-errors */
export const examErrorsAdminRouter = Router();
const STATUSES = ['NEW', 'IN_PROGRESS', 'RESOLVED', 'IGNORED'];

examErrorsAdminRouter.get('/', async (req, res) => {
  const status = STATUSES.includes(String(req.query.status)) ? String(req.query.status) : null;
  const { rows } = await query(
    `SELECT e.*, u.full_name AS user_name, u.email AS user_email, a.full_name AS updated_by_name
       FROM exam_generation_errors e
       LEFT JOIN users u ON u.id = e.user_id
       LEFT JOIN users a ON a.id = e.updated_by
      WHERE ($1::text IS NULL OR e.status = $1)
      ORDER BY e.created_at DESC LIMIT 300`,
    [status],
  );
  const counts = (await query(`SELECT status, count(*)::int n FROM exam_generation_errors GROUP BY status`)).rows;
  res.json({ items: rows.map(({ matrix_file_path: p, ...r }) => ({ ...r, has_matrix: !!p })), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
});

examErrorsAdminRouter.get('/:id/matrix', async (req, res) => {
  if (!ID.test(req.params.id)) throw notFound('NOT_FOUND');
  const row = (await query(`SELECT matrix_file_path, matrix_file_name FROM exam_generation_errors WHERE id=$1`, [req.params.id])).rows[0];
  const file = row?.matrix_file_path && path.join(KEPT, path.basename(row.matrix_file_path));
  if (!file || !fs.existsSync(file)) throw notFound('MATRIX_FILE_NOT_FOUND');
  const name = row.matrix_file_name || 'ma-tran.xlsx';
  const ascii = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.-]+/g, '_');
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  fs.createReadStream(file).pipe(res);
});

examErrorsAdminRouter.patch('/:id', async (req, res) => {
  if (!ID.test(req.params.id)) throw notFound('NOT_FOUND');
  const d = validate(z.object({ status: z.enum(STATUSES).optional(), note: z.string().max(2000).nullish() }), req.body);
  const { rows } = await query(
    `UPDATE exam_generation_errors SET status=COALESCE($2,status), admin_note=CASE WHEN $3::boolean THEN $4 ELSE admin_note END,
       updated_by=$5, updated_at=now() WHERE id=$1 RETURNING id, status, admin_note, updated_at`,
    [req.params.id, d.status || null, d.note !== undefined, d.note ?? null, req.user.id],
  );
  if (!rows[0]) throw notFound('NOT_FOUND');
  await audit(null, { userId: req.user.id, action: 'admin.exam_error.update', entity: 'exam_generation_error', entityId: req.params.id, data: d });
  res.json(rows[0]);
});
