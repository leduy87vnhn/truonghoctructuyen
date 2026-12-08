import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query, tx } from '../db/pool.js';
import { badRequest, notFound, validate } from '../lib/http.js';
import { requireSystemAdmin } from '../middleware/auth.js';
import { uploadKnowledgeDocument } from '../lib/uploads.js';
import { chunkKnowledgeText, extractKnowledgeFile, normalizeKnowledgeText } from '../lib/knowledgeBase.js';

const r = Router();

r.get('/documents/:id/file', async (req, res) => {
  const { rows } = await query(`SELECT original_name,storage_path,mime_type FROM knowledge_documents WHERE id=$1 AND status='PUBLISHED'`, [req.params.id]);
  const doc = rows[0];
  if (!doc) throw notFound('KNOWLEDGE_DOCUMENT_NOT_FOUND');
  res.type(doc.mime_type).download(path.join(config.privateUploadDir, doc.storage_path), doc.original_name);
});

const admin = Router();
admin.use(requireSystemAdmin);

admin.get('/documents', async (_req, res) => {
  const { rows } = await query(`SELECT id,title,category,issuer,document_number,effective_date,source_url,original_name,mime_type,size_bytes,status,chunk_count,created_at,published_at,updated_at FROM knowledge_documents WHERE status<>'ARCHIVED' ORDER BY created_at DESC`);
  res.json(rows);
});

admin.post('/documents', uploadKnowledgeDocument.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('KNOWLEDGE_FILE_REQUIRED');
  try {
    const d = validate(z.object({
      title: z.string().trim().min(2).max(500),
      category: z.enum(['EDUCATION', 'LEGAL', 'OTHER']),
      issuer: z.string().trim().max(300).optional().default(''),
      document_number: z.string().trim().max(200).optional().default(''),
      effective_date: z.string().trim().optional().default(''),
      source_url: z.string().trim().url().max(1000).optional().or(z.literal('')).default(''),
    }), req.body);
    const text = await extractKnowledgeFile(req.file);
    const chunks = chunkKnowledgeText(text);
    if (!chunks.length) throw badRequest('KNOWLEDGE_DOCUMENT_EMPTY', 'Không trích xuất được nội dung chữ từ tài liệu. PDF dạng ảnh cần OCR trước khi tải lên.');
    const document = await tx(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO knowledge_documents(title,category,issuer,document_number,effective_date,source_url,original_name,storage_path,mime_type,size_bytes,chunk_count,uploaded_by)
         VALUES($1,$2,NULLIF($3,''),NULLIF($4,''),NULLIF($5,'')::date,NULLIF($6,''),$7,$8,$9,$10,$11,$12) RETURNING *`,
        [d.title, d.category, d.issuer, d.document_number, d.effective_date, d.source_url, req.file.originalname, req.file.filename, req.file.mimetype, req.file.size, chunks.length, req.user.id],
      );
      for (let i = 0; i < chunks.length; i++) {
        await c.query(`INSERT INTO knowledge_chunks(document_id,chunk_index,content,normalized_content) VALUES($1,$2,$3,$4)`, [rows[0].id, i, chunks[i], normalizeKnowledgeText(chunks[i])]);
      }
      return rows[0];
    });
    res.status(201).json(document);
  } catch (err) {
    await fs.unlink(path.join(config.privateUploadDir, req.file.filename)).catch(() => {});
    throw err;
  }
});

admin.post('/documents/:id/publish', async (req, res) => {
  const { rows } = await query(`UPDATE knowledge_documents SET status='PUBLISHED',published_at=COALESCE(published_at,now()),updated_at=now() WHERE id=$1 AND status<>'ARCHIVED' RETURNING *`, [req.params.id]);
  if (!rows[0]) throw notFound('KNOWLEDGE_DOCUMENT_NOT_FOUND');
  res.json(rows[0]);
});

admin.post('/documents/:id/unpublish', async (req, res) => {
  const { rows } = await query(`UPDATE knowledge_documents SET status='DRAFT',updated_at=now() WHERE id=$1 AND status='PUBLISHED' RETURNING *`, [req.params.id]);
  if (!rows[0]) throw notFound('KNOWLEDGE_DOCUMENT_NOT_FOUND');
  res.json(rows[0]);
});

admin.delete('/documents/:id', async (req, res) => {
  const { rows } = await query(`UPDATE knowledge_documents SET status='ARCHIVED',updated_at=now() WHERE id=$1 RETURNING id`, [req.params.id]);
  if (!rows[0]) throw notFound('KNOWLEDGE_DOCUMENT_NOT_FOUND');
  res.status(204).end();
});

export { admin as knowledgeAdminRouter };
export default r;
