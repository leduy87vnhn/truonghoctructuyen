// Xuất tờ đề ra PDF, bố cục giống mẫu DOCX (A4, lề 1,27 cm, chữ kiểu Times 14pt).
// Font Tinos (tương đương Times New Roman, có đủ tiếng Việt); ký hiệu toán thiếu (⊥, ∠, ⇒, ∈…)
// được vẽ bằng DejaVu Serif.
import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import * as fontkit from 'fontkit';
import { contentBlocks, PART_START } from './examPaper.js';

const require = createRequire(import.meta.url);
const tinosDir = path.dirname(require.resolve('@expo-google-fonts/tinos/package.json'));
const dejavuDir = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const FONTS = {
  R: path.join(tinosDir, '400Regular/Tinos_400Regular.ttf'),
  B: path.join(tinosDir, '700Bold/Tinos_700Bold.ttf'),
  I: path.join(tinosDir, '400Regular_Italic/Tinos_400Regular_Italic.ttf'),
  BI: path.join(tinosDir, '700Bold_Italic/Tinos_700Bold_Italic.ttf'),
  FR: path.join(dejavuDir, 'DejaVuSerif.ttf'),
  FB: path.join(dejavuDir, 'DejaVuSerif-Bold.ttf'),
  FI: path.join(dejavuDir, 'DejaVuSerif-Italic.ttf'),
  FBI: path.join(dejavuDir, 'DejaVuSerif-BoldItalic.ttf'),
};
let mainFont = null;
const hasGlyph = (ch) => {
  mainFont ??= fontkit.openSync(FONTS.R);
  return mainFont.hasGlyphForCodePoint(ch.codePointAt(0));
};

const MARGIN = 36; // 720 twips
const BODY = 14;
const SMALL = 13;
const LINE_GAP = 2.5;

/** Tách chữ theo font: ký tự Tinos không có → font dự phòng. */
function pieces(text, style) {
  const out = [];
  for (const ch of String(text ?? '')) {
    const fb = ch.trim() && !hasGlyph(ch);
    const font = `${fb ? 'F' : ''}${style}`;
    const last = out[out.length - 1];
    if (last && last.font === font) last.text += ch;
    else out.push({ font, text: ch });
  }
  return out;
}

const styleOf = ({ b, i }) => (b && i ? 'BI' : b ? 'B' : i ? 'I' : 'R');

class Writer {
  constructor() {
    this.doc = new PDFDocument({ size: 'A4', margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN }, bufferPages: true });
    for (const [name, file] of Object.entries(FONTS)) this.doc.registerFont(name, file);
    this.doc.font('R').fontSize(BODY);
    this.width = this.doc.page.width - 2 * MARGIN;
  }

  get bottom() { return this.doc.page.height - MARGIN; }

  ensure(h) {
    if (this.doc.y + h > this.bottom) this.doc.addPage();
  }

  /** Viết một dòng gồm nhiều đoạn có kiểu khác nhau, tự xuống dòng. */
  rich(segments, { x = MARGIN, y, width = this.width, align = 'left', size = BODY, gapAfter = 0 } = {}) {
    const list = segments.flatMap((s) => pieces(s.text, styleOf(s)));
    if (!list.length || !list.some((p) => p.text)) list.splice(0, list.length, { font: 'R', text: ' ' });
    const plain = list.map((p) => p.text).join('');
    this.doc.font('R').fontSize(size);
    this.ensure(Math.min(this.doc.heightOfString(plain, { width, lineGap: LINE_GAP }), this.bottom - MARGIN));
    const opts = { width, align, lineGap: LINE_GAP };
    list.forEach((p, idx) => {
      this.doc.font(p.font).fontSize(size);
      const more = idx < list.length - 1;
      if (idx === 0) this.doc.text(p.text, x, y ?? this.doc.y, { ...opts, continued: more });
      else this.doc.text(p.text, { continued: more });
    });
    this.doc.x = MARGIN;
    if (gapAfter) this.doc.y += gapAfter;
  }

  height(text, { width, size = BODY, b = false } = {}) {
    this.doc.font(b ? 'B' : 'R').fontSize(size);
    return this.doc.heightOfString(String(text || ' '), { width, lineGap: LINE_GAP });
  }

  /**
   * Bảng: rows = [[{text, b, i, align, fill}]], widths tính bằng pt.
   * Dòng có cell.span = n (dòng con) gộp ô cột đầu (dùng cho hướng dẫn chấm).
   */
  table(rows, widths, { size = SMALL, pad = 4, center = true } = {}) {
    const total = widths.reduce((s, w) => s + w, 0);
    const left = center ? MARGIN + (this.width - total) / 2 : MARGIN;
    const doc = this.doc;
    for (const r of rows) {
      const h = Math.max(...r.map((c, ci) => (c?.merged ? 0 : this.height(c?.text, { width: widths[ci] - 2 * pad, size, b: c?.b }))), size) + 2 * pad;
      if (doc.y + h > this.bottom) doc.addPage();
      const top = doc.y;
      let x = left;
      r.forEach((c, ci) => {
        const w = widths[ci];
        if (c?.fill) doc.save().rect(x, top, w, h).fill(c.fill).restore();
        doc.save().lineWidth(0.6).strokeColor('#000');
        // cạnh trên bỏ đi với ô gộp tiếp nối, để giống ô gộp dọc
        if (!c?.merged) doc.moveTo(x, top).lineTo(x + w, top).stroke();
        doc.moveTo(x, top).lineTo(x, top + h).stroke();
        doc.moveTo(x + w, top).lineTo(x + w, top + h).stroke();
        if (!c?.openBottom) doc.moveTo(x, top + h).lineTo(x + w, top + h).stroke();
        doc.restore();
        if (c?.text && !c.merged) {
          const segs = String(c.text).split('\n');
          doc.y = top + pad;
          segs.forEach((line) => this.rich([{ text: line, b: c.b, i: c.i }], { x: x + pad, y: doc.y, width: w - 2 * pad, align: c.align || 'left', size }));
        }
        x += w;
      });
      doc.x = MARGIN;
      doc.y = top + h;
    }
  }
}

/** Nội dung câu: dòng đầu có nhãn đậm; bảng Markdown vẽ thành bảng. */
function writeContent(w, label, textLines, note) {
  const blocks = contentBlocks(textLines);
  let first = true;
  if (label && PART_START.test(blocks[0]?.text || '')) {
    w.rich([{ text: label, b: true }, ...(note ? [{ text: ` ${note}`, i: true }] : [])]);
    first = false;
  }
  for (const blk of blocks) {
    if (blk.type === 'table') {
      const cols = Math.max(...blk.rows.map((r) => r.length));
      const cw = Math.min(w.width, cols * 95) / cols;
      w.doc.y += 2;
      w.table(blk.rows.map((r, ri) => Array.from({ length: cols }, (_, ci) => ({ text: r[ci] ?? '', b: ri === 0, fill: ri === 0 ? '#F2F2F2' : null, align: ci ? 'center' : 'left' }))), Array(cols).fill(cw), { size: BODY, center: false });
      w.doc.y += 2;
      first = false;
      continue;
    }
    const segs = [];
    if (first && label) segs.push({ text: `${label} `, b: true });
    segs.push({ text: blk.text });
    if (first && note) segs.push({ text: ` ${note}`, i: true });
    w.rich(segs);
    first = false;
  }
  if (first && label) w.rich([{ text: label, b: true }, ...(note ? [{ text: ` ${note}`, i: true }] : [])]);
}

function writeIllustration(w, illustration) {
  if (!illustration) return;
  const sourceW = Number(illustration.width) || 480, sourceH = Number(illustration.height) || 280;
  const width = Math.min(w.width * 0.72, 360), height = width * sourceH / sourceW;
  w.ensure(height + 12);
  const x = MARGIN + (w.width - width) / 2, y = w.doc.y + 4, sx = width / sourceW, sy = height / sourceH;
  const doc = w.doc.save().lineWidth(1).strokeColor('#202638').fillColor('#202638').font('R').fontSize(9);
  doc.roundedRect(x, y, width, height, 5).stroke('#d8dce8');
  for (const line of illustration.lines || []) {
    doc.moveTo(x + line.x1 * sx, y + line.y1 * sy).lineTo(x + line.x2 * sx, y + line.y2 * sy).stroke('#202638');
    if (line.label) doc.text(String(line.label), x + ((line.x1 + line.x2) / 2) * sx - 20, y + ((line.y1 + line.y2) / 2) * sy - 10, { width: 40, align: 'center' });
  }
  for (const circle of illustration.circles || []) {
    doc.ellipse(x + circle.cx * sx, y + circle.cy * sy, circle.r * sx, circle.r * sy).stroke('#202638');
    if (circle.label) doc.text(String(circle.label), x + circle.cx * sx - 15, y + circle.cy * sy - 5, { width: 30, align: 'center' });
  }
  for (const label of illustration.labels || []) doc.text(String(label.text), x + label.x * sx, y + label.y * sy - 8, { width: 80 });
  doc.restore(); w.doc.x = MARGIN; w.doc.y = y + height + 8;
}

function writeOptions(w, options) {
  if (!options.length) return;
  const longest = Math.max(...options.map((o) => o.text.length));
  const perLine = longest <= 22 ? 4 : longest <= 48 ? 2 : 1;
  const colW = w.width / perLine;
  for (let k = 0; k < options.length; k += perLine) {
    const chunk = options.slice(k, k + perLine);
    const h = Math.max(...chunk.map((o) => w.height(`${o.id}. ${o.text}`, { width: colW - 6 })));
    w.ensure(h);
    const top = w.doc.y;
    chunk.forEach((o, j) => w.rich([{ text: `${o.id}.`, b: true }, { text: ` ${o.text}` }], { x: MARGIN + j * colW, y: top, width: colW - 6 }));
    w.doc.y = top + h;
  }
}

function writeHeader(w, h) {
  const doc = w.doc;
  const top = doc.y;
  const leftW = w.width * 0.355;
  const rightW = w.width - leftW;
  w.rich([{ text: h.authority }], { x: MARGIN, y: top, width: leftW, align: 'center' });
  w.rich([{ text: h.school, b: true }], { x: MARGIN, width: leftW, align: 'center' });
  const leftBottom = doc.y;
  doc.y = top;
  for (const [text, b, i] of [[h.title, true], [h.subject, true], [h.duration, false, true], [h.durationNote, false, true]]) {
    if (text) w.rich([{ text, b, i }], { x: MARGIN + leftW, y: doc.y, width: rightW, align: 'center' });
  }
  doc.y = Math.max(doc.y, leftBottom) + BODY;
  doc.x = MARGIN;
}

export async function buildExamPaperPdf(paper) {
  const w = new Writer();
  const doc = w.doc;
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => { doc.on('end', resolve); doc.on('error', reject); });

  writeHeader(w, paper.header);
  if (paper.header.showScoreCommentBox) {
    const scoreWidth = 115;
    w.table([
      [{ text: 'Điểm', b: true, align: 'center' }, { text: 'Nhận xét của giáo viên', b: true, align: 'center' }],
      [{ text: '\n\n\n' }, { text: '................................................................................\n................................................................................\n................................................................................' }],
    ], [scoreWidth, w.width - scoreWidth], { size: BODY, center: false, pad: 6 });
    doc.y += 8;
  }
  for (const part of paper.parts) {
    doc.y += 4;
    w.rich([{ text: part.title, b: true }]);
    for (const sec of part.sections || []) {
      w.rich([{ text: sec.title, b: true }]);
      if (sec.instruction) w.rich([{ text: sec.instruction, i: true }]);
      for (const it of sec.items) {
        writeContent(w, it.label, it.lines, it.note);
        writeIllustration(w, it.illustration);
        writeOptions(w, it.options);
      }
      doc.y += BODY / 2;
    }
    for (const it of part.essays || []) { writeContent(w, it.label, it.lines); writeIllustration(w, it.illustration); }
  }
  doc.y += BODY;
  w.rich([{ text: '—— HẾT ——', i: true }], { align: 'center' });

  // Trang hướng dẫn chấm và đáp án
  const a = paper.answers;
  if (!a) {
    doc.end();
    await done;
    return Buffer.concat(chunks);
  }
  doc.addPage();
  w.rich([{ text: a.title, b: true }], { align: 'center', size: SMALL, gapAfter: 2 });
  if (a.subtitle) w.rich([{ text: a.subtitle, b: true }], { align: 'center', size: SMALL, gapAfter: 8 });
  if (a.objective) {
    w.rich([{ text: a.objective.title, b: true }], { size: SMALL, gapAfter: 4 });
    for (const sec of a.objective.sections) {
      w.rich([{ text: sec.title, b: true }], { size: SMALL, gapAfter: 4 });
      const wide = sec.cells.some((c) => String(c.answer || '').length > 8);
      const per = wide ? 4 : 10;
      for (let k = 0; k < sec.cells.length; k += per) {
        const chunk = sec.cells.slice(k, k + per);
        const cw = wide ? 110 : chunk.length > 6 ? 46.5 : 93;
        const first = wide ? 75 : chunk.length > 6 ? 55 : 93;
        w.table([
          [{ text: sec.rowLabel, b: true, align: 'center', fill: '#E9EDF4' }, ...chunk.map((c) => ({ text: c.label, b: true, align: 'center', fill: '#E9EDF4' }))],
          [{ text: 'Đáp án', b: true, align: 'center' }, ...chunk.map((c) => ({ text: c.answer || '', b: true, align: 'center' }))],
        ], [first, ...chunk.map(() => cw)]);
        doc.y += 8;
      }
    }
  }
  if (a.essay) {
    w.rich([{ text: a.essay.title, b: true }], { size: SMALL, gapAfter: 4 });
    const widths = [65, 345, 58];
    const rows = [[
      { text: 'Bài', b: true, align: 'center', fill: '#E9EDF4' },
      { text: 'Nội dung hướng dẫn chấm', b: true, fill: '#E9EDF4' },
      { text: 'Điểm', b: true, align: 'center', fill: '#E9EDF4' },
    ]];
    for (const r of a.essay.rows) {
      const steps = r.steps.length ? r.steps : [{ content: '', points: '' }];
      steps.forEach((s, idx) => rows.push([
        idx === 0 ? { text: `${r.answerLabel}\n${r.answerPoints}`, b: true, align: 'center', openBottom: steps.length > 1 } : { merged: true, openBottom: idx < steps.length - 1 },
        { text: s.content },
        { text: s.points, align: 'center' },
      ]));
    }
    w.table(rows, widths);
  }
  doc.y += 8;
  w.rich([{ text: a.note, i: true }], { size: SMALL });

  doc.end();
  await done;
  return Buffer.concat(chunks);
}
