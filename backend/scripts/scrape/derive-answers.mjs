// Suy ra đáp án cho câu TRẮC NGHIỆM trong cache crawl bằng OpenAI (đề giữ nguyên văn, chỉ đáp án do AI chọn).
// Key đọc từ process.env hoặc backend/.env.deploy. Kết quả ghi vào chính file cache (resume được).
// Dùng: node scripts/scrape/derive-answers.mjs [--grades=1,8] [--subjects=toan] [--limit=50] [--concurrency=4]

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../..');

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}
const GRADES = String(arg('grades', '')).split(',').map(Number).filter(Boolean);
const SUBJECTS = arg('subjects', '') ? String(arg('subjects', '')).split(',').map((s) => s.trim()) : null;
const LIMIT = Number(arg('limit', '0')) || 0; // 0 = không giới hạn
const CONCURRENCY = Math.max(1, Number(arg('concurrency', '4')));
const OUT_DIR = path.resolve(backendDir, arg('out', 'scripts/scrape/cache'));

// --- Nạp key OpenAI (ưu tiên env thật, sau đó .env.deploy) ---
let deployEnv = {};
try { deployEnv = dotenv.parse(await fsp.readFile(path.join(backendDir, '.env.deploy'), 'utf8')); } catch { /* không có file */ }
const apiKey = process.env.OPENAI_API_KEY || deployEnv.OPENAI_API_KEY;
const model = process.env.OPENAI_MODEL || deployEnv.OPENAI_MODEL || 'gpt-5.4';
const baseURL = process.env.OPENAI_BASE_URL || deployEnv.OPENAI_BASE_URL || undefined;
if (!apiKey) { console.error('Thiếu OPENAI_API_KEY (đặt biến môi trường hoặc có backend/.env.deploy).'); process.exit(1); }
const { default: OpenAI } = await import('openai');
const client = new OpenAI({ apiKey, baseURL });
console.log(`Model: ${model} | baseURL: ${baseURL || 'default'} | concurrency: ${CONCURRENCY}`);

const SYSTEM = 'Bạn là trợ thủ trích xuất JSON chuẩn, không thêm bất kỳ chữ nào ngoài JSON.';

function buildPrompt(exam, mcqs) {
  const lines = [
    `Dưới đây là ${mcqs.length} câu hỏi trắc nghiệm tiếng Việt (lớp ${exam.grade}, môn ${exam.slug}) trích từ đề thi thật.`,
    'Với mỗi câu, chọn ĐÚNG 1 phương án đúng nhất (có thể tính toán/lập luận kỹ trước khi chọn).',
    'Trả về DUY NHẤT một mảng JSON, mỗi phần tử {"n":<số câu>,"answer":"<chữ cái phương án>","reason":"<giải thích ngắn ≤200 ký tự>"}.',
    '',
  ];
  for (const q of mcqs) {
    lines.push(`Câu ${q.number}: ${q.content.replace(/\s+/g, ' ').trim()}`);
    for (const o of q.options) lines.push(`${o.key}. ${o.text.replace(/\s+/g, ' ').trim()}`);
    lines.push('');
  }
  return lines.join('\n');
}

function extractJson(text) {
  try { return JSON.parse(text); } catch { /* tiếp */ }
  const s = String(text);
  const a = s.indexOf('[');
  const b = s.lastIndexOf(']');
  if (a >= 0 && b > a) {
    try { return JSON.parse(s.slice(a, b + 1)); } catch { /* tiếp */ }
  }
  return null;
}

async function callOnce(exam, mcqs) {
  const res = await client.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: buildPrompt(exam, mcqs) },
    ],
    max_completion_tokens: 16384,
  });
  return res.choices?.[0]?.message?.content ?? '';
}

/** Trả về map n → {answer, reason} hợp lệ cho các câu trong mcqs (thử lại 1 lần với câu còn thiếu/sai). */
async function deriveForExam(exam, mcqs) {
  const valid = new Map();
  let todo = mcqs;
  for (let attempt = 0; attempt < 2 && todo.length > 0; attempt++) {
    let parsed;
    try { parsed = extractJson(await callOnce(exam, todo)); } catch (e) { console.log(`    ! lỗi API: ${e.message?.slice(0, 120)}`); break; }
    if (!Array.isArray(parsed)) { console.log('    ! JSON hỏng'); break; }
    const byN = new Map(mcqs.map((q) => [q.number, q]));
    const next = [];
    for (const item of parsed) {
      const q = byN.get(Number(item?.n));
      if (!q) continue;
      const ans = String(item.answer ?? '').trim().toUpperCase();
      if (!q.options.some((o) => o.key === ans)) { next.push(q); continue; }
      valid.set(q.number, { answer: ans, reason: String(item.reason ?? '').slice(0, 300) });
    }
    todo = next;
  }
  return valid;
}
async function processFile(file, stat) {
  const cache = JSON.parse(await fsp.readFile(file, 'utf8'));
  for (const exam of cache.exams) {
    const mcqs = exam.questions.filter((q) => q.type === 'single_choice' && q.options?.length >= 2 && !q.derivedAnswer);
    if (mcqs.length === 0) continue;
    if (LIMIT && stat.processed >= LIMIT) break;
    const valid = await deriveForExam(exam, mcqs);
    for (const [n, v] of valid) {
      const q = exam.questions.find((x) => x.number === n);
      if (q) { q.derivedAnswer = v.answer; q.derivedReason = v.reason; }
    }
    exam.answerSource = 'AI';
    exam.derivedAt = new Date().toISOString();
    await fsp.writeFile(file, JSON.stringify(cache, null, 1));
    stat.processed += 1;
    console.log(`  ${cache.grade}/${cache.slug} #${stat.processed}: ${mcqs.length} TN → ${valid.size} đáp án${valid.size < mcqs.length ? ` (thiếu ${mcqs.length - valid.size})` : ''}`);
  }
}

async function main() {
  const files = [];
  for (const dir of await fsp.readdir(OUT_DIR)) {
    const m = dir.match(/^lop-(\d+)$/);
    if (!m) continue;
    const grade = Number(m[1]);
    if (GRADES.length && !GRADES.includes(grade)) continue;
    for (const f of await fsp.readdir(path.join(OUT_DIR, dir))) {
      if (!f.endsWith('.json')) continue;
      const slug = f.replace(/\.json$/, '');
      if (SUBJECTS && !SUBJECTS.includes(slug)) continue;
      files.push(path.join(OUT_DIR, dir, f));
    }
  }
  console.log(`${files.length} file cache cần xử lý.`);
  const stat = { processed: 0 };
  const queue = [...files];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length && (!LIMIT || stat.processed < LIMIT)) {
      const file = queue.shift();
      if (!file) break;
      try { await processFile(file, stat); } catch (e) { console.log(`  !! ${path.basename(file)}: ${e.message?.slice(0, 150)}`); }
    }
  }));
  console.log(`XONG: đã suy đáp án cho ${stat.processed} đề.`);
}

main().catch((e) => { console.error(e); process.exit(1); });