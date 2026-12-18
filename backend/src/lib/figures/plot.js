// Đồ thị hàm số trên hệ trục Oxy.
//   plot
//   window x=-3..4 y=-2..5
//   graph y=x^2-2x+1 label="(P)"
//   graph y=2x-1 dashed
//   point A 1 0
//   line x=1 dashed          (tiệm cận đứng / đường dóng)
import { compileFunction, evalConst } from './expr.js';
import { INK, f2, labelText, plainText, specLines, tokenizeLine, wrapSvg } from './svg.js';
import { arrowLine } from './geometry.js';

const range = (v, label) => {
  const m = String(v || '').match(/^(.+?)\.\.(.+)$/);
  if (!m) throw new Error(`${label} phải có dạng a..b, ví dụ ${label}=-3..4`);
  const a = evalConst(m[1]), b = evalConst(m[2]);
  if (!(b > a)) throw new Error(`${label}: giá trị đầu phải nhỏ hơn giá trị cuối`);
  return [a, b];
};

export function renderPlot(spec, { maxW = 480, maxH = 380 } = {}) {
  const errors = [];
  const graphs = [], points = [], vlines = [], hlines = [];
  let win = {}, grid = false;
  for (const { no, text } of specLines(spec)) {
    try {
      const toks = tokenizeLine(text);
      const cmd = (toks.shift()?.word || '').toLowerCase();
      const opts = {}; const words = [];
      for (const t of toks) { if (t.key) opts[t.key] = t.value; else if (t.word) words.push(t.word); else if (t.str != null) opts.label ??= t.str; }
      const flag = (w) => words.some((x) => x.toLowerCase() === w);
      switch (cmd) {
        case 'plot': case 'dothi': case 'graphs': if (flag('grid')) grid = true; break;
        case 'grid': grid = true; break;
        case 'window': case 'khung':
          if (opts.x) win.x = range(opts.x, 'x');
          if (opts.y) win.y = range(opts.y, 'y');
          break;
        case 'graph': case 'function': case 'ham': {
          // graph y=... ; lấy toàn bộ phần sau "y=" tới tuỳ chọn đầu tiên
          const m = text.match(/\by\s*=\s*(.+?)(?=\s+(label|domain|dashed|color)\b|\s*$)/i);
          if (!m) throw new Error('Viết dạng: graph y=x^2-2x+1');
          const f = compileFunction(m[1]);
          const dom = opts.domain ? range(opts.domain, 'domain') : null;
          graphs.push({ f, src: m[1], label: opts.label, dashed: /\sdashed\b/i.test(text), dom });
          break;
        }
        case 'point': case 'diem': {
          const name = words[0];
          const c = text.match(/(-?[\d.]+(?:\/\d+)?)\s*[,;\s]\s*(-?[\d.]+(?:\/\d+)?)\s*\)?\s*(?:label=.*)?$/);
          if (!c) throw new Error(`Viết dạng: point ${name || 'A'} 1 2`);
          points.push({ name, x: evalConst(c[1]), y: evalConst(c[2]), label: opts.label, guides: !flag('noguide') });
          break;
        }
        case 'line': case 'asymptote': case 'tiemcan': {
          const mx = text.match(/\bx\s*=\s*(-?[^\s]+)/i), my = text.match(/\by\s*=\s*(-?[^\s]+)/i);
          const dashed = cmd !== 'line' || flag('dashed');
          if (mx) vlines.push({ x: evalConst(mx[1]), dashed, label: opts.label });
          else if (my) hlines.push({ y: evalConst(my[1]), dashed, label: opts.label });
          else throw new Error('Viết dạng: line x=1 dashed hoặc line y=2 dashed');
          break;
        }
        default: throw new Error(`Lệnh không hỗ trợ trong đồ thị: "${cmd}"`);
      }
    } catch (e) { errors.push(`Dòng ${no}: ${e.message}`); }
  }
  if (!graphs.length && !points.length) return { svg: null, width: 0, height: 0, errors: errors.length ? errors : ['Chưa có hàm số nào (graph y=...)'] };

  // khung nhìn tự động: bao các điểm đặc biệt (nghiệm, cực trị, giao trục tung, điểm đã cho)
  const feats = { x: [0, ...points.map((p) => p.x), ...vlines.map((v) => v.x)], y: [0, ...points.map((p) => p.y), ...hlines.map((h) => h.y)] };
  for (const g of graphs) {
    const a = g.dom ? g.dom[0] : -10, b = g.dom ? g.dom[1] : 10, N = 2000;
    let p0 = null, p1 = null;
    for (let i = 0; i <= N; i++) {
      const x = a + ((b - a) * i) / N, y = g.f(x);
      if (!Number.isFinite(y)) { p0 = p1 = null; continue; }
      if (p1 && p0) {
        if ((p1.y - p0.y) * (y - p1.y) < 0 && Math.abs(p1.y) < 50) { feats.x.push(p1.x); feats.y.push(p1.y); } // cực trị
      }
      if (p1 && p1.y * y < 0 && Math.abs(y - p1.y) < 5) { feats.x.push(x); } // nghiệm
      p0 = p1; p1 = { x, y };
    }
    const y0v = g.f(0); if (Number.isFinite(y0v) && Math.abs(y0v) < 50) feats.y.push(y0v);
    if (g.dom) feats.x.push(g.dom[0], g.dom[1]);
  }
  let [x0, x1] = win.x || [Math.floor(Math.min(...feats.x) - 1.5), Math.ceil(Math.max(...feats.x) + 1.5)];
  if (!win.x && x1 - x0 < 6) { const c = (x0 + x1) / 2; x0 = Math.floor(c - 3); x1 = Math.ceil(c + 3); }
  let [y0, y1] = win.y || (() => {
    let lo = Math.min(...feats.y), hi = Math.max(...feats.y);
    const xs = x1 - x0;
    let span = Math.min(Math.max(hi - lo + 3, xs * 0.6), Math.max(xs * 1.3, hi - lo + 2));
    const mid = (lo + hi) / 2;
    lo = mid - span / 2; hi = mid + span / 2;
    return [Math.floor(lo), Math.ceil(hi)];
  })();
  if (x1 - x0 > 40 || y1 - y0 > 40) errors.push('Khung đồ thị quá rộng; nên đặt window x=a..b y=c..d');
  x0 = Math.max(x0, -60); x1 = Math.min(x1, 60); y0 = Math.max(y0, -60); y1 = Math.min(y1, 60);
  const PAD = 26;
  const s = Math.min((maxW - 2 * PAD) / (x1 - x0), (maxH - 2 * PAD) / (y1 - y0), 48);
  const W = (x1 - x0) * s + 2 * PAD, H = (y1 - y0) * s + 2 * PAD;
  const X = (x) => PAD + (x - x0) * s, Y = (y) => H - PAD - (y - y0) * s;
  const out = [];
  const ox = X(Math.min(Math.max(0, x0), x1)), oy = Y(Math.min(Math.max(0, y0), y1));
  const step = (span) => (span <= 12 ? 1 : span <= 24 ? 2 : 5);
  const sx = step(x1 - x0), sy = step(y1 - y0);
  if (grid) {
    for (let x = Math.ceil(x0); x <= x1; x++) out.push(`<line x1="${f2(X(x))}" y1="${f2(Y(y1))}" x2="${f2(X(x))}" y2="${f2(Y(y0))}" stroke="#e1e4ec" stroke-width="0.8"/>`);
    for (let y = Math.ceil(y0); y <= y1; y++) out.push(`<line x1="${f2(X(x0))}" y1="${f2(Y(y))}" x2="${f2(X(x1))}" y2="${f2(Y(y))}" stroke="#e1e4ec" stroke-width="0.8"/>`);
  }
  out.push(arrowLine({ x: X(x0) - 6, y: oy }, { x: X(x1) + 14, y: oy }), arrowLine({ x: ox, y: Y(y0) + 6 }, { x: ox, y: Y(y1) - 14 }));
  out.push(labelText('x', { x: X(x1) + 10, y: oy + 14, size: 15 }), labelText('y', { x: ox - 12, y: Y(y1) - 8, size: 15 }), labelText('O', { x: ox - 10, y: oy + 13, size: 15 }));
  for (let x = Math.ceil(x0 / sx) * sx; x <= x1; x += sx) if (x) { out.push(`<line x1="${f2(X(x))}" y1="${f2(oy - 3)}" x2="${f2(X(x))}" y2="${f2(oy + 3)}" stroke="${INK}" stroke-width="1"/>`); out.push(plainText(String(x).replace('-', '−'), { x: X(x), y: oy + 14, size: 12 })); }
  for (let y = Math.ceil(y0 / sy) * sy; y <= y1; y += sy) if (y) { out.push(`<line x1="${f2(ox - 3)}" y1="${f2(Y(y))}" x2="${f2(ox + 3)}" y2="${f2(Y(y))}" stroke="${INK}" stroke-width="1"/>`); out.push(plainText(String(y).replace('-', '−'), { x: ox - 12, y: Y(y), size: 12 })); }

  for (const v of vlines) { out.push(`<line x1="${f2(X(v.x))}" y1="${f2(Y(y1))}" x2="${f2(X(v.x))}" y2="${f2(Y(y0))}" stroke="${INK}" stroke-width="1.1"${v.dashed ? ' stroke-dasharray="5 4"' : ''}/>`); if (v.label) out.push(plainText(v.label, { x: X(v.x) + 6, y: Y(y1) + 10, size: 13, anchor: 'start' })); }
  for (const h of hlines) { out.push(`<line x1="${f2(X(x0))}" y1="${f2(Y(h.y))}" x2="${f2(X(x1))}" y2="${f2(Y(h.y))}" stroke="${INK}" stroke-width="1.1"${h.dashed ? ' stroke-dasharray="5 4"' : ''}/>`); if (h.label) out.push(plainText(h.label, { x: X(x1) - 4, y: Y(h.y) - 9, size: 13, anchor: 'end' })); }

  const clipId = `c${Math.random().toString(36).slice(2, 8)}`;
  out.push(`<clipPath id="${clipId}"><rect x="${f2(X(x0))}" y="${f2(Y(y1))}" width="${f2((x1 - x0) * s)}" height="${f2((y1 - y0) * s)}"/></clipPath>`);
  const lim = (y1 - y0) * 4;
  for (const g of graphs) {
    const N = 600; let d = ''; let prev = null; let lastLabelPt = null;
    const a = g.dom ? Math.max(g.dom[0], x0) : x0, b = g.dom ? Math.min(g.dom[1], x1) : x1;
    for (let i = 0; i <= N; i++) {
      const x = a + ((b - a) * i) / N, y = g.f(x);
      const ok = Number.isFinite(y) && y > y0 - lim && y < y1 + lim;
      if (!ok || (prev && Math.abs(y - prev) > (y1 - y0) * 0.9)) { prev = ok ? y : null; if (ok) d += ` M ${f2(X(x))} ${f2(Y(y))}`; continue; }
      d += `${prev == null ? ' M' : ' L'} ${f2(X(x))} ${f2(Y(y))}`;
      prev = y;
      if (y >= y0 && y <= y1) lastLabelPt = { x, y };
    }
    out.push(`<path d="${d.trim()}" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" clip-path="url(#${clipId})"${g.dashed ? ' stroke-dasharray="6 4"' : ''}/>`);
    if (g.label && lastLabelPt) out.push(plainText(g.label, { x: Math.min(X(lastLabelPt.x) - 4, W - 30), y: Math.max(Y(lastLabelPt.y) - 10, 12), size: 14, anchor: 'end', italic: true }));
  }
  for (const p of points) {
    const px = X(p.x), py = Y(p.y);
    if (p.guides && p.x && p.y) out.push(`<polyline points="${f2(px)},${f2(oy)} ${f2(px)},${f2(py)} ${f2(ox)},${f2(py)}" fill="none" stroke="${INK}" stroke-width="0.9" stroke-dasharray="3 3"/>`);
    out.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="2.6" fill="${INK}"/>`);
    if (p.label) out.push(plainText(p.label, { x: px + 7, y: py - 10, size: 13, anchor: 'start' }));
    else if (p.name) out.push(labelText(p.name, { x: px + 9, y: py - 10, size: 15 }));
  }
  return { svg: wrapSvg(W, H, out.join('')), width: Math.round(W), height: Math.round(H), errors };
}
