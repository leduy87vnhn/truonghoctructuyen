import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, notFound, validate } from '../lib/http.js';
import { normalizeEmail, normalizeName, normalizePhone } from '../lib/identity.js';
import { linkGuardianToStudent, linkUserToPerson } from '../lib/guardians.js';
import { registerStudentName, findStudentByNameInClass } from '../lib/studentNames.js';
import { syncClassChat } from '../lib/learning.js';
import { createNotification } from '../lib/notifyChannels.js';

const router = Router();
const hits = new Map();
function rateLimit(req) {
  const key=req.ip||'unknown',now=Date.now(); const x=hits.get(key)||{start:now,count:0};
  if(now-x.start>60000){x.start=now;x.count=0;} x.count+=1;hits.set(key,x);
  if(x.count>20){const e=new Error('RATE_LIMITED');e.status=429;e.code='RATE_LIMITED';throw e;}
}
const baseSchema=z.object({code:z.string().trim().min(4).max(20),guardianName:z.string().trim().min(1).max(120),studentName:z.string().trim().min(1).max(120),email:z.string().trim().email().max(200),phone:z.string().trim().max(30).optional().default('')});
async function classByCode(db,code,lock=false){const{rows}=await db.query(`SELECT id,workspace_id,name,subject,grade_level,join_code,created_by FROM classes WHERE upper(join_code)=upper($1) AND archived=false ${lock?'FOR UPDATE':''}`,[code]);if(!rows[0])throw notFound('CLASS_CODE_INVALID','Mã tham gia lớp không hợp lệ');return rows[0];}

router.get('/:code',async(req,res)=>{rateLimit(req);const c=await classByCode({query},req.params.code);res.json({name:c.name,subject:c.subject,grade_level:c.grade_level,code:c.join_code});});
// Gợi ý học sinh theo tên (search-like, không phân biệt hoa thường/dấu) — hạn chế gõ trùng tên.
router.post('/suggest',async(req,res)=>{rateLimit(req);const d=z.object({code:z.string().trim().min(4).max(20),name:z.string().trim().min(1).max(120)}).safeParse(req.body);if(!d.success)return res.json({students:[]});const cls=await classByCode({query},d.data.code).catch(()=>null);if(!cls)return res.json({students:[]});const q=d.data.name.trim();const{rows}=await query(`SELECT s.id,s.full_name,s.student_code FROM class_enrollments e JOIN students s ON s.id=e.student_id WHERE e.class_id=$1 AND e.status='active' AND (s.full_name ILIKE '%'||$2||'%' OR translate(lower(s.full_name),'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ','aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd') LIKE '%'||translate(lower($2),'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ','aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')||'%') ORDER BY s.full_name LIMIT 12`,[cls.id,q]);res.json({students:rows});});
router.post('/preview',async(req,res)=>{rateLimit(req);const d=validate(baseSchema,req.body),cls=await classByCode({query},d.code);const[students,guardians]=await Promise.all([
  query(`SELECT s.id,s.full_name,s.student_code FROM class_enrollments e JOIN students s ON s.id=e.student_id WHERE e.class_id=$1 AND e.status='active' AND (lower(trim(s.full_name))=lower(trim($2)) OR translate(lower(s.full_name),'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ','aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd') LIKE '%'||translate(lower($2),'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ','aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')||'%') ORDER BY (lower(trim(s.full_name))=lower(trim($2))) DESC,s.student_code,s.created_at LIMIT 12`,[cls.id,d.studentName]),
  query(`SELECT DISTINCT p.id,p.full_name FROM class_enrollments e JOIN student_guardians sg ON sg.student_id=e.student_id AND sg.status IN ('PENDING','ACTIVE') JOIN persons p ON p.id=sg.guardian_id WHERE e.class_id=$1 AND e.status='active' AND lower(trim(p.full_name))=lower(trim($2)) ORDER BY p.full_name,p.id`,[cls.id,d.guardianName])]);
  res.json({class:{name:cls.name},students:students.rows,guardians:guardians.rows});
});
const submitSchema=baseSchema.extend({studentChoice:z.union([z.literal('new'),z.string().uuid()]).default('new'),guardianChoice:z.union([z.literal('new'),z.string().uuid()]).default('new'),relationship:z.string().trim().min(1).max(30).default('Phụ huynh')});
async function nextStudentCode(db,ws){const{rows}=await db.query(`SELECT COALESCE(max(substring(student_code from '^HS(\\d+)$')::int),0)+1 AS n FROM students WHERE workspace_id=$1`,[ws]);return`HS${String(rows[0].n).padStart(3,'0')}`;}

router.post('/submit',async(req,res)=>{rateLimit(req);const d=validate(submitSchema,req.body),email=normalizeEmail(d.email),phone=d.phone?normalizePhone(d.phone):null;if(d.phone&&!phone)throw badRequest('PHONE_INVALID','Số điện thoại không hợp lệ');
 const result=await tx(async c=>{const cls=await classByCode(c,d.code,true);await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,[`class-join:${cls.id}`]);let student;
  if(d.studentChoice!=='new'){student=(await c.query(`SELECT s.* FROM students s JOIN class_enrollments e ON e.student_id=s.id WHERE s.id=$1 AND e.class_id=$2 AND e.status='active' AND lower(trim(s.full_name))=lower(trim($3)) FOR UPDATE OF s`,[d.studentChoice,cls.id,d.studentName])).rows[0];if(!student)throw conflict('STUDENT_CHOICE_INVALID','Hồ sơ học sinh đã thay đổi, vui lòng chọn lại');}
  else{
   // Tên nhập vào trùng (đã chuẩn hóa: bỏ dấu/gộp khoảng trắng/viết thường) với học sinh đang active trong lớp
   // -> tự động tính vào hồ sơ đó (ưu tiên hồ sơ có email đã xác thực), không tạo hồ sơ mới.
   student=await findStudentByNameInClass(c,{classId:cls.id,fullName:d.studentName});
   if(!student){const p=(await c.query(`INSERT INTO persons(full_name,origin_workspace_id) VALUES($1,$2) RETURNING id`,[d.studentName,cls.workspace_id])).rows[0];student=(await c.query(`INSERT INTO students(workspace_id,person_id,student_code,full_name) VALUES($1,$2,$3,$4) RETURNING *`,[cls.workspace_id,p.id,await nextStudentCode(c,cls.workspace_id),d.studentName])).rows[0];await c.query(`INSERT INTO class_enrollments(class_id,student_id) VALUES($1,$2)`,[cls.id,student.id]);}
   await registerStudentName(c,{workspaceId:cls.workspace_id,classId:cls.id,studentId:student.id,fullName:d.studentName});}
  const account=(await c.query(`SELECT * FROM users WHERE lower(email)=$1 FOR UPDATE`,[email])).rows[0]||null;let guardianId;
  if(account){guardianId=account.person_id;if(d.guardianChoice!=='new'&&d.guardianChoice!==account.person_id&&account.account_type==='parent'){const selected=(await c.query(`SELECT p.id FROM persons p WHERE p.id=$1 AND lower(trim(p.full_name))=lower(trim($2)) AND EXISTS(SELECT 1 FROM student_guardians sg JOIN class_enrollments e ON e.student_id=sg.student_id WHERE sg.guardian_id=p.id AND e.class_id=$3 AND sg.status IN ('PENDING','ACTIVE')) FOR UPDATE`,[d.guardianChoice,d.guardianName,cls.id])).rows[0];if(!selected)throw conflict('GUARDIAN_CHOICE_INVALID','Hồ sơ phụ huynh đã thay đổi');const occupied=(await c.query(`SELECT 1 FROM users WHERE person_id=$1`,[selected.id])).rows[0];if(!occupied){await linkUserToPerson(c,{userId:account.id,targetPersonId:selected.id});guardianId=selected.id;}}await c.query(`INSERT INTO guardian_profiles(person_id) VALUES($1) ON CONFLICT DO NOTHING`,[guardianId]);}
  else if(d.guardianChoice!=='new'){const selected=(await c.query(`SELECT p.id FROM persons p WHERE p.id=$1 AND lower(trim(p.full_name))=lower(trim($2)) AND EXISTS(SELECT 1 FROM student_guardians sg JOIN class_enrollments e ON e.student_id=sg.student_id WHERE sg.guardian_id=p.id AND e.class_id=$3 AND sg.status IN ('PENDING','ACTIVE')) FOR UPDATE`,[d.guardianChoice,d.guardianName,cls.id])).rows[0];if(!selected)throw conflict('GUARDIAN_CHOICE_INVALID','Hồ sơ phụ huynh đã thay đổi');guardianId=selected.id;}
  else{guardianId=(await c.query(`INSERT INTO persons(full_name,origin_workspace_id) VALUES($1,$2) RETURNING id`,[d.guardianName,cls.workspace_id])).rows[0].id;await c.query(`INSERT INTO guardian_profiles(person_id) VALUES($1)`,[guardianId]);}
  if(!account){await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) SELECT $1,'email',$2,$2,'invitation' WHERE NOT EXISTS(SELECT 1 FROM person_contacts WHERE person_id=$1 AND kind='email' AND normalized_value=$2 AND revoked_at IS NULL)`,[guardianId,email]);if(phone)await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) SELECT $1,'phone',$2,$3,'invitation' WHERE NOT EXISTS(SELECT 1 FROM person_contacts WHERE person_id=$1 AND kind='phone' AND normalized_value=$2 AND revoked_at IS NULL)`,[guardianId,phone,d.phone]);}
  const rel=await linkGuardianToStudent(c,{workspaceId:cls.workspace_id,studentId:student.id,guardianPersonId:guardianId,relationship:d.relationship,status:'ACTIVE',source:'JOIN_CODE',requestedBy:account?.id||null,approvedBy:cls.created_by});await syncClassChat(c,cls.id);await c.query(`UPDATE classes SET row_version=row_version+1,updated_at=now() WHERE id=$1`,[cls.id]);await createNotification(c,{userId:cls.created_by,workspaceId:cls.workspace_id,type:'guardian_request',link:`/classes/${cls.id}/guardians`,category:'LEARNING',title:`${d.guardianName} đã tham gia lớp ${cls.name}`,body:`Học sinh: ${student.full_name} · ${account?'đã liên kết tài khoản':'chưa có tài khoản'}`});return{className:cls.name,studentName:student.full_name,guardianName:d.guardianName,linkedAccount:!!account,relationId:rel.id};});res.status(201).json(result);
});
export default router;
