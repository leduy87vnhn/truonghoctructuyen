import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { notFound, validate } from '../lib/http.js';
import { withAiQuota } from '../lib/subscriptionPolicy.js';
import { curriculumKnowledgeSummaryV2 } from '../lib/ai.js';

const r = Router();

r.get('/catalog', async (req, res) => {
  const d = validate(z.object({ grade: z.coerce.number().int().min(1).max(12) }), req.query);
  const { rows } = await query(`SELECT id,code,name FROM subjects WHERE status='ACTIVE' AND $1=ANY(grade_levels) ORDER BY sort_order,name`, [d.grade]);
  res.json(rows);
});

r.get('/:grade/:subjectId', async (req, res) => {
  const d = validate(z.object({ grade: z.coerce.number().int().min(1).max(12), subjectId: z.string().uuid() }), req.params);
  const subject = (await query(`SELECT id,name,grade_levels FROM subjects WHERE id=$1 AND status='ACTIVE'`, [d.subjectId])).rows[0];
  if (!subject || !subject.grade_levels.includes(d.grade)) throw notFound('SUBJECT_GRADE_NOT_FOUND');
  let row = (await query(`SELECT * FROM curriculum_knowledge_summaries WHERE grade_level=$1 AND subject_id=$2`, [d.grade, subject.id])).rows[0];
  if (!row) {
    let routeUsed;
    const content = await withAiQuota({ query }, { accountId: req.user.id, capability: 'ASSIST_TEXT' }, async (route) => {
      routeUsed = route;
      return curriculumKnowledgeSummaryV2({ gradeLevel: d.grade, subject: subject.name, route });
    });
    row = (await query(
      `INSERT INTO curriculum_knowledge_summaries(grade_level,subject_id,content,provider,model,generated_by)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(grade_level,subject_id) DO UPDATE SET subject_id=EXCLUDED.subject_id RETURNING *`,
      [d.grade, subject.id, JSON.stringify(content), routeUsed?.provider || null, routeUsed?.model || null, req.user.id],
    )).rows[0];
  }
  res.json({ gradeLevel: d.grade, subject: { id: subject.id, name: subject.name }, content: row.content, updatedAt: row.updated_at,
    note: 'Nội dung cốt lõi chung theo Chương trình GDPT 2018; tên và thứ tự bài có thể khác giữa các bộ sách giáo khoa.' });
});

export default r;
