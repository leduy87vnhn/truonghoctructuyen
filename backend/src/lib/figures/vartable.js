// Bảng biến thiên / bảng xét dấu theo cách trình bày của SGK Việt Nam.
//   vartable
//   x: -inf, -1, 1, +inf
//   y': +, 0, -, 0, +
//   y: -inf, 3, -1, +inf
// Hàm không xác định tại một điểm: dùng "||" ở dòng dấu và "a||b" ở dòng giá trị, ví dụ:
//   x: -inf, 1, +inf
//   y': -, ||, -
//   y: 2, -inf||+inf, 2
import { INK, f2, specLines, wrapSvg, FONT, esc } from './svg.js';

/** "-inf" → "−∞", "\frac{1}{2}" → "1/2", "sqrt(2)" → "√2". */
export function prettyValue(v) {
  return String(v ?? '').trim()
    .replace(/^\+?\s*(inf|infinity|\\infty|∞)$/i, '+∞')
    .replace(/^-\s*(inf|infinity|\\infty|∞)$/i, '−∞')
    .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]*)\}|sqrt\(([^()]*)\)/g, (_m, a, b) => `√${a ?? b}`)
    .replace(/\$/g, '')
    .replace(/^-/, '−');
}

function splitRow(text) {
  const i = text.indexOf(':');
  if (i < 0) return null;
  return { label: text.slice(0, i).trim(), cells: text.slice(i + 1).split(/[,;]/).map((c) => c.trim()) };
}

const textEl = (t, x, y, { size = 16, italic = false, anchor = 'middle' } = {}) =>
  `<text x="${f2(x)}" y="${f2(y)}" text-anchor="${anchor}" dominant-baseline="middle" font-family="${FONT}" font-size="${size}"${italic ? ' font-style="italic"' : ''} fill="${INK}">${esc(t)}</text>`;

export function renderVartable(spec) {
  const errors = [];
  const rows = [];
  for (const { no, text } of specLines(spec)) {
    if (/^(vartable|bbt|bangbienthien|signtable|bangxetdau)$/i.test(text)) continue;
    const r = splitRow(text);
    if (!r) { errors.push(`Dòng ${no}: viết dạng "x: -inf, 1, +inf"`); continue; }
    rows.push({ ...r, no });
  }
  if (!rows.length) return { svg: null, width: 0, height: 0, errors: errors.length ? errors : ['Bảng chưa có dòng nào'] };
  const xRow = rows[0];
  const n = xRow.cells.length;
  if (n < 2) return { svg: null, width: 0, height: 0, errors: ['Dòng x cần ít nhất 2 giá trị'] };
  const signRows = [], valueRows = [];
  for (const r of rows.slice(1)) {
    const isSign = r.cells.every((c) => /^(\+|-|−|0|\|\||)$/.test(c));
    if (isSign) {
      let cells = r.cells.map((c) => c.replace('−', '-'));
      if (cells.length === 2 * n - 3) cells = ['', ...cells, ''];
      if (cells.length !== 2 * n - 1) { errors.push(`Dòng ${r.no}: dòng dấu cần ${2 * n - 3} hoặc ${2 * n - 1} ô (xen kẽ dấu và giá trị tại các điểm x)`); continue; }
      signRows.push({ label: r.label, cells });
    } else {
      if (r.cells.length !== n) { errors.push(`Dòng ${r.no}: dòng giá trị cần đúng ${n} ô như dòng x`); continue; }
      valueRows.push({ label: r.label, cells: r.cells });
    }
  }

  const labelW = 64, colW = Math.max(70, Math.min(110, 560 / n)), W = labelW + colW * (n - 1) + 40;
  const rowH = 38, valH = 92;
  const H = rowH * (1 + signRows.length) + valH * valueRows.length;
  const colX = (i) => labelW + 20 + colW * i;
  const out = [];
  const line = (x1, y1, x2, y2, extra = '') => `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${INK}" stroke-width="1.2"${extra}/>`;
  out.push(`<rect x="0.6" y="0.6" width="${f2(W - 1.2)}" height="${f2(H - 1.2)}" fill="none" stroke="${INK}" stroke-width="1.2"/>`);
  out.push(line(labelW, 0, labelW, H));
  let y = 0;
  // dòng x
  out.push(textEl(xRow.label || 'x', labelW / 2, rowH / 2, { italic: true }));
  xRow.cells.forEach((c, i) => out.push(textEl(prettyValue(c), colX(i), rowH / 2)));
  y += rowH;
  out.push(line(0, y, W, y));
  // dòng dấu (y', f'(x))
  const signRowsTop = [];
  for (const sr of signRows) {
    signRowsTop.push(y);
    out.push(textEl(sr.label, labelW / 2, y + rowH / 2, { italic: true }));
    sr.cells.forEach((c, k) => {
      const x = k % 2 === 0 ? colX(k / 2) : (colX((k - 1) / 2) + colX((k + 1) / 2)) / 2;
      if (c === '||') out.push(line(x - 2, y, x - 2, y + rowH), line(x + 2, y, x + 2, y + rowH));
      else if (c) out.push(textEl(c === '-' ? '−' : c, x, y + rowH / 2, { size: c === '0' ? 16 : 18 }));
    });
    y += rowH;
    out.push(line(0, y, W, y));
  }
  // dòng giá trị (y, f(x)): vị trí cao/thấp suy ra từ dấu đạo hàm
  const signs = signRows[0]?.cells || [];
  const intervalSign = (j) => signs[2 * j + 1] || ''; // khoảng giữa x_j và x_{j+1}
  for (const vr of valueRows) {
    out.push(textEl(vr.label, labelW / 2, y + valH / 2, { italic: true }));
    const top = y + 18, bottom = y + valH - 18;
    const level = (i, side) => {
      // side: 'L' (giới hạn trái) hoặc 'R' (giới hạn phải) tại điểm gián đoạn
      const left = intervalSign(i - 1), right = intervalSign(i);
      if (side === 'L') return left === '+' ? top : bottom;
      if (side === 'R') return right === '-' ? top : bottom;
      if (left === '+' || right === '-') return top;
      if (left === '-' || right === '+') return bottom;
      return (top + bottom) / 2;
    };
    const anchors = []; // điểm neo cho mũi tên: [{x, y, side}]
    vr.cells.forEach((c, i) => {
      const x = colX(i);
      if (c.includes('||')) {
        const [l, r] = c.split('||').map((s) => s.trim());
        out.push(line(x - 2, y, x - 2, y + valH), line(x + 2, y, x + 2, y + valH));
        if (l) out.push(textEl(prettyValue(l), x - 8, level(i, 'L'), { anchor: 'end' }));
        if (r) out.push(textEl(prettyValue(r), x + 8, level(i, 'R'), { anchor: 'start' }));
        anchors.push({ i, x: x - 8 - 14, y: level(i, 'L'), side: 'L' }, { i, x: x + 8 + 14, y: level(i, 'R'), side: 'R' });
      } else {
        const ly = level(i);
        out.push(textEl(prettyValue(c), x, ly));
        anchors.push({ i, x, y: ly });
      }
    });
    // mũi tên giữa các giá trị liên tiếp
    for (let j = 0; j < n - 1; j++) {
      const from = anchors.filter((a) => a.i === j).pop();
      const to = anchors.find((a) => a.i === j + 1);
      if (!from || !to) continue;
      const sgn = intervalSign(j);
      if (sgn !== '+' && sgn !== '-') continue;
      const x1 = from.x + 16, x2 = to.x - 16;
      const y1 = sgn === '+' ? bottom - 2 : top + 2, y2 = sgn === '+' ? top + 2 : bottom - 2;
      const ang = Math.atan2(y2 - y1, x2 - x1), hx = 9, hw = 4;
      const bx = x2 - hx * Math.cos(ang), by = y2 - hx * Math.sin(ang);
      out.push(line(x1, y1, bx, by));
      out.push(`<polygon points="${f2(x2)},${f2(y2)} ${f2(bx - hw * Math.sin(ang))},${f2(by + hw * Math.cos(ang))} ${f2(bx + hw * Math.sin(ang))},${f2(by - hw * Math.cos(ang))}" fill="${INK}"/>`);
    }
    y += valH;
    out.push(line(0, y, W, y));
  }
  return { svg: wrapSvg(W, H, out.join('')), width: Math.round(W), height: Math.round(H), errors };
}
