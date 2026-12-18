// Chuẩn bị ảnh cho bản xuất PDF/DOCX: ảnh cắt từ đề gốc (đọc từ thư mục uploads) và hình SVG → PNG.
import fsp from 'node:fs/promises';
import path from 'node:path';
import '../fontconfig.js';
import sharp from 'sharp';
import { config } from '../../config.js';

/** Đường dẫn file trên đĩa của ảnh /uploads/<tên>. Trả về null nếu không hợp lệ. */
export function uploadPath(url) {
  const m = String(url || '').match(/^\/uploads\/([\w.-]+)$/);
  if (!m) return null;
  const file = path.join(config.uploadDir, m[1]);
  return file.startsWith(config.uploadDir) ? file : null;
}

/** Đọc ảnh minh họa → PNG (pdfkit/Word không đọc webp). */
export async function loadImagePng(url, { maxSide = 1600 } = {}) {
  const file = uploadPath(url);
  if (!file) return null;
  try {
    const buf = await fsp.readFile(file);
    const img = sharp(buf).rotate().resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' });
    const { data, info } = await img.png().toBuffer({ resolveWithObject: true });
    return { png: data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

/** SVG → PNG độ phân giải cao (mặc định ×3) để chèn vào Word. */
export async function svgToPng(svg, { scale = 3 } = {}) {
  const { data, info } = await sharp(Buffer.from(svg), { density: 72 * scale }).png().toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
}

/** Gom mọi hình minh họa trong tờ đề → Map(khóa → ảnh đã chuẩn bị). */
export async function prepareIllustrations(paper, { pngForFigures = false } = {}) {
  const items = [];
  for (const part of paper.parts || []) {
    for (const sec of part.sections || []) for (const it of sec.items || []) items.push(it);
    for (const it of part.essays || []) items.push(it);
  }
  const map = new Map();
  for (const it of items) {
    const ill = it.illustration;
    if (!ill) continue;
    if (ill.type === 'image' && !map.has(ill.url)) map.set(ill.url, await loadImagePng(ill.url));
    if (pngForFigures && ill.type === 'figure' && ill.svg && !map.has(ill.svg)) {
      try { map.set(ill.svg, await svgToPng(ill.svg)); } catch { map.set(ill.svg, null); }
    }
  }
  return map;
}
