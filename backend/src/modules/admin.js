// Quản trị hệ thống: chỉ dành cho tài khoản is_system_admin.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { config } from '../config.js';
import { badRequest, conflict, notFound, validate } from '../lib/http.js';
import { audit } from '../lib/util.js';
import { issueEmailToken } from '../lib/emailTokens.js';
import { mailConfigured, mailProviderLabel, sendMail } from '../lib/mailer.js';
import { ensurePersonalWorkspace, passwordSchema } from './auth.js';
import { AUTH_POLICY_MODES, normalizePhone } from '../lib/identity.js';
import { effectiveLimit, listDailyLimits, normalizeCategory } from '../lib/dailyLimits.js';
import { sendSms, smsRuntimeState } from '../lib/sms.js';

const router = Router();

router.get('/stats', async (_req, res) => {
  const { rows } = await query(
    `SELECT (SELECT count(*) FROM users) AS users,
            (SELECT count(*) FROM users WHERE account_type = 'teacher') AS teachers,
            (SELECT count(*) FROM users WHERE account_type = 'student') AS students,
            (SELECT count(*) FROM users WHERE status = 'pending') AS pending,
            (SELECT count(*) FROM users WHERE status = 'disabled') AS disabled,
            (SELECT count(*) FROM workspaces WHERE type = 'organization') AS organizations,
            (SELECT count(*) FROM email_logs WHERE status = 'failed' AND created_at > now() - interval '7 days') AS mail_failed_7d`,
  );
  res.json({
    ...rows[0],
    mail: { configured: mailConfigured(), provider: config.mail.provider, host: mailProviderLabel(), from: config.mail.from },
    require_email_verification: config.requireEmailVerification,
  });
});

// ================= Người dùng =================

router.get('/users', async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    where.push(`(u.email ILIKE $${params.length} OR u.full_name ILIKE $${params.length})`);
  }
  if (req.query.type) {
    params.push(req.query.type);
    where.push(`u.account_type = $${params.length}`);
  }
  if (req.query.status) {
    params.push(req.query.status);
    where.push(`u.status = $${params.length}`);
  }
  if (req.query.admin === '1') where.push('u.is_system_admin');
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const { rows } = await query(
    `SELECT u.id, u.email, u.full_name, u.account_type, u.status, u.is_system_admin, u.email_verified_at, u.must_change_password,
            u.last_login_at, u.created_at, u.phone, u.locale,
            (SELECT json_agg(json_build_object('name', w.name, 'role', r.name) ORDER BY w.name)
               FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id JOIN roles r ON r.id = m.role_id
              WHERE m.user_id = u.id AND m.status = 'active' AND w.type = 'organization') AS organizations,
            count(*) OVER () AS total
       FROM users u
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  res.json({ items: rows.map(({ total, ...r }) => r), total: rows[0]?.total || 0 });
});

const createUserSchema = z.object({
  email: z.string().email().max(200),
  phone: z.string().trim().min(9).max(20),
  fullName: z.string().trim().min(1).max(120),
  accountType: z.enum(['teacher', 'student', 'parent']).default('teacher'),
  isSystemAdmin: z.boolean().default(false),
  locale: z.enum(['vi', 'en']).default('vi'),
  // 'email': gửi email mời đặt mật khẩu; 'password': admin đặt mật khẩu tạm
  mode: z.enum(['email', 'password']).default('email'),
  password: passwordSchema.optional(),
  mustChangePassword: z.boolean().default(true),
  organizationId: z.string().uuid().nullish(),
  organizationRole: z.enum(['org_admin', 'academic_manager', 'teacher', 'assistant']).nullish(),
});

router.post('/users', async (req, res) => {
  const d = validate(createUserSchema, req.body);
  if (d.mode === 'password' && !d.password) throw badRequest('PASSWORD_REQUIRED');
  const email = d.email.toLowerCase();
  const phone = normalizePhone(d.phone);
  if (!phone) throw badRequest('PHONE_INVALID');
  const exists = await query('SELECT 1 FROM users WHERE email = $1 OR phone = $2', [email, phone]);
  if (exists.rows[0]) throw conflict('EMAIL_TAKEN');
  // Chế độ email: mật khẩu ngẫu nhiên không ai biết, người dùng tự đặt qua link
  const hash = await bcrypt.hash(d.mode === 'password' ? d.password : crypto.randomBytes(24).toString('hex'), 10);

  const user = await tx(async (c) => {
    const person = await c.query(`INSERT INTO persons(full_name) VALUES ($1) RETURNING id`, [d.fullName]);
    const { rows } = await c.query(
      `INSERT INTO users(person_id,email,phone,password_hash,full_name,account_type,locale,status,is_system_admin,email_verified_at,must_change_password,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [
        person.rows[0].id, email, phone, hash, d.fullName, d.accountType, d.locale,
        d.mode === 'password' ? 'active' : 'pending',
        d.isSystemAdmin,
        d.mode === 'password' ? new Date() : null,
        d.mode === 'password' ? d.mustChangePassword : false,
        req.user.id,
      ],
    );
    await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,verified_at,source) VALUES ($1,'email',$2,$2,$3,'account'),($1,'phone',$4,$4,NULL,'account')`, [person.rows[0].id, email, d.mode === 'password' ? new Date() : null, phone]);
    const u = rows[0];
    if (u.is_system_admin) await c.query(`INSERT INTO user_role_assignments(user_id,role_code,scope_type,granted_by) VALUES ($1,'system_admin','system',$2) ON CONFLICT DO NOTHING`, [u.id, req.user.id]);
    await ensurePersonalWorkspace(c, u);
    if (d.organizationId && d.organizationRole) {
      const ws = await c.query(`SELECT id FROM workspaces WHERE id = $1 AND type = 'organization'`, [d.organizationId]);
      if (!ws.rows[0]) throw notFound('WORKSPACE_NOT_FOUND');
      await c.query(
        `INSERT INTO workspace_members(workspace_id, user_id, role_id, status, joined_at, invited_by)
         VALUES ($1,$2,(SELECT id FROM roles WHERE key = $3 AND workspace_id IS NULL),'active',now(),$4)`,
        [d.organizationId, u.id, d.organizationRole, req.user.id],
      );
    }
    await audit(c, { userId: req.user.id, action: 'admin.user_create', entity: 'user', entityId: u.id, data: { mode: d.mode } });
    return u;
  });
  let mailSent = null;
  if (d.mode === 'email') mailSent = await issueEmailToken(user, 'set_password');
  res.status(201).json({ id: user.id, mail_sent: mailSent });
});

async function getUser(id) {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('USER_NOT_FOUND');
  return rows[0];
}

const updateUserSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  email: z.string().email().max(200).optional(),
  accountType: z.enum(['teacher', 'student', 'parent']).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  isSystemAdmin: z.boolean().optional(),
  phone: z.string().trim().max(30).nullish(),
});

router.patch('/users/:id', async (req, res) => {
  const u = await getUser(req.params.id);
  const d = validate(updateUserSchema, req.body);
  const self = u.id === req.user.id;
  if (self && (d.status === 'disabled' || d.isSystemAdmin === false)) throw badRequest('CANNOT_CHANGE_SELF');
  if (d.isSystemAdmin === false && u.is_system_admin) {
    const n = await query(`SELECT count(*) AS n FROM users WHERE is_system_admin AND status = 'active'`);
    if (n.rows[0].n <= 1) throw badRequest('LAST_ADMIN');
  }
  const email = d.email?.toLowerCase();
  if (email && email !== u.email) {
    const ex = await query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (ex.rows[0]) throw conflict('EMAIL_TAKEN');
  }
  const updated = await tx(async (c) => {
    const phone = d.phone === undefined || d.phone === null || d.phone === '' ? d.phone : normalizePhone(d.phone);
    if (d.phone && !phone) throw badRequest('PHONE_INVALID');
    const { rows } = await c.query(
      `UPDATE users SET full_name = COALESCE($2, full_name), email = COALESCE($3, email), account_type = COALESCE($4, account_type),
              status = CASE WHEN $5::text IS NULL THEN status WHEN status = 'pending' AND $5 = 'active' THEN 'active' ELSE $5 END,
              email_verified_at = CASE WHEN $5 = 'active' THEN COALESCE(email_verified_at, now()) ELSE email_verified_at END,
              is_system_admin = COALESCE($6, is_system_admin),
              phone = CASE WHEN $7::boolean THEN $8 ELSE phone END,
              -- Khóa tài khoản => vô hiệu mọi phiên đăng nhập
              password_changed_at = CASE WHEN $5 = 'disabled' THEN now() ELSE password_changed_at END,
              auth_version = CASE WHEN $5 IN ('disabled','active') OR $6 IS NOT NULL THEN auth_version + 1 ELSE auth_version END,
              row_version = row_version + 1
        WHERE id = $1 RETURNING *`,
      [u.id, d.fullName ?? null, email ?? null, d.accountType ?? null, d.status ?? null, d.isSystemAdmin ?? null, d.phone !== undefined, phone ?? null],
    );
    if (email && email !== u.email) {
      await c.query(`UPDATE users SET email_verified_at=NULL WHERE id=$1`, [u.id]);
      await c.query(`UPDATE person_contacts SET revoked_at=now() WHERE person_id=$1 AND kind='email' AND revoked_at IS NULL`, [u.person_id]);
      await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) VALUES ($1,'email',$2,$2,'manual')`, [u.person_id, email]);
    }
    if (d.phone !== undefined && phone !== u.phone) {
      await c.query(`UPDATE users SET phone_verified_at=NULL WHERE id=$1`, [u.id]);
      await c.query(`UPDATE person_contacts SET revoked_at=now() WHERE person_id=$1 AND kind='phone' AND revoked_at IS NULL`, [u.person_id]);
      if (phone) await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) VALUES ($1,'phone',$2,$2,'manual')`, [u.person_id, phone]);
    }
    if (d.isSystemAdmin === true) await c.query(`INSERT INTO user_role_assignments(user_id,role_code,scope_type,granted_by) VALUES ($1,'system_admin','system',$2) ON CONFLICT DO NOTHING`, [u.id, req.user.id]);
    if (d.isSystemAdmin === false) await c.query(`UPDATE user_role_assignments SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND role_code='system_admin' AND scope_type='system' AND revoked_at IS NULL`, [u.id]);
    await c.query(
      `UPDATE persons SET full_name=$2,row_version=row_version+1,updated_at=now(),
              status=CASE WHEN $3='disabled' THEN 'archived' WHEN $3='active' THEN 'active' ELSE status END
        WHERE id=$1`,
      [rows[0].person_id, rows[0].full_name, d.status ?? null],
    );
    await ensurePersonalWorkspace(c, rows[0]);
    await audit(c, { userId: req.user.id, action: 'admin.user_update', entity: 'user', entityId: u.id, data: d });
    return rows[0];
  });
  res.json({ id: updated.id, status: updated.status });
});

// Gửi email đặt lại mật khẩu cho người dùng
router.post('/users/:id/send-reset', async (req, res) => {
  const u = await getUser(req.params.id);
  if (u.status === 'disabled') throw badRequest('ACCOUNT_DISABLED');
  const purpose = u.status === 'pending' && !u.email_verified_at ? 'set_password' : 'reset_password';
  const sent = await issueEmailToken(u, purpose);
  await audit(null, { userId: req.user.id, action: 'admin.user_send_reset', entity: 'user', entityId: u.id });
  res.json({ mail_sent: sent });
});

// Admin đặt mật khẩu trực tiếp (vd: người dùng không nhận được email)
router.post('/users/:id/reset-default-password', async (req, res) => {
  const u = await getUser(req.params.id);
  if (u.status === 'disabled') throw badRequest('ACCOUNT_DISABLED');
  const temporaryPassword = '123456789abc';
  await tx(async (c) => {
    await c.query(
      `UPDATE users SET password_hash=$2, must_change_password=true, password_changed_at=now(),
              auth_version=auth_version+1,
              status=CASE WHEN status='pending' THEN 'active' ELSE status END,
              email_verified_at=COALESCE(email_verified_at,now()), row_version=row_version+1
        WHERE id=$1`,
      [u.id, await bcrypt.hash(temporaryPassword, 10)],
    );
    await c.query(
      `UPDATE email_tokens SET used_at=COALESCE(used_at,now())
        WHERE user_id=$1 AND purpose IN ('reset_password','set_password','change_password') AND used_at IS NULL`,
      [u.id],
    );
    await audit(c, { userId: req.user.id, action: 'admin.user_reset_default_password', entity: 'user', entityId: u.id });
  });
  res.json({ ok: true, must_change_password: true });
});

router.post('/users/:id/set-password', async (req, res) => {
  const u = await getUser(req.params.id);
  const d = validate(z.object({ password: passwordSchema, mustChangePassword: z.boolean().default(true) }), req.body);
  await query(
    `UPDATE users SET password_hash = $2, must_change_password = $3, password_changed_at = now(), auth_version=auth_version+1,
            status = CASE WHEN status = 'pending' THEN 'active' ELSE status END,
            email_verified_at = COALESCE(email_verified_at, now()), row_version=row_version+1
      WHERE id = $1`,
    [u.id, await bcrypt.hash(d.password, 10), d.mustChangePassword],
  );
  await audit(null, { userId: req.user.id, action: 'admin.user_set_password', entity: 'user', entityId: u.id });
  res.json({ ok: true });
});

router.delete('/users/:id', async (req, res) => {
  const u = await getUser(req.params.id);
  if (u.id === req.user.id) throw badRequest('CANNOT_CHANGE_SELF');
  // Chỉ xóa được tài khoản chưa có dữ liệu; còn lại nên khóa
  const owns = await query(`SELECT 1 FROM workspaces WHERE owner_user_id = $1 AND type = 'organization' LIMIT 1`, [u.id]);
  if (owns.rows[0]) throw conflict('USER_OWNS_ORGANIZATION');
  try {
    await tx(async (c) => {
      await c.query(`DELETE FROM workspaces WHERE owner_user_id = $1 AND type = 'personal'`, [u.id]);
      await c.query('DELETE FROM users WHERE id = $1', [u.id]);
    });
  } catch (err) {
    if (err.code === '23503') throw conflict('USER_HAS_DATA', 'User has data; disable the account instead');
    throw err;
  }
  await audit(null, { userId: req.user.id, action: 'admin.user_delete', entity: 'user', entityId: u.id, data: { email: u.email } });
  res.json({ ok: true });
});

// ================= Tổ chức =================

router.get('/workspaces', async (_req, res) => {
  const { rows } = await query(
    `SELECT w.id, w.name, w.org_kind, w.created_at, u.full_name AS owner_name, u.email AS owner_email,
            (SELECT count(*) FROM workspace_members m JOIN roles r ON r.id = m.role_id
              WHERE m.workspace_id = w.id AND m.status = 'active' AND r.key NOT IN ('student','parent')) AS staff_count,
            (SELECT count(*) FROM students s WHERE s.workspace_id = w.id) AS student_count,
            (SELECT count(*) FROM classes c WHERE c.workspace_id = w.id AND NOT c.archived) AS class_count
       FROM workspaces w JOIN users u ON u.id = w.owner_user_id
      WHERE w.type = 'organization' ORDER BY w.created_at DESC`,
  );
  res.json(rows);
});

// Tạo tổ chức và chỉ định người quản trị
router.post('/workspaces', async (req, res) => {
  const d = validate(
    z.object({ name: z.string().trim().min(2).max(150), orgKind: z.enum(['school', 'center']), adminUserId: z.string().uuid() }),
    req.body,
  );
  const admin = await getUser(d.adminUserId);
  if (admin.account_type !== 'teacher') throw badRequest('TEACHER_ONLY');
  const ws = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO workspaces(type, name, org_kind, owner_user_id) VALUES ('organization',$1,$2,$3) RETURNING *`,
      [d.name, d.orgKind, admin.id],
    );
    await c.query(
      `INSERT INTO workspace_members(workspace_id, user_id, role_id, status, joined_at, invited_by)
       VALUES ($1,$2,(SELECT id FROM roles WHERE key = 'org_admin' AND workspace_id IS NULL),'active',now(),$3)`,
      [rows[0].id, admin.id, req.user.id],
    );
    await audit(c, { workspaceId: rows[0].id, userId: req.user.id, action: 'admin.workspace_create', entity: 'workspace', entityId: rows[0].id });
    return rows[0];
  });
  res.status(201).json(ws);
});

// ================= Email =================

router.get('/email-logs', async (_req, res) => {
  const { rows } = await query('SELECT * FROM email_logs ORDER BY created_at DESC LIMIT 100');
  res.json(rows);
});

router.post('/test-email', async (req, res) => {
  const { to } = validate(z.object({ to: z.string().email() }), req.body);
  try {
    await sendMail({ to, template: 'test', throwOnError: true });
  } catch (err) {
    throw badRequest('MAIL_FAILED', err.message);
  }
  res.json({ ok: true, configured: mailConfigured() });
});

const environmentMaximums = () => ({ EMAIL: config.mail.sesDailySendLimit, SMS: config.sms.dailySendLimit, OPENAI: config.openai.dailyRequestLimit });
router.get('/daily-limits', async (_req, res) => {
  res.json({ limits: await listDailyLimits(environmentMaximums()), environmentMaximums: environmentMaximums(), semantics: '0 means unlimited' });
});
router.put('/daily-limits', async (req, res) => {
  const d = validate(z.object({ channel: z.enum(['EMAIL','SMS','OPENAI']), category: z.string().trim().min(1).max(100), dailyLimit: z.number().int().nonnegative(), enabled: z.boolean() }), req.body);
  const category = normalizeCategory(d.category), maximum = environmentMaximums()[d.channel];
  if (maximum > 0 && (d.dailyLimit === 0 || d.dailyLimit > maximum)) throw badRequest('LIMIT_EXCEEDS_ENV_MAXIMUM');
  const { rows } = await query(`INSERT INTO system_daily_limits(channel,category,daily_limit,enabled,updated_by) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(channel,category) DO UPDATE SET daily_limit=excluded.daily_limit,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now() RETURNING *`, [d.channel,category,d.dailyLimit,d.enabled,req.user.id]);
  await audit(null,{userId:req.user.id,action:'admin.daily_limit.update',entity:'system_daily_limit',entityId:rows[0].id,data:{channel:d.channel,category,dailyLimit:d.dailyLimit,effectiveLimit:effectiveLimit(d.dailyLimit,maximum)}});
  res.json({...rows[0],environmentMaximum:maximum,effectiveLimit:effectiveLimit(d.dailyLimit,maximum)});
});
router.get('/sms-status', async(_req,res) => res.json({ ...await smsRuntimeState(), provider: config.sms.provider, sender: config.sms.sender, endpointConfigured:Boolean(config.sms.apiUrl&&config.sms.apiToken), environmentMaximum: config.sms.dailySendLimit }));
router.put('/sms-settings',async(req,res)=>{const d=validate(z.object({enabled:z.boolean(),dryRun:z.boolean()}),req.body);if(d.enabled&&!config.sms.enabled)throw badRequest('SMS_DISABLED_BY_ENV');if(d.enabled&&!d.dryRun&&(config.sms.provider!=='http'||!config.sms.apiUrl||!config.sms.apiToken))throw badRequest('SMS_PROVIDER_NOT_CONFIGURED');const{rows}=await query(`INSERT INTO system_channel_settings(channel,enabled,dry_run,updated_by) VALUES('SMS',$1,$2,$3) ON CONFLICT(channel) DO UPDATE SET enabled=excluded.enabled,dry_run=excluded.dry_run,updated_by=excluded.updated_by,updated_at=now() RETURNING *`,[d.enabled,d.dryRun,req.user.id]);await audit(null,{userId:req.user.id,action:'admin.sms.settings',entity:'system_channel_setting',data:{enabled:d.enabled,dryRun:d.dryRun}});res.json(rows[0]);});
router.post('/test-sms', async (req,res) => {
  const d=validate(z.object({to:z.string().trim().min(8).max(20)}),req.body);
  try { const result=await sendSms({to:normalizePhone(d.to)||d.to,body:'Tin nhắn kiểm thử từ Lớp Học Trực Tuyến.',category:'TEST'}); await audit(null,{userId:req.user.id,action:'admin.sms.test',entity:'sms',data:{status:result.status}}); res.json({ok:true,...result}); }
  catch(err){throw badRequest('SMS_FAILED',err.code||err.message);}
});

router.get('/audit-logs', async (_req, res) => {
  const { rows } = await query(
    `SELECT a.*, u.full_name AS user_name, u.email AS user_email FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.created_at DESC LIMIT 200`,
  );
  res.json(rows);
});

// ================= Cáº¥u hÃ¬nh xÃ¡c thá»±c cÃ³ phiÃªn báº£n =================

router.get('/auth-policy', async (_req, res) => {
  const { rows } = await query(`SELECT id,version,value,status,reason,activated_at,created_at FROM system_config_versions WHERE config_key='auth.verification' ORDER BY version DESC`);
  res.json({ active: rows.find((r) => r.status === 'active') || null, versions: rows });
});

router.post('/auth-policy/validate', async (req, res) => {
  const { mode } = validate(z.object({ mode: z.enum(AUTH_POLICY_MODES) }), req.body);
  if (mode.includes('PHONE')) throw badRequest(config.smsProviderReady ? 'SMS_VERIFICATION_NOT_IMPLEMENTED' : 'SMS_PROVIDER_NOT_READY');
  res.json({ valid: true, mode, email_ready: mailConfigured(), sms_ready: config.smsProviderReady });
});

router.post('/auth-policy/publish', async (req, res) => {
  const d = validate(z.object({ mode: z.enum(AUTH_POLICY_MODES), reason: z.string().trim().min(3).max(500) }), req.body);
  if (d.mode.includes('PHONE')) throw badRequest(config.smsProviderReady ? 'SMS_VERIFICATION_NOT_IMPLEMENTED' : 'SMS_PROVIDER_NOT_READY');
  const version = await tx(async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('auth.verification'))`);
    const current = await c.query(`SELECT COALESCE(max(version),0) AS v FROM system_config_versions WHERE config_key='auth.verification'`);
    await c.query(`UPDATE system_config_versions SET status='superseded' WHERE config_key='auth.verification' AND status='active'`);
    const r = await c.query(
      `INSERT INTO system_config_versions(config_key,version,value,status,created_by,activated_by,activated_at,reason)
       VALUES ('auth.verification',$1,$2,'active',$3,$3,now(),$4) RETURNING *`,
      [Number(current.rows[0].v) + 1, JSON.stringify({ mode: d.mode }), req.user.id, d.reason],
    );
    await audit(c, { userId: req.user.id, action: 'admin.auth_policy_publish', entity: 'system_config', entityId: r.rows[0].id, data: { mode: d.mode, version: r.rows[0].version } });
    return r.rows[0];
  });
  res.status(201).json(version);
});

const AI_CAPABILITIES = ['WEB_ASSISTANT','QUESTION_GENERATION','EXAM_GENERATION','ASSIST_TEXT','GRADE_TEXT','GRADE_VISION'];

router.get('/ai-routing', async (_req, res) => {
  const { rows } = await query(
    `SELECT p.code AS plan_code,p.name,v.id AS plan_version_id,a.capability,a.provider,a.model,a.quota_units
       FROM subscription_plans p JOIN plan_versions v ON v.plan_id=p.id AND v.status='ACTIVE'
       LEFT JOIN ai_routing_policies a ON a.plan_version_id=v.id
      WHERE p.active ORDER BY CASE p.code WHEN 'FREE' THEN 1 WHEN 'VIP' THEN 2 ELSE 3 END,a.capability`,
  );
  res.json({
    capabilities: AI_CAPABILITIES,
    providers: {
      local: { enabled: config.localAi.enabled && Boolean(config.localAi.baseURL), defaultModel: config.localAi.model },
      openai: { enabled: Boolean(config.openai.apiKey), defaultModel: config.openai.model },
    },
    routes: rows,
  });
});

router.put('/ai-routing', async (req, res) => {
  const d = validate(z.object({
    planCode: z.enum(['FREE','VIP','SUPER_VIP']),
    capability: z.enum(AI_CAPABILITIES),
    provider: z.enum(['DISABLED','LOCAL','OPENAI']),
    model: z.string().trim().max(200).nullish(),
    quotaUnits: z.number().int().nonnegative(),
  }), req.body);
  if (d.provider === 'LOCAL' && (!config.localAi.enabled || !config.localAi.baseURL)) throw badRequest('LOCAL_AI_NOT_CONFIGURED');
  if (d.provider === 'OPENAI' && !config.openai.apiKey) throw badRequest('OPENAI_NOT_CONFIGURED');
  const { rows } = await query(
    `INSERT INTO ai_routing_policies(plan_version_id,capability,provider,model,quota_units)
     SELECT v.id,$2,$3,NULLIF($4,''),$5 FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id
      WHERE p.code=$1 AND v.status='ACTIVE'
     ON CONFLICT(plan_version_id,capability) DO UPDATE SET provider=EXCLUDED.provider,model=EXCLUDED.model,quota_units=EXCLUDED.quota_units
     RETURNING *`,
    [d.planCode,d.capability,d.provider,d.model || '',d.quotaUnits],
  );
  if (!rows[0]) throw badRequest('ACTIVE_PLAN_VERSION_NOT_FOUND');
  await audit(null,{userId:req.user.id,action:'admin.ai_routing.update',entity:'ai_routing_policy',entityId:rows[0].id,data:d});
  res.json(rows[0]);
});

export default router;
