// Xác thực các đề đã import (source_url NOT NULL): exam + questions + đáp án.
import { query } from '../../src/db/pool.js';

const exams = await query(`
  SELECT e.id, e.title, e.subject, e.grade_level, e.kind, e.assessment_type, e.content_origin,
         e.duration_minutes, e.status, e.published_at IS NOT NULL AS published, e.source_url,
         (SELECT count(*) FROM exam_questions eq WHERE eq.exam_id = e.id)::int AS n_questions
  FROM exams e WHERE e.source_url IS NOT NULL ORDER BY e.created_at DESC
`);
console.log('IMPORTED EXAMS:');
for (const r of exams.rows) console.log(JSON.stringify(r, null, 0).slice(0, 400));

const qs = await query(`
  SELECT q.type, q.difficulty, qv.content, qv.options, qv.correct_answer, qv.default_points, qv.explanation
  FROM exam_questions eq
  JOIN question_versions qv ON qv.id = eq.question_version_id
  JOIN questions q ON q.id = qv.question_id
  JOIN exams e ON e.id = eq.exam_id
  WHERE e.source_url IS NOT NULL
  ORDER BY eq.exam_id, eq.position
  LIMIT 8
`);
console.log('\nSAMPLE QUESTIONS:');
for (const r of qs.rows) {
  console.log(`- [${r.type}] (${r.difficulty}, ${r.default_points}đ) correct=${JSON.stringify(r.correct_answer)}`);
  console.log(`  ${String(r.content).slice(0, 100)}`);
  if (r.options?.length) console.log(`  options: ${r.options.map((o) => o.id).join(',')}`);
}
process.exit(0);