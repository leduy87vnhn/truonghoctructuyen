// Hình minh họa câu hỏi: dựng SVG từ mô tả (hình phẳng, không gian, đồ thị, bảng biến thiên)
// hoặc ảnh cắt từ đề gốc. SVG luôn do server dựng lại từ mô tả, không nhận SVG từ client.
import { renderPlane } from './geometry.js';
import { renderSpace } from './solid.js';
import { renderPlot } from './plot.js';
import { renderVartable } from './vartable.js';
import { specLines } from './svg.js';

export const FIGURE_KINDS = ['plane', 'space', 'plot', 'vartable'];
const MAX_SPEC = 4000;

/** Nhận loại hình từ dòng đầu (geometry/space/plot/vartable) hoặc từ các lệnh bên trong. */
export function detectKind(spec) {
  const lines = specLines(spec);
  const first = (lines[0]?.text || '').toLowerCase().split(/\s+/)[0];
  if (['space', 'solid', 'khonggian'].includes(first)) return 'space';
  if (['plot', 'dothi', 'graphs'].includes(first)) return 'plot';
  if (['vartable', 'bbt', 'bangbienthien', 'signtable', 'bangxetdau'].includes(first)) return 'vartable';
  if (['geometry', 'plane', 'hinh'].includes(first)) return 'plane';
  const all = lines.map((l) => l.text.toLowerCase());
  if (all.some((t) => /^(pyramid|prism|cube|box|cone|cylinder|sphere|point3|tetrahedron)\b/.test(t))) return 'space';
  if (all.some((t) => /^(graph|function)\b/.test(t))) return 'plot';
  if (all.some((t) => /^x\s*:/.test(t))) return 'vartable';
  return 'plane';
}

/** Dựng hình từ mô tả. Trả về {kind, svg, width, height, errors}. */
export function renderFigure(spec, { kind } = {}) {
  const text = String(spec || '').slice(0, MAX_SPEC);
  const k = FIGURE_KINDS.includes(kind) ? kind : detectKind(text);
  let res;
  try {
    res = k === 'space' ? renderSpace(text) : k === 'plot' ? renderPlot(text) : k === 'vartable' ? renderVartable(text) : renderPlane(text);
  } catch (e) {
    res = { svg: null, width: 0, height: 0, errors: [e.message] };
  }
  return { kind: k, ...res };
}

const SAFE_IMAGE_URL = /^\/uploads\/[\w.-]+\.(png|jpe?g|webp)$/i;

/**
 * Chuẩn hóa hình minh họa trước khi lưu:
 * - {type:'figure', spec}: dựng lại SVG từ spec (bỏ qua mọi SVG client gửi lên)
 * - {type:'image', url}: chỉ nhận ảnh đã tải lên server (/uploads/...)
 * - dạng cũ {lines, circles, labels}: giữ nguyên (đã được kiểm tra ở schema)
 * Trả về null nếu không có hình hợp lệ.
 */
export function normalizeIllustrationValue(raw, { strict = false } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'figure' || (typeof raw.spec === 'string' && raw.spec.trim())) {
    const spec = String(raw.spec || '').trim().slice(0, MAX_SPEC);
    if (!spec) return null;
    const r = renderFigure(spec, { kind: raw.kind });
    if (!r.svg) {
      if (strict) throw Object.assign(new Error(r.errors.join('; ') || 'Không dựng được hình'), { figureErrors: r.errors });
      return null;
    }
    return { type: 'figure', kind: r.kind, spec, svg: r.svg, width: r.width, height: r.height, ...(r.errors.length ? { warnings: r.errors.slice(0, 10) } : {}), ...(raw.caption ? { caption: String(raw.caption).slice(0, 200) } : {}) };
  }
  if (raw.type === 'image') {
    const url = String(raw.url || '');
    if (!SAFE_IMAGE_URL.test(url)) {
      if (strict) throw new Error('Ảnh minh họa phải là ảnh đã tải lên hệ thống');
      return null;
    }
    const w = Math.round(Number(raw.width) || 0), h = Math.round(Number(raw.height) || 0);
    return { type: 'image', url, width: w > 0 ? Math.min(w, 4000) : null, height: h > 0 ? Math.min(h, 4000) : null, ...(raw.caption ? { caption: String(raw.caption).slice(0, 200) } : {}) };
  }
  if (Array.isArray(raw.lines) || Array.isArray(raw.circles) || Array.isArray(raw.labels)) return raw;
  return null;
}
