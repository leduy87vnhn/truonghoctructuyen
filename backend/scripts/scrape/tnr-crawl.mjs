// Crawl đề thi từ thuviennhatruong.edu.vn: danh sách → chi tiết → parse → cache JSON.
// Dùng: node scripts/scrape/tnr-crawl.mjs [--grades=1,8,12] [--subjects=toan,vat-li]
//        [--per-type=10] [--max-pages=8] [--delay=700] [--out=scripts/scrape/cache] [--force]
// Cache theo ô (lớp × môn): merge + resume; bỏ qua URL đã crawl (trừ --force).

import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseExamDetail } from './tnr-parser.mjs';
import { SLUG_TO_SUBJECT, subjectValidForGrade, classifyType, kindForType } from './tnr-map.mjs';

const BASE = 'https://thuviennhatruong.edu.vn';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}
const hasFlag = (name) => process.argv.includes(`--${name}`);

const GRADES = String(arg('grades', '1,2,3,4,5,6,7,8,9,10,11,12')).split(',').map(Number).filter((g) => g >= 1 && g <= 12);
const SUBJECTS = arg('subjects', '') ? String(arg('subjects', '')).split(',').map((s) => s.trim()).filter(Boolean) : null;
const PER_TYPE = Number(arg('per-type', '10'));
const MAX_PAGES = Number(arg('max-pages', '8'));
const DELAY = Number(arg('delay', '700'));
const OUT_DIR = path.resolve(arg('out', 'scripts/scrape/cache'));
const FORCE = hasFlag('force');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchHtml(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'vi-VN,vi;q=0.9' }, signal: AbortSignal.timeout(25000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (attempt === retries) throw e;
      await sleep(DELAY * (attempt + 2));
    }
  }
  return null;
}

/** Các link đề chi tiết trên trang listing (duyệt theo thứ tự, không lặp). */
function detailLinks(listingHtml) {
  const out = [];
  const seen = new Set();
  for (const m of listingHtml.matchAll(/href="(\/thuviendientu_moi\/sach-[^"]+)"/g)) {
    if (!seen.has(m[1])) { seen.add(m[1]); out.push(BASE + m[1]); }
  }
  return out;
}

const quotaFull = (byType) => Object.entries(byType).every(([, n]) => n >= PER_TYPE);

/** Phát hiện các slug môn học có thật trên trang listing của một lớp. */
async function discoverSlugs(grade) {
  const html = await fetchHtml(`${BASE}/de-thi/lop-${grade}`);
  await sleep(DELAY);
  if (!html) return [];
  const slugs = [...new Set([...html.matchAll(/de-thi\/lop-\d+\/([a-z0-9-]+)"/g)].map((m) => m[1]))];
  return slugs.filter((s) => subjectValidForGrade(s, grade));
}

/** Loại đề ưu tiên theo tiêu đề/meta đã parse; fallback theo slug URL. */
function finalType(parsed, urlType) {
  const t = classifyType(`${parsed.title} ${parsed.meta?.typeLabel ?? ''}`);
  return t !== 'OTHER' ? t : urlType;
}

async function crawlCell(grade, slug) {
  const cachePath = path.join(OUT_DIR, `lop-${grade}`, `${slug}.json`);
  let cache = { grade, slug, subjectCode: SLUG_TO_SUBJECT[slug]?.code ?? null, updatedAt: null, exams: [] };
  try { cache = JSON.parse(await fsp.readFile(cachePath, 'utf8')); } catch { /* ô mới */ }
  const doneUrls = new Set(cache.exams.map((e) => e.sourceUrl));
  const byType = {};
  for (const e of cache.exams) byType[e.assessmentType] = (byType[e.assessmentType] || 0) + 1;

  let collected = 0;
  let skipped = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const listUrl = page === 1 ? `${BASE}/de-thi/lop-${grade}/${slug}` : `${BASE}/de-thi/lop-${grade}/${slug}/trang-${page}`;
    const html = await fetchHtml(listUrl);
    await sleep(DELAY + Math.floor(Math.random() * 300));
    if (!html) break;
    const links = detailLinks(html);
    if (links.length === 0) break;
    for (const url of links) {
      const urlType = classifyType(decodeURIComponent(url));
      if ((byType[urlType] || 0) >= PER_TYPE) continue;
      if (doneUrls.has(url) && !FORCE) continue;
      const detail = await fetchHtml(url);
      await sleep(DELAY + Math.floor(Math.random() * 300));
      if (!detail) { skipped++; continue; }
      let parsed;
      try { parsed = parseExamDetail(detail, url); } catch (e) { console.log(`  !! parse lỗi ${url}: ${e.message}`); skipped++; continue; }
      if (!parsed.questions || parsed.questions.length === 0) { skipped++; continue; } // tài liệu doc/pdf không có câu hỏi inline
      const type = finalType(parsed, urlType);
      cache.exams.push({ ...parsed, assessmentType: type, kind: kindForType(type), fetchedAt: new Date().toISOString() });
      byType[type] = (byType[type] || 0) + 1;
      doneUrls.add(url);
      collected++;
    }
    if (quotaFull(byType)) break;
  }
  cache.updatedAt = new Date().toISOString();
  await fsp.mkdir(path.dirname(cachePath), { recursive: true });
  await fsp.writeFile(cachePath, JSON.stringify(cache, null, 1));
  return { grade, slug, subjectCode: cache.subjectCode, collected, skipped, byType, total: cache.exams.length };
}

async function main() {
  const cells = [];
  for (const grade of GRADES) {
    const slugs = await discoverSlugs(grade);
    const chosen = SUBJECTS ? slugs.filter((s) => SUBJECTS.includes(s)) : slugs;
    console.log(`lop-${grade}: ${chosen.length} môn [${chosen.join(', ')}]`);
    for (const slug of chosen) cells.push([grade, slug]);
  }
  console.log(`Crawl ${cells.length} ô (lớp × môn), quota ${PER_TYPE}/loại, tối đa ${MAX_PAGES} trang/listing, delay ${DELAY}ms`);
  const stats = [];
  for (const [grade, slug] of cells) {
    process.stdout.write(`lop-${grade}/${slug} ... `);
    try {
      const r = await crawlCell(grade, slug);
      stats.push(r);
      console.log(`+${r.collected} mới (tổng ${r.total}, bỏ qua ${r.skipped}) ${JSON.stringify(r.byType)}`);
    } catch (e) {
      console.log(`LỖI: ${e.message}`);
      stats.push({ grade, slug, error: e.message });
    }
  }
  const summary = path.join(OUT_DIR, `_summary-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`);
  await fsp.writeFile(summary, JSON.stringify(stats, null, 1));
  const tot = stats.reduce((a, s) => a + (s.collected || 0), 0);
  console.log(`\nXONG: +${tot} đề mới trong ${stats.length} ô. Summary: ${summary}`);
}

main().catch((e) => { console.error(e); process.exit(1); });