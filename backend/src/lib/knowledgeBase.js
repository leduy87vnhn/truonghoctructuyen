import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { query } from '../db/pool.js';

export function normalizeKnowledgeText(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function chunkKnowledgeText(text, maxLength = 1400, overlap = 180) {
  const clean = String(text).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + maxLength, clean.length);
    if (end < clean.length) {
      const boundary = Math.max(clean.lastIndexOf('\n', end), clean.lastIndexOf('. ', end));
      if (boundary > start + Math.floor(maxLength * 0.55)) end = boundary + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks.filter(Boolean);
}

export async function extractKnowledgeFile(file) {
  const filePath = path.join(config.privateUploadDir, file.filename);
  const buffer = await fs.readFile(filePath);
  if (file.mimetype === 'application/pdf') {
    const { default: pdf } = await import('pdf-parse');
    return (await pdf(buffer)).text;
  }
  if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const { default: mammoth } = await import('mammoth');
    return (await mammoth.extractRawText({ buffer })).value;
  }
  if (file.mimetype === 'text/plain') return buffer.toString('utf8');
  throw Object.assign(new Error('Unsupported knowledge document'), { code: 'KNOWLEDGE_FILE_UNSUPPORTED' });
}

export async function searchKnowledgeDocuments(question, limit = 5) {
  const normalized = normalizeKnowledgeText(question);
  const terms = [...new Set(normalized.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((x) => x.length >= 3))].slice(0, 12);
  if (!terms.length) return [];
  const tsQuery = terms.join(' | ');
  const { rows } = await query(
    `SELECT kc.id, kc.content AS body, kc.chunk_index, kd.id AS document_id,
            kd.title, kd.category, kd.issuer, kd.document_number, kd.effective_date,
            kd.source_url, kd.original_name,
            ts_rank(to_tsvector('simple', kc.normalized_content), to_tsquery('simple', $1)) AS rank
       FROM knowledge_chunks kc JOIN knowledge_documents kd ON kd.id=kc.document_id
      WHERE kd.status='PUBLISHED'
        AND to_tsvector('simple', kc.normalized_content) @@ to_tsquery('simple', $1)
      ORDER BY rank DESC, kc.chunk_index ASC LIMIT 30`,
    [tsQuery],
  );
  return rows.map((row) => {
    const haystack = normalizeKnowledgeText(`${row.title} ${row.document_number || ''} ${row.body}`);
    const score = terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0) + Number(row.rank || 0);
    return { ...row, _score: score };
  }).sort((a, b) => b._score - a._score).slice(0, limit).map((row) => ({
    ...row,
    official_source_url: row.source_url,
    slug: `knowledge-${row.document_id}-${row.chunk_index}`,
    route_key: '',
    reference_label: `${row.document_number ? `${row.document_number} · ` : ''}${row.title} · đoạn ${Number(row.chunk_index) + 1}`,
    source_document: row.title,
    source_url: `/knowledge/documents/${row.document_id}/file`,
    slide_number: null,
  }));
}
