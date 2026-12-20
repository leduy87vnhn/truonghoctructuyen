// Xem phạm vi đề hiện có theo môn/nhóm lớp trong DB local.
import { query } from '../src/db/pool.js';

const cols = await query(`SELECT column_name FROM information_schema.columns WHERE table_name='exams' ORDER BY ordinal_position`);
console.log('EXAM COLUMNS:', cols.rows.map((r) => r.column_name).join(', '));

const exams = await query(`
  SELECT e.subject, e.grade_level, e.kind, e.assessment_type, e.content_origin, COUNT(*)::int AS n
  FROM exams e
  GROUP BY 1,2,3,4,5
  ORDER BY 1,2
`);
console.log('EXAMS BY SUBJECT/GRADE:');
for (const r of exams.rows) console.log(`${r.subject ?? '—'} | lớp ${r.grade_level ?? '—'} | ${r.kind} | ${r.assessment_type} | ${r.content_origin} | ${r.n}`);

const ws = await query(`
  SELECT w.name, COUNT(e.id)::int AS n
  FROM workspaces w LEFT JOIN exams e ON e.workspace_id = w.id
  GROUP BY 1 ORDER BY 2 DESC LIMIT 10
`);
console.log('WORKSPACES:', JSON.stringify(ws.rows));
process.exit(0);