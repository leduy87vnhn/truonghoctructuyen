// Nhận diện bố cục trang đề (vùng hình vẽ, bảng, công thức...) bằng PP-DocLayoutV3 (Apache-2.0) chạy trên CPU.
// Dùng để cắt hình vẽ từ ảnh chụp/scan đề có sẵn, không cần GPU và không ảnh hưởng máy chủ AI.
// File model: backend/models/pp-doclayoutv3.onnx (tải bằng `npm run models:download`), hoặc đặt LAYOUT_MODEL_PATH.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './fontconfig.js';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
export const LAYOUT_MODEL_PATH = process.env.LAYOUT_MODEL_PATH || path.resolve(here, '../../models/pp-doclayoutv3.onnx');

export const LABELS = ['abstract', 'algorithm', 'aside_text', 'chart', 'content', 'display_formula', 'doc_title', 'figure_title', 'footer', 'footer_image', 'footnote', 'formula_number', 'header', 'header_image', 'image', 'inline_formula', 'number', 'paragraph_title', 'reference', 'reference_content', 'seal', 'table', 'text', 'vertical_text', 'vision_footnote'];
const FIGURE_LABELS = new Set(['image', 'chart']);
const SIZE = 800;

let sessionPromise = null;
let ortModule = null;

export function layoutAvailable() {
  return fs.existsSync(LAYOUT_MODEL_PATH);
}

async function session() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      ortModule ??= await import('onnxruntime-node');
      const ort = ortModule.default || ortModule;
      // Giới hạn luồng để không chiếm hết CPU của máy chủ web
      const threads = Math.max(1, Math.min(4, Number(process.env.LAYOUT_THREADS) || 4));
      return ort.InferenceSession.create(LAYOUT_MODEL_PATH, { intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: 'all' });
    })().catch((e) => { sessionPromise = null; throw e; });
  }
  return sessionPromise;
}

// Chạy tuần tự từng trang: tránh nhiều yêu cầu cùng lúc làm nghẽn CPU
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/**
 * Nhận diện bố cục một ảnh trang.
 * @returns {Promise<{width:number, height:number, boxes:Array<{label:string, score:number, x1:number, y1:number, x2:number, y2:number, order:number}>}>}
 */
export async function detectLayout(buffer, { threshold = 0.5 } = {}) {
  return serial(async () => {
    const ort = (ortModule ??= await import('onnxruntime-node')).default || ortModule;
    const sess = await session();
    const img = sharp(buffer).rotate();
    const meta = await img.metadata();
    // ảnh đã xoay theo EXIF
    const { data: raw, info } = await img.clone().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height;
    const resized = await sharp(raw, { raw: { width: W, height: H, channels: info.channels } })
      .resize(SIZE, SIZE, { fit: 'fill', kernel: 'cubic' }).removeAlpha().raw().toBuffer();
    const chw = new Float32Array(3 * SIZE * SIZE);
    for (let i = 0, p = 0; i < SIZE * SIZE; i++, p += 3) {
      chw[i] = resized[p] / 255;
      chw[SIZE * SIZE + i] = resized[p + 1] / 255;
      chw[2 * SIZE * SIZE + i] = resized[p + 2] / 255;
    }
    const feeds = {
      im_shape: new ort.Tensor('float32', Float32Array.from([SIZE, SIZE]), [1, 2]),
      image: new ort.Tensor('float32', chw, [1, 3, SIZE, SIZE]),
      scale_factor: new ort.Tensor('float32', Float32Array.from([SIZE / H, SIZE / W]), [1, 2]),
    };
    const out = await sess.run(feeds);
    const det = out.fetch_name_0, n = Number(out.fetch_name_1?.data?.[0] ?? det.dims[0]);
    const cols = det.dims[1];
    const boxes = [];
    for (let i = 0; i < Math.min(n, det.dims[0]); i++) {
      const r = det.data.subarray(i * cols, (i + 1) * cols);
      const score = r[1];
      if (score < threshold) continue;
      boxes.push({
        label: LABELS[Math.round(r[0])] || String(r[0]), score: Math.round(score * 1000) / 1000,
        x1: Math.max(0, r[2]), y1: Math.max(0, r[3]), x2: Math.min(W, r[4]), y2: Math.min(H, r[5]),
        order: cols > 6 ? r[6] : i,
      });
    }
    void meta;
    return { width: W, height: H, boxes };
  });
}

/** Hai hộp chồng lấn (IoU). */
function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = ix * iy, ua = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return ua > 0 ? inter / ua : 0;
}

/**
 * Tìm và cắt các hình vẽ trên một trang đề.
 * @returns {Promise<{width, height, figures: Array<{box, png:Buffer, width, height}>, boxes}>}
 */
export async function extractFigures(buffer, { threshold = 0.45, pad = 0.03 } = {}) {
  const res = await detectLayout(buffer, { threshold: Math.min(threshold, 0.4) });
  const { width: W, height: H } = res;
  let figs = res.boxes.filter((b) => FIGURE_LABELS.has(b.label) && b.score >= threshold)
    .filter((b) => (b.x2 - b.x1) > W * 0.04 && (b.y2 - b.y1) > H * 0.025) // bỏ vùng quá nhỏ (logo, ký hiệu)
    .sort((a, b) => b.score - a.score);
  const kept = [];
  for (const f of figs) if (!kept.some((k) => iou(k, f) > 0.5)) kept.push(f);
  figs = kept.sort((a, b) => (a.y1 - b.y1) || (a.x1 - b.x1));
  const base = sharp(buffer).rotate();
  const figures = [];
  for (const b of figs) {
    const px = (b.x2 - b.x1) * pad + 6, py = (b.y2 - b.y1) * pad + 6;
    const left = Math.max(0, Math.floor(b.x1 - px)), top = Math.max(0, Math.floor(b.y1 - py));
    const width = Math.min(W - left, Math.ceil(b.x2 - b.x1 + 2 * px)), height = Math.min(H - top, Math.ceil(b.y2 - b.y1 + 2 * py));
    const png = await base.clone().extract({ left, top, width, height }).flatten({ background: '#ffffff' })
      .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    figures.push({ box: { left, top, width, height, score: b.score, label: b.label }, png, width, height });
  }
  return { width: W, height: H, figures, boxes: res.boxes };
}

/** Ảnh trang có khung đỏ đánh số H1, H2… quanh từng hình (để AI biết hình nào thuộc câu nào). */
export async function annotatePage(buffer, width, height, figures, { startIndex = 1, maxSide = 2000 } = {}) {
  const sw = Math.max(3, Math.round(Math.max(width, height) / 400));
  const fs2 = Math.max(18, Math.round(Math.max(width, height) / 45));
  const rects = figures.map((f, i) => {
    const { left, top, width: w, height: h } = f.box;
    const label = `H${startIndex + i}`;
    return `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="none" stroke="#e0002a" stroke-width="${sw}"/>`
      // nhãn nằm TRONG khung, góc trên bên phải: không che chữ của đề
      + `<rect x="${left + w - fs2 * 1.9 - sw}" y="${top + sw}" width="${fs2 * 1.9}" height="${fs2 + 6}" fill="#e0002a" fill-opacity="0.85"/>`
      + `<text x="${left + w - fs2 * 1.9 - sw + 4}" y="${top + sw + fs2}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="${fs2}" fill="#ffffff">${label}</text>`;
  }).join('');
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects}</svg>`);
  // sharp chạy resize trước composite trong cùng pipeline → tách làm hai bước
  const marked = await sharp(buffer).rotate().composite([{ input: overlay, top: 0, left: 0 }]).png().toBuffer();
  return sharp(marked).resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}
