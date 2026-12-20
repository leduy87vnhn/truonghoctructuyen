// Suu lai dap an cho nhung cau TN con thieu bang AI local — hoi TUNG CAU mot,
// chi lay 1 ky tu (khong can JSON), co salvage regex. Gioi han:toi da 2 lan/cau.
// Cach dung: node scripts/scrape/derive-stubborn.mjs [--grades=1,2] [--subjects=toan] [--limit=0] [--concurrency=2]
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
const LIMIT = Number(arg('limit', '0')) || 0;
const CONCURRENCY = Math.max(1, Number(arg('concurrency', '2')));
const OUT_DIR = path.resolve(backendDir, arg('out', 'scripts/scrape/cache'));

let deployEnv = {};
try { deployEnv = dotenv.parse(await fsp.readFile(path.join(backendDir, '.env.deploy'), 'utf8')); } catch { /* khong co file */ }
const apiKey = process.env.OPENAI_API_KEY || deployEnv.OPENAI_API_KEY;
const model = process.env.OPENAI_MODEL || deployEnv.OPENAI_MODEL || 'qwen4';
const baseURL = process.env.OPENAI_BASE_URL || deployEnv.OPENAI_BASE_URL || undefined;
if (!apiKey) { console.error('Thieu OPENAI_API_KEY'); process.exit(1); }
const { default: OpenAI } = await import('openai');
const client = new OpenAI({ apiKey, baseURL });
console.log(`Model: ${model} | baseURL: ${baseURL || 'default'} | concurrency: ${CONCURRENCY}`);

const SYSTEM = 'Ban la tro thu tra loi trac nghiem. Chi tra ve DUY NHAT mot ky tu chu cai (A/B/C/D...) la phuong an dung nhat, khong them bat ky chu hay ky hieu nao khac.';

function promptFor(exam, q) {
  const lines = [`Cau hoi trac nghiem ( lop ${exam.grade}, mon ${exam.slug} ):`];
  lines.push(`Cau ${q.number}: ${q.content.replace(/\s+/g, ' ').trim()}`);
  for (const o of q.options) lines.push(`${o.key}. ${String(o.text).replace(/\s+/g, ' ').trim()}`);
  lines.push('');
  lines.push('Chi tra ve 1 ky tu: phuong an dung nhat.');
  return lines.join('\n');
}

function pickLetter(text, keys) {
  const t = String(text ?? '');
  const mj = t.match(/"answer"\s*:\s*"?([A-Za-z])/);
  if (mj && keys.includes(mj[1].toUpperCase())) return mj[1].toUpperCase();
  const re = new RegExp(`\\b(${keys.join('|')})\\b`, 'g');
  let m;
  let last = null;
  while ((m = re.exec(t)) !== null) last = m[1];
  if (last) return last.toUpperCase();
  const upper = t.toUpperCase();
  for (const k of keys) {
    const i = upper.lastIndexOf(k);
    if (i >= 0) return k;
  }
  return null;
}

const stat = { tried: 0, fixed: 0, failed: 0 };

async function processFile(file) {
  const cache = JSON.parse(await fsp.readFile(file, 'utf8'));
  if (!Array.isArray(cache.exams)) return;
  let dirty = false;
  for (const exam of cache.exams) {
    for (const q of exam.questions) {
      if (LIMIT && stat.tried >= LIMIT) break;
      const isMc = q.type === 'single_choice' && q.options?.length >= 2;
      if (!isMc || q.derivedAnswer) continue;
      stat.tried += 1;
      const keys = q.options.map((o) => String(o.key).toUpperCase());
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        try {
          const res = await client.chat.completions.create({
            model,
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content: promptFor(exam, q) },
            ],
            max_completion_tokens: 2048,
          });
          const letter = pickLetter(res.choices?.[0]?.message?.content, keys);
          if (letter) {
            q.derivedAnswer = letter;
            q.derivedReason = `AI local (${model}) chon ${letter} — cuu lai bang cau hoi 1-ky-tu.`;
            ok = true;
          }
        } catch (e) {
          console.log(`  ! API ${cache.grade}/${cache.slug} q${q.number}: ${String(e.message).slice(0, 100)}`);
        }
      }
      if (ok) {
        stat.fixed += 1;
        dirty = true;
        console.log(`  OK ${cache.grade}/${cache.slug} ${exam.title?.slice(0, 50)} q${q.number} -> ${q.derivedAnswer}`);
      } else {
        stat.failed += 1;
        console.log(`  FAIL ${cache.grade}/${cache.slug} q${q.number}: ${String(q.content).replace(/\s+/g, ' ').slice(0, 90)}`);
      }
    }
  }
  if (dirty) {
    for (const exam of cache.exams) { exam.answerSource = 'AI'; exam.derivedAt = new Date().toISOString(); }
    await fsp.writeFile(file, JSON.stringify(cache, null, 1));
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
      if (!f.endsWith('.json') || f.startsWith('_')) continue;
      const slug = f.replace(/\.json$/, '');
      if (SUBJECTS && !SUBJECTS.includes(slug)) continue;
      files.push(path.join(OUT_DIR, dir, f));
    }
  }
  console.log(`${files.length} file cachequet.`);
  const queue = [...files];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length && (!LIMIT || stat.tried < LIMIT)) {
      const file = queue.shift();
      if (!file) break;
      try { await processFile(file); } catch (e) { console.log(`  !! ${path.basename(file)}: ${String(e.message).slice(0, 120)}`); }
    }
  }));
  console.log(`XONG: thu ${stat.tried} cau — duoc ${stat.fixed}, that bai ${stat.failed}.`);
}

main().catch((e) => { console.error(e); process.exit(1); });