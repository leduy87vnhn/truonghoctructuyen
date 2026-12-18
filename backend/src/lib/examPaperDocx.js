// Xuất tờ đề ra DOCX theo đúng mẫu "Đề ôn tập cuối học kì I - Quyên.docx":
// giữ nguyên gói mẫu (khổ giấy, lề, kiểu chữ, bảng tiêu đề), chỉ thay nội dung word/document.xml.
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import { contentBlocks, PART_START } from './examPaper.js';
import { latexToOmml, plainMathText, splitMath } from './mathtex.js';
import { prepareIllustrations } from './figures/assets.js';

const TEMPLATE = new URL('../assets/exam-paper-template.docx', import.meta.url);
let templateCache = null;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // bỏ ký tự điều khiển không hợp lệ trong XML
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const FONT = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>';
const sz = (half) => `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;

/** Một đoạn chữ; công thức $...$ trong đó thành phương trình Word (OMML). */
function run(text, opts = {}) {
  const parts = splitMath(text);
  if (parts.length === 1 && parts[0].type === 'text') return textRun(text, opts);
  return parts.map((p) => {
    if (p.type === 'text') return textRun(p.value, opts);
    try { return latexToOmml(p.value, { display: p.display }); } catch { return textRun(`$${p.value}$`, opts); }
  }).join('');
}

function textRun(text, { b = false, i = false, size = 28 } = {}) {
  const rPr = `<w:rPr>${FONT}${b ? '<w:b/><w:bCs/>' : ''}${i ? '<w:i/><w:iCs/>' : ''}${sz(size)}</w:rPr>`;
  // Tab trong nội dung → <w:tab/>
  return String(text ?? '').split('\t').map((part, idx) =>
    `${idx ? `<w:r>${rPr}<w:tab/></w:r>` : ''}${part ? `<w:r>${rPr}<w:t xml:space="preserve">${esc(part)}</w:t></w:r>` : ''}`).join('');
}

/** Một đoạn văn. runs: chuỗi XML các run. */
function para(runs, { align, size = 28, compact = true, before, after, tabs, indent } = {}) {
  const spacing = compact ? `<w:spacing ${before != null ? `w:before="${before}" ` : ''}w:after="${after ?? 0}" w:line="276" w:lineRule="auto"/>`
    : (before != null || after != null ? `<w:spacing${before != null ? ` w:before="${before}"` : ''}${after != null ? ` w:after="${after}"` : ''}/>` : '');
  const tabXml = tabs?.length ? `<w:tabs>${tabs.map((t) => `<w:tab w:val="left" w:pos="${t}"/>`).join('')}</w:tabs>` : '';
  const ind = indent ? `<w:ind w:left="${indent}"/>` : '';
  return `<w:p><w:pPr>${tabXml}${spacing}${ind}${align ? `<w:jc w:val="${align}"/>` : ''}<w:rPr>${FONT}${sz(size)}</w:rPr></w:pPr>${runs}</w:p>`;
}

const BORDER = (sides) => `<w:tcBorders>${sides.map((s) => `<w:${s} w:val="single" w:sz="6" w:space="0" w:color="000000"/>`).join('')}</w:tcBorders>`;
const ALL = ['top', 'left', 'bottom', 'right'];

function cell(width, content, { fill, margin = 40, borders = ALL, vMerge } = {}) {
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${vMerge ? `<w:vMerge${vMerge === 'restart' ? ' w:val="restart"' : ''}/>` : ''}${BORDER(borders)}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:tcMar><w:top w:w="${margin}" w:type="dxa"/><w:left w:w="${margin + 20}" w:type="dxa"/><w:bottom w:w="${margin}" w:type="dxa"/><w:right w:w="${margin + 20}" w:type="dxa"/></w:tcMar></w:tcPr>${content || para('', { size: 26, compact: false })}</w:tc>`;
}

function table(widths, rowsXml) {
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rowsXml}</w:tbl>`;
}
const row = (cells) => `<w:tr><w:trPr><w:jc w:val="center"/></w:trPr>${cells}</w:tr>`;

// Bề rộng vùng in: A4 11906 − lề 2×720.
const PAGE_W = 10466;

/** Bảng dữ liệu nằm trong nội dung câu hỏi (vd. bảng thống kê). */
function dataTable(rows) {
  const cols = Math.max(...rows.map((r) => r.length));
  const w = Math.floor(Math.min(PAGE_W, cols * 1900) / cols);
  const body = rows.map((r, ri) => row(Array.from({ length: cols }, (_, ci) =>
    cell(w, para(run(r[ci] ?? '', { b: ri === 0 }), { align: ci ? 'center' : undefined }), { fill: ri === 0 ? 'F2F2F2' : undefined, margin: 20 })).join(''))).join('');
  return table(Array(cols).fill(w), body);
}

/** Nội dung nhiều dòng; dòng đầu có thể gắn nhãn đậm (Câu 1. / Bài 1 (…)). */
function contentXml(label, textLines, extra = '') {
  const blocks = contentBlocks(textLines);
  const out = [];
  let first = true;
  if (label && PART_START.test(blocks[0]?.text || '')) {
    out.push(para(`${run(label, { b: true })}${extra ? run(` ${extra}`, { i: true }) : ''}`));
    first = false;
  }
  for (const blk of blocks) {
    if (blk.type === 'table') { out.push(dataTable(blk.rows)); first = false; continue; }
    const lead = first && label ? `${run(label, { b: true })}${run(' ')}` : '';
    out.push(para(`${lead}${run(blk.text)}${first && extra ? run(` ${extra}`, { i: true }) : ''}`));
    first = false;
  }
  if (first && label) out.push(para(`${run(label, { b: true })}${extra ? run(` ${extra}`, { i: true }) : ''}`));
  return out.join('');
}

/** Phương án A. B. C. D.: 4 cột nếu ngắn, 2 cột nếu vừa, mỗi dòng 1 phương án nếu dài. */
function optionsXml(options) {
  if (!options.length) return '';
  const longest = Math.max(...options.map((o) => plainMathText(o.text).length));
  const perLine = longest <= 22 ? 4 : longest <= 48 ? 2 : 1;
  const step = Math.floor(PAGE_W / perLine);
  const tabs = Array.from({ length: perLine - 1 }, (_, k) => step * (k + 1));
  const out = [];
  for (let k = 0; k < options.length; k += perLine) {
    const chunk = options.slice(k, k + perLine);
    out.push(para(chunk.map((o, j) => `${j ? run('\t') : ''}${run(`${o.id}.`, { b: true })}${run(` ${o.text}`)}`).join(''), { tabs }));
  }
  return out.join('');
}

// Ảnh nhúng trong tài liệu (hình vẽ SVG → PNG, ảnh cắt từ đề gốc)
let media = null;
const EMU = 12700; // 1pt
function pictureXml(png, widthPt, heightPt) {
  const n = media.length + 1;
  const rId = `rIdFig${n}`;
  media.push({ rId, name: `figure${n}.png`, png });
  const cx = Math.round(widthPt * EMU), cy = Math.round(heightPt * EMU);
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  return `<w:p><w:pPr><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${1000 + n}" name="Hình ${n}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks ${A} noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic ${A}><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${1000 + n}" name="figure${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

/** Hình minh họa: hình dựng từ mô tả / ảnh cắt từ đề → ảnh PNG; dạng cũ → VML. */
function illustrationXml(value, images) {
  if (!value) return '';
  if (value.type === 'figure' && value.svg) {
    const img = images?.get(value.svg);
    if (!img) return '';
    const sw = Number(value.width) || 400, sh = Number(value.height) || 300;
    const k = Math.min((PAGE_W / 20) * 0.6 / sw, 230 / sh, 0.75);
    return pictureXml(img.png, sw * k, sh * k);
  }
  if (value.type === 'image') {
    const img = images?.get(value.url);
    if (!img) return '';
    const k = Math.min(((PAGE_W / 20) * 0.7) / img.width, 260 / img.height, 1);
    return pictureXml(img.png, img.width * k, img.height * k);
  }
  const width = Number(value.width) || 480, height = Number(value.height) || 280;
  const label = (x, y, text) => `<v:shape style="position:absolute;left:${Number(x) || 0};top:${Number(y) || 0};width:100;height:22" stroked="f" filled="f"><v:textbox inset="0,0,0,0"><w:txbxContent>${para(run(String(text || ''), { size: 20 }), { compact: true })}</w:txbxContent></v:textbox></v:shape>`;
  const shapes = [
    ...(value.lines || []).map((line) => `<v:line from="${line.x1},${line.y1}" to="${line.x2},${line.y2}" strokecolor="202638" strokeweight="1.2pt"/>${line.label ? label((line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2 - 18, line.label) : ''}`),
    ...(value.circles || []).map((circle) => `<v:oval style="position:absolute;left:${circle.cx - circle.r};top:${circle.cy - circle.r};width:${circle.r * 2};height:${circle.r * 2}" filled="f" strokecolor="202638" strokeweight="1.2pt"/>${circle.label ? label(circle.cx - 10, circle.cy - 10, circle.label) : ''}`),
    ...(value.labels || []).map((item) => label(item.x, item.y - 12, item.text)),
  ].join('');
  if (!shapes) return '';
  return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:pict><v:group style="position:relative;width:360pt;height:${Math.max(120, Math.round(360 * height / width))}pt" coordorigin="0,0" coordsize="${width},${height}"><v:rect style="position:absolute;left:0;top:0;width:${width};height:${height}" filled="f" strokecolor="D8DCE8"/>${shapes}</v:group></w:pict></w:r></w:p>`;
}

function headerXml(templateXml, header) {
  const start = templateXml.indexOf('<w:tbl>');
  const end = templateXml.indexOf('</w:tbl>', start) + '</w:tbl>'.length;
  let tbl = templateXml.slice(start, end);
  const swap = (from, to) => {
    tbl = tbl.replace(`>${from}</w:t>`, `>${esc(to)}</w:t>`);
  };
  swap('UBND PHƯỜNG AN BIÊN', header.authority);
  swap('TRƯỜNG THCS VÕ THỊ SÁU', header.school);
  swap('ĐỀ KIỂM TRA CUỐI KÌ I - NĂM HỌC 2026 – 2027', header.title);
  swap('MÔN: TOÁN 8', header.subject);
  swap('Thời gian làm bài: 90 phút ', header.duration);
  swap('(không kể thời gian giao đề)', header.durationNote);
  return tbl;
}

function scoreCommentBoxXml() {
  const widths = [2300, PAGE_W - 2300];
  const heading = row(
    cell(widths[0], para(run('Điểm', { b: true }), { align: 'center', compact: false }), { borders: [] })
    + cell(widths[1], para(run('Nhận xét của giáo viên', { b: true }), { align: 'center', compact: false }), { borders: [] }),
  );
  const dotted = ['................................................................................', '................................................................................', '................................................................................'].map((line) => para(run(line), { compact: false, after: 0 })).join('');
  const body = row(
    cell(widths[0], para('', { compact: false }), { margin: 90 })
    + cell(widths[1], dotted, { margin: 90 }),
  );
  return table(widths, heading + body) + para('');
}

/** Bảng đáp án trắc nghiệm, tối đa 10 câu mỗi bảng. */
function answerGrid(section) {
  const out = [];
  // Đáp án dài (trả lời ngắn) → ít cột hơn, cột rộng hơn.
  const wide = section.cells.some((c) => String(c.answer || '').length > 8);
  const per = wide ? 4 : 10;
  for (let k = 0; k < section.cells.length; k += per) {
    const chunk = section.cells.slice(k, k + per);
    const w = wide ? 2200 : chunk.length > 6 ? 930 : 1872;
    const first = wide ? 1500 : chunk.length > 6 ? 1100 : 1872;
    const head = row(cell(first, para(run(section.rowLabel, { b: true, size: 26 }), { align: 'center', size: 26, compact: false, after: 0 }), { fill: 'E9EDF4' })
      + chunk.map((c) => cell(w, para(run(c.label, { b: true, size: 26 }), { align: 'center', size: 26, compact: false, after: 0 }), { fill: 'E9EDF4' })).join(''));
    const ans = row(cell(first, para(run('Đáp án', { b: true, size: 26 }), { align: 'center', size: 26, compact: false, after: 0 }))
      + chunk.map((c) => cell(w, para(run(c.answer || '', { b: true, size: 26 }), { align: 'center', size: 26, compact: false, after: 0 }))).join(''));
    out.push(table([first, ...chunk.map(() => w)], head + ans));
    out.push(para('', { size: 26, compact: false, after: 0 }));
  }
  return out.join('');
}

/** Bảng hướng dẫn chấm tự luận: Bài | Nội dung | Điểm (mỗi bước một dòng). */
function essayGuide(rows) {
  const W = [1296, 6912, 1152];
  const p = (xml, align) => para(xml, { align, size: 26, compact: false, after: 0 });
  let body = row(
    cell(W[0], p(run('Bài', { b: true, size: 26 }), 'center'), { fill: 'E9EDF4', margin: 50 })
    + cell(W[1], p(run('Nội dung hướng dẫn chấm', { b: true, size: 26 })), { fill: 'E9EDF4', margin: 50 })
    + cell(W[2], p(run('Điểm', { b: true, size: 26 }), 'center'), { fill: 'E9EDF4', margin: 50 }),
  );
  for (const r of rows) {
    const steps = r.steps.length ? r.steps : [{ content: '', points: '' }];
    steps.forEach((s, idx) => {
      const lastStep = idx === steps.length - 1;
      const label = idx === 0
        ? p(`${run(r.answerLabel, { b: true, size: 26 })}<w:r><w:rPr>${FONT}<w:b/>${sz(26)}</w:rPr><w:br/><w:t>${esc(r.answerPoints)}</w:t></w:r>`, 'center')
        : p('', 'center');
      const borders = ['left', 'right', ...(idx === 0 ? ['top'] : []), ...(lastStep ? ['bottom'] : [])];
      body += row(
        cell(W[0], label, { margin: 50, borders, vMerge: steps.length > 1 ? (idx === 0 ? 'restart' : 'continue') : undefined })
        + cell(W[1], String(s.content).split('\n').map((ln) => para(run(ln), { compact: false, after: 0 })).join(''), { margin: 50 })
        + cell(W[2], p(run(s.points, { size: 26 }), 'center'), { margin: 50 }),
      );
    });
  }
  return table(W, body);
}

/** Thêm ảnh đã nhúng vào gói DOCX (media + quan hệ + kiểu nội dung). */
async function addMedia(zip) {
  if (!media.length) return;
  for (const m of media) zip.file(`word/media/${m.name}`, m.png);
  const relsPath = 'word/_rels/document.xml.rels';
  let rels = await zip.file(relsPath).async('string');
  rels = rels.replace('</Relationships>', `${media.map((m) => `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('')}</Relationships>`);
  zip.file(relsPath, rels);
  let types = await zip.file('[Content_Types].xml').async('string');
  if (!/Extension="png"/i.test(types)) types = types.replace('<Default Extension="xml"', '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"');
  zip.file('[Content_Types].xml', types);
}

export async function buildExamPaperDocx(paper) {
  templateCache ??= await fs.readFile(TEMPLATE);
  const zip = await JSZip.loadAsync(templateCache);
  const images = await prepareIllustrations(paper, { pngForFigures: true });
  media = [];
  const templateXml = await zip.file('word/document.xml').async('string');
  const docOpen = templateXml.slice(0, templateXml.indexOf('<w:body>') + '<w:body>'.length);
  const sectPr = templateXml.slice(templateXml.lastIndexOf('<w:sectPr'), templateXml.lastIndexOf('</w:body>'));

  const x = [headerXml(templateXml, paper.header), para('')];
  if (paper.header.showScoreCommentBox) x.push(scoreCommentBoxXml());
  for (const part of paper.parts) {
    x.push(para(run(part.title, { b: true }), { before: 120 }));
    for (const sec of part.sections || []) {
      x.push(para(run(sec.title, { b: true })));
      if (sec.instruction) x.push(para(run(sec.instruction, { i: true })));
      for (const it of sec.items) {
        x.push(contentXml(it.label, it.lines, it.note));
        x.push(illustrationXml(it.illustration, images));
        x.push(optionsXml(it.options));
      }
      x.push(para(''));
    }
    for (const it of part.essays || []) { x.push(contentXml(it.label, it.lines)); x.push(illustrationXml(it.illustration, images)); }
  }
  x.push(para(''), para(run('—— HẾT ——', { i: true }), { align: 'center' }));

  // Trang đáp án
  const a = paper.answers;
  if (!a) {
    zip.file('word/document.xml', `${docOpen}${x.join('')}${sectPr}</w:body></w:document>`);
    await addMedia(zip);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }
  x.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  x.push(para(run(a.title, { b: true, size: 26 }), { align: 'center', size: 26, compact: false, after: 40 }));
  if (a.subtitle) x.push(para(run(a.subtitle, { b: true, size: 26 }), { align: 'center', size: 26, compact: false }));
  if (a.objective) {
    x.push(para(run(a.objective.title, { b: true, size: 26 }), { size: 26, compact: false, after: 80 }));
    for (const sec of a.objective.sections) {
      x.push(para(run(sec.title, { b: true, size: 26 }), { size: 26, compact: false, after: 80 }));
      x.push(answerGrid(sec));
    }
  }
  if (a.essay) {
    x.push(para(run(a.essay.title, { b: true, size: 26 }), { size: 26, compact: false, after: 80 }));
    x.push(essayGuide(a.essay.rows));
  }
  x.push(para(run(a.note, { i: true, size: 26 }), { size: 26, compact: false, before: 120 }));

  zip.file('word/document.xml', `${docOpen}${x.join('')}${sectPr}</w:body></w:document>`);
  await addMedia(zip);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
