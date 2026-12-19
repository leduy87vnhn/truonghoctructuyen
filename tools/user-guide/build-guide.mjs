// Dựng tài liệu hướng dẫn từ guide-content.mjs + ảnh trong artifacts/user-guide/screenshots:
//   - artifacts/user-guide/Huong-dan-su-dung-LopHocTrucTuyen.pdf  (và bản sao frontend/public/docs/ để website phục vụ)
//   - artifacts/user-guide/Huong-dan-su-dung-LopHocTrucTuyen.pptx (bản chỉnh sửa được)
//   node build-guide.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import PptxGenJS from 'pptxgenjs';
import { GUIDE_TITLE, GUIDE_VERSION, SECTIONS } from './guide-content.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '../..');
const OUT = path.join(ROOT, 'artifacts', 'user-guide');
const SHOTS = path.join(OUT, 'screenshots');
const WORK = path.join(OUT, '.build');
const NAME = 'Huong-dan-su-dung-LopHocTrucTuyen';
const sharp = createRequire(path.join(ROOT, 'backend', 'package.json'))('sharp');
fs.mkdirSync(WORK, { recursive: true });

const [y, m, d] = GUIDE_VERSION.split('-');
const DATE = `${d}/${m}/${y}`;
const FIRST_PAGE = 3; // 1 = bìa, 2 = mục lục
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** $...$ trong tài liệu in: hiển thị nguyên văn trong khung code để người đọc thấy đúng cú pháp cần gõ. */
const rich = (s) => esc(s).replace(/(\$[^$]+\$)/g, '<code>$1</code>').replace(/"([^"]{2,80})"/g, '<b>“$1”</b>');
const ROLE = { ALL: 'Mọi người dùng', teacher: 'Giáo viên', student: 'Học sinh', parent: 'Phụ huynh' };

// Ảnh JPEG nén cho PDF/PPTX (giữ nguyên PNG gốc để chụp lại khi cần)
const jpg = {};
for (const s of new Set(SECTIONS.map((x) => x.shot))) {
  const src = path.join(SHOTS, `${s}.png`);
  if (!fs.existsSync(src)) throw new Error(`Thiếu ảnh ${src} — chạy capture-guide.mjs trước`);
  const dst = path.join(WORK, `${s}.jpg`);
  await sharp(src).resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toFile(dst);
  jpg[s] = dst;
}

// ---------- PDF (HTML → Chrome) ----------
const groups = [];
SECTIONS.forEach((s, i) => {
  let g = groups.find((x) => x.name === s.group);
  if (!g) groups.push((g = { name: s.group, items: [] }));
  g.items.push({ ...s, page: FIRST_PAGE + i });
});
const css = `
@page { size: 13.333in 7.5in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Segoe UI', 'Be Vietnam Pro', Arial, sans-serif; color: #1f2340; }
.page { width: 13.333in; height: 7.5in; position: relative; overflow: hidden; page-break-after: always; background: #f5f6fc; }
.bar { position: absolute; top: 0; left: 0; right: 0; height: 8px; background: linear-gradient(90deg, #6d5dfc, #22b8cf); }
.foot { position: absolute; bottom: 14px; left: 40px; right: 40px; display: flex; justify-content: space-between; font-size: 10px; color: #8a90a8; letter-spacing: .04em; }
.sec { display: grid; grid-template-columns: 4.3in 1fr; gap: 26px; padding: 40px 40px 44px; height: 100%; }
.eyebrow { font-size: 11px; font-weight: 700; color: #635bff; letter-spacing: .12em; text-transform: uppercase; }
h1 { font-size: 27px; line-height: 1.2; margin: 6px 0 6px; }
.role { display: inline-block; font-size: 11px; font-weight: 600; color: #4a4f6a; background: #e9e8ff; border-radius: 999px; padding: 3px 10px; margin-bottom: 14px; }
ul { margin: 0; padding-left: 18px; }
li { font-size: 14.2px; line-height: 1.5; margin-bottom: 11px; }
li::marker { color: #635bff; }
code { font-family: Consolas, monospace; font-size: 12.5px; background: #ecebff; padding: 1px 4px; border-radius: 4px; }
.shot { align-self: center; justify-self: center; max-width: 100%; max-height: 6.4in; border-radius: 12px; border: 1px solid #dde1ec; box-shadow: 0 10px 30px rgba(40, 32, 130, .14); background: #fff; }
.cover { background: linear-gradient(135deg, #6d5dfc 0%, #5b5bf6 45%, #22b8cf 100%); color: #fff; padding: 80px 90px; }
.cover h1 { font-size: 50px; margin: 18px 0 10px; max-width: 7.6in; line-height: 1.15; }
.cover .sub { font-size: 20px; opacity: .92; max-width: 8in; line-height: 1.5; }
.cover .meta { position: absolute; bottom: 70px; left: 90px; font-size: 15px; opacity: .92; line-height: 1.7; }
.cover img { position: absolute; right: 90px; top: 110px; width: 3.2in; height: 3.2in; background: #fff; border-radius: 40px; padding: 22px; box-shadow: 0 20px 50px rgba(0,0,0,.2); }
.toc { padding: 44px 60px; }
.toc h1 { margin-bottom: 18px; }
.toc-grid { columns: 2; column-gap: 50px; }
.toc-g { break-inside: avoid; margin-bottom: 14px; }
.toc-g b { display: block; color: #635bff; font-size: 13px; text-transform: uppercase; letter-spacing: .08em; margin-bottom: 4px; }
.toc-i { display: flex; font-size: 13.5px; line-height: 1.65; }
.toc-i span:first-child { flex: 1; border-bottom: 1px dotted #c4c8da; margin-right: 8px; }
`;
const logo = path.join(ROOT, 'frontend', 'public', 'icon-512.png');
const logoSrc = fs.existsSync(logo) ? `file:///${logo.replace(/\\/g, '/')}` : '';
const fileUrl = (p) => `file:///${p.replace(/\\/g, '/')}`;
const foot = (n) => `<div class="foot"><span>LOPHOCTRUCTUYEN.COM.VN</span><span>${esc(GUIDE_TITLE)} · Cập nhật ${DATE} · Trang ${n}</span></div>`;
let html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>${css}</style></head><body>`;
html += `<section class="page cover">${logoSrc ? `<img src="${logoSrc}">` : ''}<div style="font-size:15px;letter-spacing:.14em;font-weight:700;opacity:.9">TÀI LIỆU HƯỚNG DẪN</div>
<h1>${esc(GUIDE_TITLE)}</h1><div class="sub">Dành cho giáo viên, học sinh, phụ huynh và quản trị viên. Mỗi trang là một tính năng, kèm ảnh màn hình thật của website.</div>
<div class="meta">Website: <b>lophoctructuyen.com.vn</b><br>Cập nhật: ${DATE}<br>Xem nhanh: nút <b>▶ Xem video giới thiệu</b> ở trang Tổng quan, Đăng nhập và Trợ lý.</div></section>`;
html += `<section class="page toc"><div class="bar"></div><div class="eyebrow">Mục lục</div><h1>Nội dung tài liệu</h1><div class="toc-grid">${groups.map((g) => `<div class="toc-g"><b>${esc(g.name)}</b>${g.items.map((it) => `<div class="toc-i"><span>${esc(it.title)}</span><span>${it.page}</span></div>`).join('')}</div>`).join('')}</div>${foot(2)}</section>`;
SECTIONS.forEach((s, i) => {
  html += `<section class="page"><div class="bar"></div><div class="sec"><div><div class="eyebrow">${esc(s.group)}</div><h1>${esc(s.title)}</h1><div class="role">${ROLE[s.role] || s.role}</div><ul>${s.bullets.map((b) => `<li>${rich(b)}</li>`).join('')}</ul></div><img class="shot" src="${fileUrl(jpg[s.shot])}"></div>${foot(FIRST_PAGE + i)}</section>`;
});
html += '</body></html>';
const htmlPath = path.join(WORK, 'guide.html');
fs.writeFileSync(htmlPath, html);
const browser = await chromium.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage();
await page.goto(fileUrl(htmlPath), { waitUntil: 'load' });
const pdfPath = path.join(OUT, `${NAME}.pdf`);
await page.pdf({ path: pdfPath, width: '13.333in', height: '7.5in', printBackground: true, preferCSSPageSize: true });
await browser.close();
fs.copyFileSync(pdfPath, path.join(ROOT, 'frontend', 'public', 'docs', `${NAME}.pdf`));

// ---------- PPTX ----------
const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE';
pptx.title = GUIDE_TITLE;
pptx.company = 'lophoctructuyen.com.vn';
pptx.lang = 'vi-VN';
const F = 'Segoe UI';
let slide = pptx.addSlide();
slide.background = { color: '5B5BF6' };
slide.addText('TÀI LIỆU HƯỚNG DẪN', { x: 0.8, y: 1.0, w: 8, h: 0.4, fontFace: F, fontSize: 14, bold: true, color: 'FFFFFF' });
slide.addText(GUIDE_TITLE, { x: 0.8, y: 1.5, w: 8.5, h: 1.6, fontFace: F, fontSize: 40, bold: true, color: 'FFFFFF' });
slide.addText(`lophoctructuyen.com.vn · Cập nhật ${DATE}`, { x: 0.8, y: 6.2, w: 8, h: 0.4, fontFace: F, fontSize: 14, color: 'FFFFFF' });
if (fs.existsSync(logo)) slide.addImage({ path: logo, x: 9.6, y: 1.4, w: 2.9, h: 2.9 });
slide = pptx.addSlide();
slide.addText('Mục lục', { x: 0.6, y: 0.4, w: 12, h: 0.6, fontFace: F, fontSize: 26, bold: true, color: '1F2340' });
const tocRuns = [];
groups.forEach((g) => {
  tocRuns.push({ text: g.name.toUpperCase(), options: { bold: true, color: '635BFF', breakLine: true, fontSize: 11 } });
  g.items.forEach((it) => tocRuns.push({ text: `${it.title}  ·  ${it.page}`, options: { color: '1F2340', breakLine: true, fontSize: 11 } }));
});
slide.addText(tocRuns, { x: 0.6, y: 1.1, w: 12.2, h: 6, fontFace: F, valign: 'top', columns: 2 });
SECTIONS.forEach((s, i) => {
  const sl = pptx.addSlide();
  sl.background = { color: 'F5F6FC' };
  sl.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: '635BFF' }, line: { color: '635BFF' } });
  sl.addText(s.group.toUpperCase(), { x: 0.45, y: 0.3, w: 4.2, h: 0.25, fontFace: F, fontSize: 9, bold: true, color: '635BFF' });
  sl.addText(s.title, { x: 0.45, y: 0.55, w: 4.2, h: 0.9, fontFace: F, fontSize: 20, bold: true, color: '1F2340', valign: 'top', fit: 'shrink' });
  sl.addText(s.bullets.map((b, k) => ({ text: b, options: { bullet: true, breakLine: k < s.bullets.length - 1 } })), { x: 0.45, y: 1.55, w: 4.2, h: 5.3, fontFace: F, fontSize: 11.5, color: '1F2340', valign: 'top', paraSpaceAfter: 8, fit: 'shrink' });
  sl.addImage({ path: jpg[s.shot], x: 4.95, y: 0.75, w: 7.95, h: 7.95 * 900 / 1440 });
  sl.addText(`LOPHOCTRUCTUYEN.COM.VN · Trang ${FIRST_PAGE + i}`, { x: 0.45, y: 7.1, w: 6, h: 0.2, fontFace: F, fontSize: 8, color: '8A90A8' });
});
await pptx.writeFile({ fileName: path.join(OUT, `${NAME}.pptx`) });
if (!process.env.KEEP) fs.rmSync(WORK, { recursive: true, force: true });
console.log(`PDF ${FIRST_PAGE + SECTIONS.length - 1} trang → ${pdfPath}`);
