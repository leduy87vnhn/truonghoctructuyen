// Import đề đã crawl (cache JSON) vào DB — workspace "Thư viện đề công khai".
// Đề thật nguyên văn từ thuviennhatruong.edu.vn; đáp án trắc nghiệm do AI suy ra (xem derive-answers.mjs).
// Idempotency: bỏ qua đề đã có trong exams.source_url. MARKER trong description để đối soát.
// Dùng: node scripts/scrape/tnr-import.mjs [--grades=1,8] [--subjects=toan] [--limit=20] [--dry-run] [--out=scripts/scrape/cache]

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, tx } from '../../src/db/pool.js';
import { createQuestion } from '../../src/modules/questions.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../..');
const MARKER = '[PUBLIC-WEB-TNR-V1]';
const LIBRARY_NAME = 'Thư viện đề công khai';
const SOURCE_SITE = 'thuviennhatruong.edu.vn';

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}
const GRADES = String(arg('grades', '')).split(',').map(Number).filter(Boolean);
const SUBJECTS = arg('subjects', '') ? String(arg('subjects', '')).split(',').map((s) => s.trim()) : null;
const LIMIT = Number(arg('limit', '0')) || 0;
const DRY = process.argv.includes('--dry-run');
const OUT_DIR = path.resolve(backendDir, arg('out', 'scripts/scrape/cache'));

const DEFAULT_DURATION = { FIFTEEN_MINUTE: 15, ORAL: 15, FORTY_FIVE_MINUTE: 45, MIDTERM_1: 45, MIDTERM_2: 45, FINAL_1: 90, FINAL_2: 90 };

function difficultyFor(level) {
  const s = String(level || '').toLowerCase();
  if (/vận dụng cao|van dung cao/.test(s)) return 'application_high';
  if (/mức\s*3|vận dụng|van dung/.test(s)) return 'application_low';
  if (/mức\s*1|biết|biet/.test(s)) return 'recognition';
  return 'comprehension';
}

async function loadCacheFiles() {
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
      files.push({ grade, slug, file: path.join(OUT_DIR, dir, f) });
    }
  }
  return files;
}

/** Số câu trắc nghiệm thiếu đáp án (chưa chạy derive). */
function missingAnswers(exam) {
  return exam.questions.filter((q) => q.type === 'single_choice' && q.options?.length >= 2 && !q.derivedAnswer).length;
}

async function importExam(db, ctx, exam, meta) {
  const existing = await db.query(`SELECT id FROM exams WHERE source_url = $1`, [exam.sourceUrl]);
  if (existing.rows[0]) return { skipped: 'existing' };

  const subject = ctx.subjects.get(meta.subjectCode);
  if (!subject) return { skipped: 'subject', reason: meta.subjectCode };

  const duration = exam.meta?.durationMinutes ?? DEFAULT_DURATION[exam.assessmentType] ?? null;
  const description = [
    MARKER,
    `Nguồn đề: ${exam.sourceUrl} (${SOURCE_SITE} – HanoiSoft).`,
    'Đáp án câu trắc nghiệm do AI suy ra từ đề gốc; giáo viên nên kiểm tra trước khi giao cho học sinh.',
  ].join('\n');

  const examRow = await db.query(
    `INSERT INTO exams(workspace_id,title,subject,subject_id,grade_level,kind,description,duration_minutes,shuffle_questions,status,published_at,assessment_type,content_origin,source_url,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,'published',now(),$9,'WEB',$10,$11) RETURNING id`,
    [ctx.workspaceId, exam.title, subject.name, subject.id, String(meta.grade), exam.kind || 'test', description, duration, exam.assessmentType, exam.sourceUrl, ctx.userId],
  );
  const examId = examRow.rows[0].id;

  let questionCount = 0;
  for (let i = 0; i < exam.questions.length; i++) {
    const q = exam.questions[i];
    const isMc = q.type === 'single_choice' && q.options?.length >= 2;
    const points = Number.isFinite(q.points) && q.points > 0 ? q.points : 1;
    const created = await createQuestion(db, ctx.workspaceId, ctx.userId, {
      type: isMc ? 'single_choice' : 'essay',
      content: q.content,
      options: isMc ? q.options.map((o) => ({ id: o.key, text: String(o.text).slice(0, 2000) })) : [],
      correctAnswer: isMc ? q.derivedAnswer : null,
      explanation: isMc && q.derivedReason ? q.derivedReason : null,
      rubric: null,
      points,
      subject: subject.name,
      subjectId: subject.id,
      gradeLevel: String(meta.grade),
      topic: null,
      difficulty: difficultyFor(q.level),
      tags: [`lớp-${meta.grade}`, 'nguồn-tnr', ...(isMc ? ['dap-an-ai'] : [])],
    }, null, 'WEB');
    await db.query(
      `INSERT INTO exam_questions(exam_id,question_version_id,position,points) VALUES ($1,$2,$3,$4)`,
      [examId, created.version.id, i + 1, points],
    );
    questionCount += 1;
  }
  return { imported: true, examId, questionCount };
}

async function main() {
  const files = await loadCacheFiles();
  console.log(`${files.length} file cache. ${DRY ? 'DRY-RUN (không ghi DB).' : ''}`);

  const workspace = await pool.query(`SELECT id FROM workspaces WHERE name = $1 ORDER BY created_at LIMIT 1`, [LIBRARY_NAME]);
  if (!workspace.rows[0]) throw new Error(`Không tìm thấy workspace "${LIBRARY_NAME}".`);
  const user = await pool.query(`SELECT id FROM users ORDER BY is_system_admin DESC, created_at LIMIT 1`);
  if (!user.rows[0]) throw new Error('Chưa có tài khoản nào để sở hữu thư viện đề.');
  const subjects = await pool.query(`SELECT code, id, name FROM subjects WHERE status = 'ACTIVE'`);
  const subjectMap = new Map(subjects.rows.map((r) => [r.code, r]));
  const ctx = { workspaceId: workspace.rows[0].id, userId: user.rows[0].id, subjects: subjectMap };

  const stat = { imported: 0, questions: 0, skippedExisting: 0, skippedNoAnswer: 0, skippedSubject: 0, errors: 0, processed: 0 };
  for (const { grade, slug, file } of files) {
    const cache = JSON.parse(await fsp.readFile(file, 'utf8'));
    for (const exam of cache.exams) {
      if (LIMIT && stat.processed >= LIMIT) break;
      stat.processed += 1;
      const meta = { grade, subjectCode: cache.subjectCode };
      const miss = missingAnswers(exam);
      if (miss > 0) {
        stat.skippedNoAnswer += 1;
        console.log(`  skip (thiếu ${miss} đáp án): ${exam.title}`);
        continue;
      }
      if (DRY) { stat.imported += 1; stat.questions += exam.questions.length; console.log(`  [dry] sẽ nhập: ${exam.title} (${exam.questions.length} câu)`); continue; }
      try {
        const r = await tx((db) => importExam(db, ctx, exam, meta));
        if (r.skipped === 'existing') stat.skippedExisting += 1;
        else if (r.skipped === 'subject') { stat.skippedSubject += 1; console.log(`  skip (môn ${r.reason} không có trong danh mục): ${exam.title}`); }
        else if (r.imported) { stat.imported += 1; stat.questions += r.questionCount; console.log(`  + ${exam.title} (${r.questionCount} câu)`); }
      } catch (e) {
        stat.errors += 1;
        console.log(`  !! LỖI ${exam.title}: ${e.message?.slice(0, 200)}`);
      }
    }
    if (LIMIT && stat.processed >= LIMIT) break;
  }
  console.log(`\nKẾT QUẢ: nhập ${stat.imported} đề / ${stat.questions} câu | trùng bỏ qua ${stat.skippedExisting} | thiếu đáp án ${stat.skippedNoAnswer} | môn lạ ${stat.skippedSubject} | lỗi ${stat.errors}`);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });