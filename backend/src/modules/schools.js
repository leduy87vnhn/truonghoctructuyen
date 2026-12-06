import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { requireSystemAdmin } from '../middleware/auth.js';
import { conflict, forbidden, notFound, validate } from '../lib/http.js';
import { audit } from '../lib/util.js';
import { config } from '../config.js';
import { uploadPrivateImages } from '../lib/uploads.js';

const router = Router();
const levels = ['PRESCHOOL','PRIMARY','LOWER_SECONDARY','UPPER_SECONDARY','VOCATIONAL','HIGHER_EDUCATION','OTHER'];
export const normalizeSchoolName = (value) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
export const normalizeSchoolPhone = (value) => value.trim().replace(/[^0-9+]/g, '');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
async function canAdminSchool(req, schoolId) { if (req.user.isSystemAdmin) return true; return Boolean((await query(`SELECT 1 FROM user_role_assignments WHERE user_id=$1 AND scope_type='school' AND scope_id=$2 AND role_code='school_admin' AND revoked_at IS NULL`,[req.user.id,schoolId])).rows[0]); }

const schoolSchema = z.object({
  name: z.string().trim().min(2).max(250),
  phone: z.string().trim().min(6).max(32),
  address: z.string().trim().min(3).max(1000),
  levels: z.array(z.enum(levels)).min(1),
  website: z.string().url().max(500).nullish().or(z.literal('')),
  officialCode: z.string().trim().max(80).nullish(),
});

const publicSelect = `s.id,s.name,s.phone,s.address,s.website,s.official_code,s.status,s.row_version,s.created_at,
  COALESCE(array_agg(l.level_code ORDER BY l.level_code) FILTER (WHERE l.level_code IS NOT NULL),'{}') AS levels`;

router.get('/', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const level = String(req.query.level || '').trim();
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
  const { rows } = await query(
    `SELECT ${publicSelect} FROM schools s LEFT JOIN school_education_levels l ON l.school_id=s.id
     WHERE ($1='' OR s.name_norm LIKE '%'||$1||'%' OR s.phone_norm LIKE '%'||$2||'%' OR lower(s.address) LIKE '%'||lower($1)||'%')
       AND ($3='' OR s.status=$3) AND ($4='' OR EXISTS (SELECT 1 FROM school_education_levels x WHERE x.school_id=s.id AND x.level_code=$4))
     GROUP BY s.id ORDER BY (s.status='VERIFIED') DESC,s.name LIMIT $5`,
    [normalizeSchoolName(q), normalizeSchoolPhone(q), status, level, limit],
  );
  res.json(rows);
});

router.post('/duplicate-check', async (req, res) => {
  const d = validate(schoolSchema.pick({ name: true, phone: true, address: true, officialCode: true }).partial({ officialCode: true }), req.body);
  const nameNorm = normalizeSchoolName(d.name); const phoneNorm = normalizeSchoolPhone(d.phone);
  const exact = await query(`SELECT id,name,address,status FROM schools WHERE name_norm=$1 AND phone_norm=$2`, [nameNorm, phoneNorm]);
  const candidates = await query(`SELECT id,name,address,phone,status FROM schools WHERE name_norm LIKE '%'||$1||'%' OR phone_norm=$2 LIMIT 10`, [nameNorm, phoneNorm]);
  res.json({ exactMatch: exact.rows[0] || null, candidates: candidates.rows });
});

router.post('/', async (req, res) => {
  const d = validate(schoolSchema, req.body); const nameNorm = normalizeSchoolName(d.name); const phoneNorm = normalizeSchoolPhone(d.phone);
  const school = await tx(async (c) => {
    const dup = await c.query('SELECT id,name,status FROM schools WHERE name_norm=$1 AND phone_norm=$2', [nameNorm, phoneNorm]);
    if (dup.rows[0]) throw conflict('SCHOOL_DUPLICATE', `Trường đã tồn tại: ${dup.rows[0].name}`);
    const { rows } = await c.query(`INSERT INTO schools(name,name_norm,phone,phone_norm,address,website,official_code,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [d.name,nameNorm,d.phone,phoneNorm,d.address,d.website||null,d.officialCode||null,req.user.id]);
    for (const level of [...new Set(d.levels)]) await c.query('INSERT INTO school_education_levels VALUES($1,$2)', [rows[0].id, level]);
    await audit(c, { userId:req.user.id, action:'school.create', entity:'school', entityId:rows[0].id });
    return { ...rows[0], levels:d.levels };
  });
  res.status(201).json(school);
});

router.get('/:id', async (req, res) => {
  const { rows } = await query(`SELECT ${publicSelect} FROM schools s LEFT JOIN school_education_levels l ON l.school_id=s.id WHERE s.id=$1 GROUP BY s.id`, [req.params.id]);
  if (!rows[0]) throw notFound('SCHOOL_NOT_FOUND'); res.json(rows[0]);
});

router.get('/:id/academic-years', async (req,res)=>{
  const {rows}=await query(`SELECT y.*,COALESCE(json_agg(json_build_object('id',t.id,'code',t.code,'name',t.name,'start_date',t.start_date,'end_date',t.end_date) ORDER BY t.start_date) FILTER (WHERE t.id IS NOT NULL),'[]') AS terms
    FROM academic_years y LEFT JOIN academic_terms t ON t.academic_year_id=y.id WHERE y.school_id=$1 GROUP BY y.id ORDER BY y.start_date DESC`,[req.params.id]);
  res.json(rows);
});

router.post('/:id/academic-years', async (req,res)=>{
  const d=validate(z.object({code:z.string().trim().min(3).max(20),startDate:z.string().date(),endDate:z.string().date(),terms:z.array(z.object({code:z.string().trim().max(20),name:z.string().trim().max(100),startDate:z.string().date(),endDate:z.string().date()})).default([])}),req.body);
  const grant=await query(`SELECT 1 FROM user_role_assignments WHERE user_id=$1 AND scope_type='school' AND scope_id=$2 AND role_code='school_admin' AND revoked_at IS NULL`,[req.user.id,req.params.id]);
  if(!req.user.isSystemAdmin&&!grant.rows[0]) throw forbidden('SCOPE_DENIED');
  const year=await tx(async(c)=>{ const y=await c.query(`INSERT INTO academic_years(school_id,code,start_date,end_date) VALUES($1,$2,$3,$4) RETURNING *`,[req.params.id,d.code,d.startDate,d.endDate]);
    for(const term of d.terms){ if(term.startDate<d.startDate||term.endDate>d.endDate||term.startDate>term.endDate) throw conflict('TERM_OUTSIDE_YEAR'); await c.query(`INSERT INTO academic_terms(academic_year_id,code,name,start_date,end_date) VALUES($1,$2,$3,$4,$5)`,[y.rows[0].id,term.code,term.name,term.startDate,term.endDate]); }
    await audit(c,{userId:req.user.id,action:'school.academic_year.create',entity:'academic_year',entityId:y.rows[0].id}); return y.rows[0]; });
  res.status(201).json(year);
});

router.post('/:id/verification-requests', async (req, res) => {
  const d = validate(z.object({ claimedPosition:z.enum(['PRINCIPAL','VICE_PRINCIPAL']) }), req.body);
  const exists = await query('SELECT 1 FROM schools WHERE id=$1 AND status<>\'MERGED\'', [req.params.id]);
  if (!exists.rows[0]) throw notFound('SCHOOL_NOT_FOUND');
  const { rows } = await query(`INSERT INTO school_verification_requests(school_id,requester_id,claimed_position)
    VALUES($1,$2,$3) RETURNING *`, [req.params.id,req.user.id,d.claimedPosition]);
  res.status(201).json(rows[0]);
});

router.post('/verification-requests/:id/submit', async (req, res) => {
  const { rows } = await query(`UPDATE school_verification_requests SET status='SUBMITTED',submitted_at=now(),row_version=row_version+1,updated_at=now()
    WHERE id=$1 AND requester_id=$2 AND status IN ('DRAFT','NEEDS_INFO') RETURNING *`, [req.params.id,req.user.id]);
  if (!rows[0]) throw conflict('VERIFICATION_STATE_INVALID');
  await query(`UPDATE schools SET status='PENDING_VERIFICATION',row_version=row_version+1,updated_at=now() WHERE id=$1`, [rows[0].school_id]);
  res.json(rows[0]);
});

router.post('/verification-requests/:id/evidence',uploadPrivateImages.single('file'),async(req,res)=>{if(!req.file)throw conflict('EVIDENCE_REQUIRED');const vr=(await query(`SELECT * FROM school_verification_requests WHERE id=$1 AND requester_id=$2`,[req.params.id,req.user.id])).rows[0];if(!vr||!['DRAFT','NEEDS_INFO'].includes(vr.status))throw conflict('VERIFICATION_STATE_INVALID');const kind=String(req.body.kind||'AUTHORITY_PROOF').trim().slice(0,32);const out=await tx(async c=>{const asset=(await c.query(`INSERT INTO file_assets(uploaded_by,storage_path,original_name,mime_type,size_bytes) VALUES($1,$2,$3,$4,$5) RETURNING id`,[req.user.id,req.file.filename,req.file.originalname,req.file.mimetype,req.file.size])).rows[0];const version=Number(vr.evidence_version)+1;const doc=(await c.query(`INSERT INTO school_verification_documents(request_id,file_id,kind,version,uploaded_by) VALUES($1,$2,$3,$4,$5) RETURNING *`,[vr.id,asset.id,kind,version,req.user.id])).rows[0];await c.query(`UPDATE school_verification_requests SET evidence_version=$2,row_version=row_version+1,updated_at=now() WHERE id=$1`,[vr.id,version]);return doc;});res.status(201).json(out);});
router.get('/verification-evidence/:id/file',async(req,res)=>{const x=(await query(`SELECT d.*,f.storage_path,f.original_name,f.mime_type,vr.requester_id,vr.school_id FROM school_verification_documents d JOIN file_assets f ON f.id=d.file_id JOIN school_verification_requests vr ON vr.id=d.request_id WHERE d.id=$1`,[req.params.id])).rows[0];if(!x)throw notFound('EVIDENCE_NOT_FOUND');if(x.requester_id!==req.user.id&&!await canAdminSchool(req,x.school_id))throw notFound('EVIDENCE_NOT_FOUND');res.type(x.mime_type||'application/octet-stream').set('Content-Disposition',`inline; filename="school-evidence-${x.id}${path.extname(x.original_name||'')}"`).sendFile(path.resolve(config.privateUploadDir,x.storage_path));});

router.post('/:id/profile-change-requests',async(req,res)=>{if(!await canAdminSchool(req,req.params.id))throw forbidden('SCOPE_DENIED');const d=validate(schoolSchema.partial().refine(x=>Object.keys(x).length>0),req.body);const{rows}=await query(`INSERT INTO school_profile_change_requests(school_id,requested_by,changes) VALUES($1,$2,$3) RETURNING *`,[req.params.id,req.user.id,JSON.stringify(d)]);res.status(201).json(rows[0]);});
router.post('/:id/member-invitations',async(req,res)=>{if(!await canAdminSchool(req,req.params.id))throw forbidden('SCOPE_DENIED');const d=validate(z.object({personId:z.string().uuid(),position:z.string().trim().min(2).max(32)}),req.body);const token=crypto.randomBytes(32).toString('base64url');const{rows}=await query(`INSERT INTO school_member_invitations(school_id,person_id,position,invited_by,token_hash,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '7 days') RETURNING id,expires_at`,[req.params.id,d.personId,d.position,req.user.id,digest(token)]);res.status(201).json({...rows[0],token});});
router.post('/member-invitations/accept',async(req,res)=>{const d=validate(z.object({token:z.string().min(20)}),req.body);const out=await tx(async c=>{const i=(await c.query(`SELECT i.*,u.person_id account_person_id FROM school_member_invitations i JOIN users u ON u.id=$2 WHERE i.token_hash=$1 AND i.status='PENDING' AND i.expires_at>now() FOR UPDATE OF i`,[digest(d.token),req.user.id])).rows[0];if(!i||i.person_id!==i.account_person_id)throw notFound('INVITATION_NOT_FOUND');await c.query(`UPDATE school_member_invitations SET status='ACCEPTED',row_version=row_version+1 WHERE id=$1`,[i.id]);return(await c.query(`INSERT INTO school_staff_memberships(school_id,person_id,position,status,started_at,granted_by) VALUES($1,$2,$3,'ACTIVE',now(),$4) RETURNING *`,[i.school_id,i.person_id,i.position,i.invited_by])).rows[0];});res.json(out);});
router.post('/:id/class-link-requests',async(req,res)=>{const d=validate(z.object({classId:z.string().uuid()}),req.body);const own=(await query(`SELECT 1 FROM classes c WHERE c.id=$1 AND (EXISTS(SELECT 1 FROM class_teachers ct WHERE ct.class_id=c.id AND ct.user_id=$2) OR $3::boolean)`,[d.classId,req.user.id,req.user.isSystemAdmin])).rows[0];if(!own)throw forbidden('CLASS_SCOPE_DENIED');const{rows}=await query(`INSERT INTO class_school_link_requests(class_id,school_id,requested_by) VALUES($1,$2,$3) RETURNING *`,[d.classId,req.params.id,req.user.id]);res.status(201).json(rows[0]);});

const admin = Router(); admin.use(requireSystemAdmin);
admin.get('/verifications', async (req,res) => {
  const status=String(req.query.status||'SUBMITTED');
  const {rows}=await query(`SELECT vr.*,s.name AS school_name,s.address,u.full_name AS requester_name
    FROM school_verification_requests vr JOIN schools s ON s.id=vr.school_id JOIN users u ON u.id=vr.requester_id
    WHERE ($1='' OR vr.status=$1) ORDER BY vr.created_at`,[status]); res.json(rows);
});
admin.post('/verifications/:id/decision', async (req,res) => {
  const d=validate(z.object({action:z.enum(['approve','reject','request_info']),reason:z.string().trim().max(2000).default(''),version:z.number().int().positive()}),req.body);
  if (d.action!=='approve' && !d.reason) throw conflict('REASON_REQUIRED');
  const result=await tx(async(c)=>{
    const locked=await c.query('SELECT * FROM school_verification_requests WHERE id=$1 FOR UPDATE',[req.params.id]); const vr=locked.rows[0];
    if(!vr) throw notFound('VERIFICATION_NOT_FOUND'); if(vr.row_version!==d.version) throw conflict('STALE_VERSION');
    if(!['SUBMITTED','IN_REVIEW'].includes(vr.status)) throw conflict('VERIFICATION_STATE_INVALID');
    const next={approve:'APPROVED',reject:'REJECTED',request_info:'NEEDS_INFO'}[d.action];
    const updated=await c.query(`UPDATE school_verification_requests SET status=$2,reviewer_id=$3,decided_at=CASE WHEN $2 IN ('APPROVED','REJECTED') THEN now() ELSE NULL END,reason=$4,row_version=row_version+1,updated_at=now() WHERE id=$1 RETURNING *`,[vr.id,next,req.user.id,d.reason||null]);
    if(d.action==='approve'){
      await c.query(`UPDATE schools SET status='VERIFIED',verified_at=now(),row_version=row_version+1,updated_at=now() WHERE id=$1`,[vr.school_id]);
      const person=(await c.query('SELECT person_id FROM users WHERE id=$1',[vr.requester_id])).rows[0];
      await c.query(`INSERT INTO school_staff_memberships(school_id,person_id,position,status,started_at,granted_by) VALUES($1,$2,$3,'ACTIVE',now(),$4) ON CONFLICT DO NOTHING`,[vr.school_id,person.person_id,vr.claimed_position,req.user.id]);
      await c.query(`INSERT INTO user_role_assignments(user_id,role_code,scope_type,scope_id,granted_by) VALUES($1,'school_admin','school',$2,$3) ON CONFLICT DO NOTHING`,[vr.requester_id,vr.school_id,req.user.id]);
    } else if(d.action==='reject') await c.query(`UPDATE schools SET status='REJECTED',row_version=row_version+1,updated_at=now() WHERE id=$1`,[vr.school_id]);
    await audit(c,{userId:req.user.id,action:`school.verification.${d.action}`,entity:'school_verification',entityId:vr.id,data:{reason:d.reason}}); return updated.rows[0];
  }); res.json(result);
});
admin.get('/profile-change-requests',async(req,res)=>{const status=String(req.query.status||'PENDING');const{rows}=await query(`SELECT r.*,s.name school_name,u.full_name requester_name FROM school_profile_change_requests r JOIN schools s ON s.id=r.school_id JOIN users u ON u.id=r.requested_by WHERE ($1='' OR r.status=$1) ORDER BY r.created_at`,[status]);res.json(rows);});
admin.post('/profile-change-requests/:id/decision',async(req,res)=>{const d=validate(z.object({decision:z.enum(['APPROVE','REJECT']),reason:z.string().trim().max(2000).default(''),version:z.number().int().positive()}),req.body);const out=await tx(async c=>{const r=(await c.query(`SELECT * FROM school_profile_change_requests WHERE id=$1 FOR UPDATE`,[req.params.id])).rows[0];if(!r||r.status!=='PENDING'||Number(r.row_version)!==d.version)throw conflict('CHANGE_REQUEST_STATE_INVALID');if(d.decision==='APPROVE'){const x=r.changes;const name=x.name||null,phone=x.phone||null;await c.query(`UPDATE schools SET name=COALESCE($2,name),name_norm=COALESCE($3,name_norm),phone=COALESCE($4,phone),phone_norm=COALESCE($5,phone_norm),address=COALESCE($6,address),website=COALESCE($7,website),official_code=COALESCE($8,official_code),row_version=row_version+1,updated_at=now() WHERE id=$1`,[r.school_id,name,name?normalizeSchoolName(name):null,phone,phone?normalizeSchoolPhone(phone):null,x.address||null,x.website||null,x.officialCode||null]);if(x.levels){await c.query(`DELETE FROM school_education_levels WHERE school_id=$1`,[r.school_id]);for(const level of x.levels)await c.query(`INSERT INTO school_education_levels(school_id,level_code) VALUES($1,$2)`,[r.school_id,level]);}}return(await c.query(`UPDATE school_profile_change_requests SET status=$2,reason=$3,decided_by=$4,decided_at=now(),row_version=row_version+1 WHERE id=$1 RETURNING *`,[r.id,d.decision==='APPROVE'?'APPROVED':'REJECTED',d.reason||null,req.user.id])).rows[0];});await audit(null,{userId:req.user.id,action:'school.profile_change.decision',entity:'school_profile_change_request',entityId:out.id,data:{decision:d.decision}});res.json(out);});
admin.get('/class-link-requests',async(req,res)=>{const status=String(req.query.status||'PENDING');const{rows}=await query(`SELECT r.*,c.name class_name,s.name school_name,u.full_name requester_name FROM class_school_link_requests r JOIN classes c ON c.id=r.class_id JOIN schools s ON s.id=r.school_id JOIN users u ON u.id=r.requested_by WHERE ($1='' OR r.status=$1) ORDER BY r.created_at`,[status]);res.json(rows);});
admin.post('/class-link-requests/:id/decision',async(req,res)=>{const d=validate(z.object({decision:z.enum(['APPROVE','REJECT']),reason:z.string().trim().max(2000).default(''),version:z.number().int().positive()}),req.body);const out=await tx(async c=>{const r=(await c.query(`SELECT * FROM class_school_link_requests WHERE id=$1 FOR UPDATE`,[req.params.id])).rows[0];if(!r||r.status!=='PENDING'||Number(r.row_version)!==d.version)throw conflict('CLASS_LINK_STATE_INVALID');if(d.decision==='APPROVE')await c.query(`UPDATE classes SET school_id=$2,school_link_status='LINKED',row_version=row_version+1,updated_at=now() WHERE id=$1`,[r.class_id,r.school_id]);return(await c.query(`UPDATE class_school_link_requests SET status=$2,reason=$3,decided_by=$4,decided_at=now(),row_version=row_version+1 WHERE id=$1 RETURNING *`,[r.id,d.decision==='APPROVE'?'APPROVED':'REJECTED',d.reason||null,req.user.id])).rows[0];});res.json(out);});
admin.post('/merge-requests',async(req,res)=>{const d=validate(z.object({sourceSchoolId:z.string().uuid(),targetSchoolId:z.string().uuid()}),req.body);if(d.sourceSchoolId===d.targetSchoolId)throw conflict('SAME_SCHOOL');const counts=await Promise.all([query(`SELECT count(*)::int n FROM classes WHERE school_id=$1`,[d.sourceSchoolId]),query(`SELECT count(*)::int n FROM school_staff_memberships WHERE school_id=$1 AND status='ACTIVE'`,[d.sourceSchoolId]),query(`SELECT count(*)::int n FROM academic_years WHERE school_id=$1`,[d.sourceSchoolId])]);const preview={classes:counts[0].rows[0].n,members:counts[1].rows[0].n,academicYears:counts[2].rows[0].n};const previewHash=digest(JSON.stringify(preview));const{rows}=await query(`INSERT INTO school_merge_requests(source_school_id,target_school_id,preview,preview_hash,requested_by) VALUES($1,$2,$3,$4,$5) RETURNING *`,[d.sourceSchoolId,d.targetSchoolId,JSON.stringify(preview),previewHash,req.user.id]);res.status(201).json(rows[0]);});
admin.get('/merge-requests',async(_req,res)=>{const{rows}=await query(`SELECT r.*,s.name source_name,t.name target_name FROM school_merge_requests r JOIN schools s ON s.id=r.source_school_id JOIN schools t ON t.id=r.target_school_id ORDER BY r.created_at DESC`);res.json(rows);});
admin.post('/merge-requests/:id/decision',async(req,res)=>{const d=validate(z.object({decision:z.enum(['EXECUTE','REJECT']),previewHash:z.string().length(64),reason:z.string().trim().max(2000).default(''),version:z.number().int().positive()}),req.body);const out=await tx(async c=>{const r=(await c.query(`SELECT * FROM school_merge_requests WHERE id=$1 FOR UPDATE`,[req.params.id])).rows[0];if(!r||r.status!=='PENDING'||Number(r.row_version)!==d.version||r.preview_hash!==d.previewHash)throw conflict('SCHOOL_MERGE_STATE_INVALID');if(d.decision==='REJECT')return(await c.query(`UPDATE school_merge_requests SET status='REJECTED',reason=$2,decided_by=$3,decided_at=now(),row_version=row_version+1 WHERE id=$1 RETURNING *`,[r.id,d.reason||null,req.user.id])).rows[0];const affected={};affected.classes=(await c.query(`UPDATE classes SET school_id=$2,school_link_status='LINKED',row_version=row_version+1,updated_at=now() WHERE school_id=$1`,[r.source_school_id,r.target_school_id])).rowCount;await c.query(`UPDATE school_staff_memberships s SET status='REVOKED',ended_at=now() WHERE school_id=$1 AND status IN('INVITED','ACTIVE') AND EXISTS(SELECT 1 FROM school_staff_memberships t WHERE t.school_id=$2 AND t.person_id=s.person_id AND t.status IN('INVITED','ACTIVE'))`,[r.source_school_id,r.target_school_id]);affected.members=(await c.query(`UPDATE school_staff_memberships SET school_id=$2,updated_at=now() WHERE school_id=$1 AND status<>'REVOKED'`,[r.source_school_id,r.target_school_id])).rowCount;affected.years=(await c.query(`UPDATE academic_years SET school_id=$2,updated_at=now() WHERE school_id=$1`,[r.source_school_id,r.target_school_id])).rowCount;await c.query(`UPDATE schools SET status='MERGED',merged_into_id=$2,row_version=row_version+1,updated_at=now() WHERE id=$1`,[r.source_school_id,r.target_school_id]);await c.query(`INSERT INTO school_merge_history(request_id,source_school_id,target_school_id,affected_refs) VALUES($1,$2,$3,$4)`,[r.id,r.source_school_id,r.target_school_id,JSON.stringify(affected)]);return(await c.query(`UPDATE school_merge_requests SET status='EXECUTED',reason=$2,decided_by=$3,decided_at=now(),row_version=row_version+1 WHERE id=$1 RETURNING *`,[r.id,d.reason||null,req.user.id])).rows[0];});res.json(out);});
router.use('/admin',admin);

export default router;
