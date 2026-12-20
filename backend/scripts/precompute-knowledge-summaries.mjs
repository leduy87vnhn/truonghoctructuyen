import { pool, query } from '../src/db/pool.js';
import { config } from '../src/config.js';
import { curriculumKnowledgeSummaryV2 } from '../src/lib/ai.js';

const force = process.argv.includes('--force');
const gradeArg = process.argv.find((x) => x.startsWith('--grade='));
const onlyGrade = gradeArg ? Number(gradeArg.split('=')[1]) : null;
const route = { provider: 'LOCAL', model: config.localAi.model };

if (!config.localAi.enabled || !config.localAi.baseURL) throw new Error('LOCAL_AI_NOT_CONFIGURED');

const { rows: jobs } = await query(
  `SELECT s.id,s.code,s.name,g.grade
     FROM subjects s CROSS JOIN LATERAL unnest(s.grade_levels) g(grade)
    WHERE s.status='ACTIVE' AND ($1::int IS NULL OR g.grade=$1)
    ORDER BY CASE s.code
      WHEN 'MATH' THEN 1 WHEN 'VIETNAMESE' THEN 2 WHEN 'LITERATURE' THEN 2
      WHEN 'ENGLISH' THEN 3 WHEN 'NATURE_SOCIETY' THEN 4 WHEN 'SCIENCE' THEN 4
      WHEN 'NATURAL_SCIENCE' THEN 4 WHEN 'PHYSICS' THEN 4 WHEN 'CHEMISTRY' THEN 4 WHEN 'BIOLOGY' THEN 4
      WHEN 'HISTORY_GEOGRAPHY' THEN 5 WHEN 'HISTORY' THEN 5 WHEN 'GEOGRAPHY' THEN 5 ELSE 10 END,
      g.grade,s.sort_order`,
  [onlyGrade],
);

let done = 0, skipped = 0, failed = 0;
console.log(`[knowledge] ${jobs.length} mục; local=${config.localAi.baseURL}; model=${route.model}; force=${force}`);
for (const job of jobs) {
  const current = (await query(`SELECT content FROM curriculum_knowledge_summaries WHERE grade_level=$1 AND subject_id=$2`, [job.grade, job.id])).rows[0];
  if (!force && Number(current?.content?.schemaVersion) >= 2 && current.content?.chapters?.length) {
    skipped += 1; console.log(`[knowledge] SKIP lớp ${job.grade} · ${job.name}`); continue;
  }
  const started = Date.now();
  try {
    console.log(`[knowledge] START lớp ${job.grade} · ${job.name}`);
    const content = await curriculumKnowledgeSummaryV2({ gradeLevel: job.grade, subject: job.name, route });
    const lessonCount = content.chapters.reduce((n, x) => n + x.lessons.length, 0);
    if (!content.overview || !content.chapters.length || lessonCount < 3) throw new Error(`Nội dung quá ngắn (${content.chapters.length} chương, ${lessonCount} bài)`);
    await query(
      `INSERT INTO curriculum_knowledge_summaries(grade_level,subject_id,content,provider,model,generated_by)
       VALUES($1,$2,$3,'LOCAL',$4,NULL)
       ON CONFLICT(grade_level,subject_id) DO UPDATE SET content=EXCLUDED.content,provider=EXCLUDED.provider,model=EXCLUDED.model,generated_by=NULL,updated_at=now()`,
      [job.grade, job.id, JSON.stringify(content), route.model],
    );
    done += 1;
    console.log(`[knowledge] DONE lớp ${job.grade} · ${job.name}: ${content.chapters.length} chương, ${lessonCount} bài, ${Math.round((Date.now()-started)/1000)}s`);
  } catch (error) {
    failed += 1;
    console.error(`[knowledge] FAIL lớp ${job.grade} · ${job.name}: ${error?.message || error}`);
  }
}
console.log(`[knowledge] FINISH done=${done} skipped=${skipped} failed=${failed}`);
await pool.end();
if (failed) process.exitCode = 2;
