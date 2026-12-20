// Parser HTML đề thi từ thuviennhatruong.edu.vn (server-render, KaTeX kèm LaTeX annotation).
// Đầu ra: { title, meta:{subjectLabel,gradeLevel,typeLabel,schoolYear,durationMinutes}, sections[], questions[] }

const MATH_PLACEHOLDER = (i) => `\u0000MATH${i}\u0000`;

function decodeEntities(s) {
  return String(s)
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&colon;/g, ':')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&amp;/g, '&');
}

/** Thay các <span class="katex">…</span> bằng placeholder, giữ lại LaTeX trong <annotation encoding="application/x-tex">. */
function replaceKatex(html, bag) {
  const tagRe = /<span class="katex(-display)?">/g;
  let out = '';
  let pos = 0;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const i = m.index;
    out += html.slice(pos, i);
    let depth = 0;
    let end = -1;
    const spanRe = /<\/?span\b[^>]*>/g;
    spanRe.lastIndex = i;
    let s;
    while ((s = spanRe.exec(html)) !== null) {
      depth += s[0][1] === '/' ? -1 : 1;
      if (depth === 0) { end = spanRe.lastIndex; break; }
    }
    if (end < 0) { out += html.slice(i); pos = html.length; break; }
    const inner = html.slice(i, end);
    const tex = inner.match(/<annotation[^>]*application\/x-tex[^>]*>([\s\S]*?)<\/annotation>/);
    if (tex) {
      const t = decodeEntities(tex[1]).trim();
      bag.push(m[1] ? `$$${t}$$` : `$${t}$`);
      out += MATH_PLACEHOLDER(bag.length - 1);
    }
    pos = end;
    tagRe.lastIndex = end;
  }
  out += html.slice(pos);
  return out;
}

/** Mã HTML → văn bản sạch (katex phải được thay bằng placeholder trước). */
function htmlToText(html, bag) {
  let s = String(html);
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|li|tr|h[1-6]|table)>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '• ');
  s = s.replace(/<img[^>]*>/gi, '');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  s = s.replace(/[ \t\u00a0]+/g, ' ');
  s = s.replace(/ ?\n ?/g, '\n');
  s = s.replace(/\n{2,}/g, '\n');
  s = s.replace(/\u0000MATH(\d+)\u0000/g, (_, i) => bag[Number(i)] ?? '');
  return s.trim();
}

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/\s*\|\s*Thư viện nhà trường.*$/i, '')
    .replace(/\s*\((có đáp án[^)]*|làm bài online[^)]*)\)/gi, '')
    .replace(/\s*[–-]\s*năm học\s*\d{4}\s*[-–]\s*\d{4}\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "Mức 1 · 0.5đ" / "Biết · 0.25đ" → { level, points } */
function parseMuc(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.+?)\s*·\s*([\d.,]+)\s*đ/i);
  if (!m) return { level: null, points: null };
  return { level: m[1].trim(), points: parseFloat(m[2].replace(',', '.')) || null };
}

/** Phương án A./B)/C… bên trong <div class="pa">… */
function parseOptions(paHtml, bag) {
  const opts = [];
  const re = /<div[^>]*>\s*<b>\s*([A-Za-z])\s*[.)]\s*<\/b>([\s\S]*?)(?=<div[^>]*>\s*<b>\s*[A-Za-z]\s*[.)]\s*<\/b>|$)/g;
  let m;
  while ((m = re.exec(paHtml)) !== null) {
    const text = htmlToText(m[2], bag);
    if (text) opts.push({ key: m[1].toUpperCase(), text });
  }
  return opts;
}

/**
 * Phân tích 1 trang chi tiết đề TNR.
 * @param {string} html
 * @param {string} url
 */
export function parseExamDetail(html, url) {
  const bag = [];
  const body = replaceKatex(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, ''),
    bag,
  );

  const h1 = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const og = html.match(/property="og:title" content="([^"]+)"/);
  const title = cleanTitle(h1 ? h1[1].replace(/<[^>]+>/g, ' ') : og ? decodeEntities(og[1]) : '');

  const metaRaw = body.match(/<p class="meta">([\s\S]*?)<\/p>/);
  const meta = parseMeta(metaRaw ? htmlToText(metaRaw[1], bag) : '');

  const sections = [];
  const questions = [];
  const secSplit = body.split(/<h3[^>]*>/);
  for (let i = 1; i < secSplit.length; i++) {
    const chunk = secSplit[i];
    const closeIdx = chunk.indexOf('</h3>');
    if (closeIdx < 0) continue;
    const secName = htmlToText(chunk.slice(0, closeIdx), []).replace(/\s+/g, ' ').trim();
    const rest = chunk.slice(closeIdx + 5);
    const cauBlocks = [...rest.matchAll(/<div class="cau">([\s\S]*?)(?=<div class="cau">|$)/g)].map((m) => m[1]);
    const secQuestions = [];
    for (const block of cauBlocks) {
      const trimmed = block.split(/<p class="de-mo"/)[0];
      const numM = trimmed.match(/<b>\s*Câu\s*(\d+)\s*[.:]\s*<\/b>/i);
      const mucM = trimmed.match(/<span class="muc">\[([^\]]+)\]/);
      const paIdx = trimmed.search(/<div class="pa"/);
      let options = [];
      let contentHtml = paIdx >= 0 ? trimmed.slice(0, paIdx) : trimmed;
      if (paIdx >= 0) options = parseOptions(trimmed.slice(paIdx), bag);
      if (numM) contentHtml = contentHtml.replace(numM[0], ' ');
      if (mucM) contentHtml = contentHtml.replace(mucM[0], ' ');
      const content = htmlToText(contentHtml, bag);
      if (!content && options.length === 0) continue;
      const muc = parseMuc(mucM ? mucM[1] : '');
      const q = {
        number: numM ? Number(numM[1]) : null,
        section: secName || null,
        content,
        options,
        type: options.length >= 2 ? 'single_choice' : 'essay',
        level: muc.level,
        points: muc.points,
      };
      questions.push(q);
      secQuestions.push(q);
    }
    if (secQuestions.length > 0) sections.push({ name: secName, questions: secQuestions.length });
  }

  return {
    sourceUrl: url,
    title,
    meta,
    sections,
    questionCount: questions.length,
    questions,
  };
}
/** "Môn Toán · Lớp 1 · Cuối học kỳ 1 · năm học 2026-2027 · Thời gian 40 phút" */
function parseMeta(raw) {
  const parts = String(raw || '').split('·').map((p) => p.trim()).filter(Boolean);
  const meta = { subjectLabel: null, gradeLevel: null, typeLabel: null, schoolYear: null, durationMinutes: null };
  for (const p of parts) {
    let m;
    if ((m = p.match(/^Môn\s+(.+)$/i))) meta.subjectLabel = m[1].trim();
    else if ((m = p.match(/^Lớp\s+(\d+)$/i))) meta.gradeLevel = Number(m[1]);
    else if ((m = p.match(/^năm học\s+(.+)$/i))) meta.schoolYear = m[1].trim();
    else if ((m = p.match(/^Thời gian\s+([\d.]+)\s*phút$/i))) meta.durationMinutes = Math.round(Number(m[1]));
    else meta.typeLabel = p;
  }
  return meta;
}