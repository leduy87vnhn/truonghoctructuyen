// Chuẩn bị đề có sẵn (ảnh chụp/scan, DOCX, PDF có chữ) để AI số hóa, giữ lại hình vẽ của đề:
// - Ảnh: nhận diện vùng hình bằng PP-DocLayout trên CPU → cắt hình, đánh dấu H1, H2… trên ảnh gửi AI
// - DOCX: lấy ảnh nhúng theo đúng vị trí trong văn bản, chèn mốc [[H1]], [[H2]]…
// AI chỉ cần cho biết câu nào dùng hình nào (figure_ids); ảnh hình gốc được gắn vào câu hỏi.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { annotatePage, extractFigures, layoutAvailable } from './layout.js';

const MAX_FIGURES = 40;

async function saveFigurePng(png) {
  const name = `fig-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.png`;
  await fsp.writeFile(path.join(config.uploadDir, name), png);
  return `/uploads/${name}`;
}

/**
 * @param files multer memory files
 * @returns {Promise<{texts:string[], images:string[], figures:Map<string,{url,width,height}>, notes:string[]}>}
 */
export async function prepareExamSources(files) {
  const texts = [], images = [], notes = [];
  const figures = new Map();
  let next = 1;
  const useLayout = layoutAvailable();
  for (const file of files) {
    if (file.mimetype.startsWith('image/')) {
      let sent = file.buffer, mime = file.mimetype;
      if (useLayout && figures.size < MAX_FIGURES) {
        try {
          const ex = await extractFigures(file.buffer);
          const found = ex.figures.slice(0, MAX_FIGURES - figures.size);
          for (const [i, f] of found.entries()) {
            const url = await saveFigurePng(f.png);
            const meta = await sharp(f.png).metadata();
            figures.set(`H${next + i}`, { url, width: meta.width, height: meta.height });
          }
          if (found.length) {
            sent = await annotatePage(file.buffer, ex.width, ex.height, found, { startIndex: next });
            mime = 'image/jpeg';
            next += found.length;
          }
        } catch (e) {
          console.warn('[import] layout detection failed:', e?.message);
          notes.push('layout_failed');
        }
      }
      // ảnh quá lớn → thu nhỏ để AI đọc nhanh hơn (đủ nét cho chữ in)
      if (mime !== 'image/jpeg' || sent.length > 3 * 1024 * 1024) {
        sent = await sharp(sent).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
        mime = 'image/jpeg';
      }
      images.push(`data:${mime};base64,${sent.toString('base64')}`);
    } else if (file.mimetype.includes('wordprocessingml')) {
      const mammoth = await import('mammoth');
      const html = (await mammoth.convertToHtml({ buffer: file.buffer }, {
        convertImage: mammoth.images.imgElement(async (image) => {
          if (figures.size >= MAX_FIGURES) return { src: '' };
          try {
            const buf = Buffer.from(await image.read('base64'), 'base64');
            const png = await sharp(buf).flatten({ background: '#ffffff' }).resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
            const meta = await sharp(png).metadata();
            if (meta.width < 24 || meta.height < 24) return { src: '' }; // biểu tượng nhỏ
            const id = `H${next++}`;
            figures.set(id, { url: await saveFigurePng(png), width: meta.width, height: meta.height });
            return { src: '', alt: `[[${id}]]` };
          } catch {
            return { src: '' }; // định dạng ảnh không đọc được (EMF/WMF…)
          }
        }),
      })).value;
      texts.push(htmlToText(html));
    } else if (file.mimetype === 'application/pdf') {
      const { default: pdf } = await import('pdf-parse');
      const parsed = await pdf(file.buffer);
      if (parsed.text?.trim()) texts.push(parsed.text);
    }
  }
  return { texts, images, figures, notes };
}

/** HTML của mammoth → văn bản: giữ xuống dòng, bảng thành | a | b |, ảnh thành mốc [[Hn]]. */
function htmlToText(html) {
  return String(html)
    .replace(/<img[^>]*alt="(\[\[H\d+\]\])"[^>]*>/g, ' $1 ')
    .replace(/<img[^>]*>/g, '')
    .replace(/<\/(td|th)>/g, ' |').replace(/<tr>/g, '| ')
    .replace(/<\/(p|h\d|li|tr)>/g, '\n').replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Ghép nhiều hình (vd. câu a, b mỗi ý một hình) thành một ảnh: xếp dọc, cách nhau 24px. */
async function combineFigures(list) {
  const imgs = await Promise.all(list.map((f) => fsp.readFile(path.join(config.uploadDir, path.basename(f.url)))));
  const metas = await Promise.all(imgs.map((b) => sharp(b).metadata()));
  const gap = 24, width = Math.max(...metas.map((m) => m.width));
  const height = metas.reduce((h, m) => h + m.height, 0) + gap * (metas.length - 1);
  let top = 0;
  const layers = metas.map((m, i) => { const l = { input: imgs[i], top, left: Math.round((width - m.width) / 2) }; top += m.height + gap; return l; });
  const png = await sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).composite(layers).png().toBuffer();
  return { url: await saveFigurePng(png), width, height };
}

/** Gắn hình gốc vào câu hỏi theo figure_ids AI trả về; xóa ảnh cắt không dùng đến. */
export async function attachFigures(result, figures) {
  const used = new Set();
  const made = [];
  for (const q of result.questions || []) {
    const ids = [...new Set((Array.isArray(q.figure_ids) ? q.figure_ids : []).map((x) => String(x).trim().toUpperCase().replace(/^\[\[|\]\]$/g, '')))].filter((x) => figures.has(x)).slice(0, 4);
    delete q.figure_ids;
    if (ids.length && !q.illustration) {
      let f = figures.get(ids[0]);
      if (ids.length > 1) {
        try { f = await combineFigures(ids.map((x) => figures.get(x))); made.push(f); } catch (e) { console.warn('[import] combine figures failed:', e?.message); }
      }
      q.illustration = { type: 'image', url: f.url, width: f.width, height: f.height };
      // ảnh ghép đã chứa các hình con → các hình con không cần giữ riêng
      if (ids.length === 1 || !made.includes(f)) ids.slice(0, 1).forEach((x) => used.add(x));
    }
    if (Array.isArray(q.options)) q.options = q.options.filter((o) => String(o.text || '').trim());
    // bỏ mốc [[Hn]] còn sót trong nội dung
    q.content = String(q.content || '').replace(/\s*\[\[H\d+\]\]\s*/g, ' ').trim();
  }
  for (const [id, f] of figures) {
    if (used.has(id)) continue;
    await fsp.unlink(path.join(config.uploadDir, path.basename(f.url))).catch(() => {});
  }
  return result;
}
