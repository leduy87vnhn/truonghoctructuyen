import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { classScope, getAccessibleClass } from '../lib/access.js';
import { forbidden, notFound, validate } from '../lib/http.js';

const r = Router();

r.get('/analytics/overview', async (req, res) => {
  const { rows } = await query(`SELECT sc.id,sc.physical_class_id,c.name class_name,s.name subject_name,latest.published_at,latest.student_count,latest.graded_count,latest.average FROM subject_classes sc JOIN classes c ON c.id=sc.physical_class_id JOIN subjects s ON s.id=sc.subject_id LEFT JOIN LATERAL(SELECT gp.published_at,count(gps.id)::int student_count,count(gps.average)::int graded_count,round(avg(gps.average),2) average FROM grade_publications gp JOIN grade_period_snapshots gps ON gps.publication_id=gp.id WHERE gp.subject_class_id=sc.id GROUP BY gp.id ORDER BY gp.published_at DESC LIMIT 1)latest ON true WHERE c.workspace_id=$1 AND sc.status='ACTIVE' AND ${classScope(req,'c','$2')} ORDER BY c.name,s.name`, [req.ws.id, req.user.id]);
  res.json(rows);
});

async function subjectClass(req, id, manage = false) {
  const { rows } = await query(`SELECT sc.*,c.workspace_id FROM subject_classes sc JOIN classes c ON c.id=sc.physical_class_id WHERE sc.id=$1 AND c.workspace_id=$2`, [id, req.ws.id]);
  if (!rows[0]) throw notFound('SUBJECT_CLASS_NOT_FOUND');
  await getAccessibleClass(req, rows[0].physical_class_id, { manage });
  return rows[0];
}

r.get('/analytics/classes/:id', async (req, res) => {
  await subjectClass(req, req.params.id);
  const termId = String(req.query.termId || '');
  const { rows } = await query(`WITH latest AS (SELECT id FROM grade_publications WHERE subject_class_id=$1 AND ($2::uuid IS NULL OR term_id=$2) ORDER BY published_at DESC LIMIT 1) SELECT count(*)::int student_count,count(average)::int graded_count,round(avg(average),2) average,min(average) minimum,max(average) maximum FROM grade_period_snapshots WHERE publication_id=(SELECT id FROM latest)`, [req.params.id, termId || null]);
  res.json({ subjectClassId: req.params.id, termId: termId || null, source: 'PUBLISHED_SNAPSHOT', ...rows[0] });
});
r.get('/analytics/classes/:id/terms',async(req,res)=>{await subjectClass(req,req.params.id);const{rows}=await query(`SELECT DISTINCT ON(gp.term_id) gp.term_id,t.name term_name,gp.published_at,count(gps.id)::int student_count,count(gps.average)::int graded_count,round(avg(gps.average),2) average,min(gps.average) minimum,max(gps.average) maximum FROM grade_publications gp JOIN academic_terms t ON t.id=gp.term_id JOIN grade_period_snapshots gps ON gps.publication_id=gp.id WHERE gp.subject_class_id=$1 GROUP BY gp.id,t.id ORDER BY gp.term_id,gp.published_at DESC`,[req.params.id]);res.json({subjectClassId:req.params.id,source:'PUBLISHED_SNAPSHOT',terms:rows});});

r.get('/analytics/assignments/:id', async (req, res) => {
  const { rows } = await query(`SELECT a.id,a.due_at,sc.physical_class_id FROM assignments a JOIN subject_classes sc ON sc.id=a.subject_class_id WHERE a.id=$1 AND a.workspace_id=$2`, [req.params.id, req.ws.id]);
  if (!rows[0]) throw notFound('ASSIGNMENT_NOT_FOUND');
  await getAccessibleClass(req, rows[0].physical_class_id);
  const stats = await query(`SELECT count(*)::int assigned,count(*) FILTER(WHERE ar.status IN('SUBMITTED','GRADED'))::int submitted,count(*) FILTER(WHERE sv.id IS NOT NULL AND NOT sv.is_late)::int on_time,count(*) FILTER(WHERE ar.status='ASSIGNED')::int missing FROM assignment_recipients ar LEFT JOIN LATERAL(SELECT v.id,v.is_late FROM submissions s JOIN submission_versions v ON v.submission_id=s.id WHERE s.recipient_id=ar.id ORDER BY v.revision DESC LIMIT 1)sv ON true WHERE ar.assignment_id=$1`, [req.params.id]);
  res.json({ assignmentId: req.params.id, denominator: stats.rows[0].assigned, ...stats.rows[0] });
});

r.get('/analytics/students/:enrollmentId', async (req, res) => {
  const { rows } = await query(`SELECT ce.id,ce.student_id,sc.id subject_class_id,sc.physical_class_id FROM class_enrollments ce JOIN subject_classes sc ON sc.physical_class_id=ce.class_id JOIN classes c ON c.id=ce.class_id WHERE ce.id=$1 AND c.workspace_id=$2`, [req.params.enrollmentId, req.ws.id]);
  if (!rows[0]) throw notFound('ENROLLMENT_NOT_FOUND');
  await getAccessibleClass(req, rows[0].physical_class_id);
  const snapshots = await query(`SELECT gp.term_id,gp.published_at,gps.average,gps.payload FROM grade_period_snapshots gps JOIN grade_publications gp ON gp.id=gps.publication_id WHERE gps.enrollment_id=$1 AND gp.subject_class_id=$2 ORDER BY gp.published_at DESC`, [req.params.enrollmentId, rows[0].subject_class_id]);
  res.json({ enrollmentId: req.params.enrollmentId, source: 'PUBLISHED_SNAPSHOT', periods: snapshots.rows });
});

r.post('/analytics/reports', async (req, res) => {
  const d = validate(z.object({ type: z.enum(['CLASS','ASSIGNMENT','STUDENT']), parameters: z.record(z.any()).default({}) }), req.body);
  if (!req.can('report.view')) throw forbidden('REPORT_EXPORT_DENIED');
  const { rows } = await query(`INSERT INTO analytics_report_jobs(workspace_id,requested_by,report_type,parameters) VALUES($1,$2,$3,$4) RETURNING *`, [req.ws.id, req.user.id, d.type, JSON.stringify(d.parameters)]);
  res.status(202).json(rows[0]);
});

r.get('/analytics/reports/:id', async (req, res) => {
  const { rows } = await query(`SELECT * FROM analytics_report_jobs WHERE id=$1 AND workspace_id=$2 AND requested_by=$3`, [req.params.id, req.ws.id, req.user.id]);
  if (!rows[0]) throw notFound('REPORT_NOT_FOUND');
  res.json(rows[0]);
});

r.patch('/analytics/alerts/:id', async (req, res) => {
  const d = validate(z.object({ status: z.enum(['ACKNOWLEDGED','RESOLVED']) }), req.body);
  if (!req.can('report.view')) throw forbidden('ALERT_REVIEW_DENIED');
  const { rows } = await query(`UPDATE analytics_alerts SET status=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING *`, [req.params.id, req.ws.id, d.status, req.user.id]);
  if (!rows[0]) throw notFound('ALERT_NOT_FOUND');
  res.json(rows[0]);
});
r.get('/analytics/alerts',async(req,res)=>{if(!req.can('report.view'))throw forbidden('ALERT_REVIEW_DENIED');const status=String(req.query.status||'OPEN');const{rows}=await query(`SELECT * FROM analytics_alerts WHERE workspace_id=$1 AND ($2='' OR status=$2) ORDER BY created_at DESC`,[req.ws.id,status]);res.json(rows);});
r.put('/analytics/alert-rules',async(req,res)=>{if(!req.can('report.view'))throw forbidden('ALERT_RULE_DENIED');const d=validate(z.object({subjectClassId:z.string().uuid(),threshold:z.number().min(0),enabled:z.boolean()}),req.body);await subjectClass(req,d.subjectClassId,true);const{rows}=await query(`INSERT INTO analytics_alert_rules(workspace_id,subject_class_id,threshold,enabled,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(subject_class_id,kind) DO UPDATE SET threshold=excluded.threshold,enabled=excluded.enabled,row_version=analytics_alert_rules.row_version+1,updated_at=now() RETURNING *`,[req.ws.id,d.subjectClassId,d.threshold,d.enabled,req.user.id]);res.json(rows[0]);});

export default r;
