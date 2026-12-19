import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { config } from '../config.js';
import { authRequired, FULL_STAFF_PERMS, signToken } from '../middleware/auth.js';
import { badRequest, conflict, unauthorized, validate } from '../lib/http.js';
import { consumeEmailToken, issueEmailToken, throttle } from '../lib/emailTokens.js';
import { sendMail, sendRawMail } from '../lib/mailer.js';
import { normalizeEmail, normalizePhone, policySatisfied } from '../lib/identity.js';
import { screenVisibility } from '../lib/uiScreens.js';
import { uploadAvatar, deleteUploadFiles } from '../lib/uploads.js';

const router = Router();

export const passwordSchema = z.string().min(12, 'PASSWORD_TOO_SHORT').max(100);

export const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  full_name: u.full_name,
  account_type: u.account_type,
  locale: u.locale,
  phone: u.phone,
  avatar_url: u.avatar_path ? `/uploads/${u.avatar_path}` : null,
  email_verified_at: u.email_verified_at,
  phone_verified_at: u.phone_verified_at,
  is_system_admin: u.is_system_admin,
  must_change_password: u.must_change_password,
});

/**
 * Mỗi giáo viên luôn có một không gian cá nhân (chủ sở hữu).
 * Phụ huynh cũng có không gian cá nhân để tự soạn đề, nhưng với vai trò "Phụ huynh soạn đề" (không giao bài được).
 */
export async function ensurePersonalWorkspace(db, user) {
  if (!['teacher', 'parent'].includes(user.account_type)) return;
  const ex = await db.query(`SELECT 1 FROM workspaces WHERE owner_user_id = $1 AND type = 'personal'`, [user.id]);
  if (ex.rows[0]) return;
  const ws = await db.query(`INSERT INTO workspaces(type, name, owner_user_id) VALUES ('personal',$1,$2) RETURNING id`, [user.full_name, user.id]);
  const roleKey = user.account_type === 'parent' ? 'parent_author' : 'owner';
  const role = await db.query(`SELECT id FROM roles WHERE key = $1 AND workspace_id IS NULL`, [roleKey]);
  await db.query(
    `INSERT INTO workspace_members(workspace_id, user_id, role_id, status, joined_at) VALUES ($1,$2,$3,'active',now())`,
    [ws.rows[0].id, user.id, role.rows[0].id],
  );
}

/** Danh sách không gian của người dùng kèm vai trò và quyền. */
export async function listMyWorkspaces(userId, isSystemAdmin = false) {
  const { rows } = await query(
    `SELECT w.id, w.type, w.name, w.org_kind, w.settings, r.key AS role_key, r.name AS role_name,
            COALESCE(array_agg(rp.permission_key) FILTER (WHERE rp.permission_key IS NOT NULL), '{}') AS permissions
       FROM workspace_members m
       JOIN workspaces w ON w.id = m.workspace_id
       JOIN roles r ON r.id = m.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
      WHERE m.user_id = $1 AND m.status = 'active'
      GROUP BY w.id, r.key, r.name
      ORDER BY (w.type = 'personal') DESC, w.name`,
    [userId],
  );
  if (!isSystemAdmin) return rows;
  // Quản trị hệ thống thấy mọi tổ chức, với toàn quyền
  for (const w of rows) if (w.type === 'organization') w.permissions = [...new Set([...w.permissions, ...FULL_STAFF_PERMS])];
  const others = await query(
    `SELECT id, type, name, org_kind, settings FROM workspaces
      WHERE type = 'organization' AND id NOT IN (SELECT workspace_id FROM workspace_members WHERE user_id = $1)
      ORDER BY name`,
    [userId],
  );
  return [...rows, ...others.rows.map((w) => ({ ...w, role_key: 'system_admin', role_name: 'Quản trị hệ thống', permissions: FULL_STAFF_PERMS }))];
}

/** Gói đang dùng (Standard/Free khi không có gói trả phí) và số ngày còn lại — hiển thị ở menu tài khoản. */
async function currentPlan(userId) {
  const { rows } = await query(
    `SELECT p.code, p.name, s.starts_at, s.ends_at,
            CASE WHEN s.ends_at IS NULL THEN NULL ELSE GREATEST(ceil(extract(epoch FROM s.ends_at - now()) / 86400), 0)::int END AS days_left
       FROM account_subscriptions s JOIN plan_versions v ON v.id = s.plan_version_id JOIN subscription_plans p ON p.id = v.plan_id
      WHERE s.account_id = $1 AND s.state = 'ACTIVE' AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now())
      ORDER BY s.starts_at DESC LIMIT 1`,
    [userId],
  );
  return rows[0] || { code: 'FREE', name: 'Free', starts_at: null, ends_at: null, days_left: null };
}

async function pendingInvites(email) {
  const { rows } = await query(
    `SELECT m.invite_token AS token, w.name AS workspace_name, w.org_kind, r.name AS role_name, r.key AS role_key, m.created_at
       FROM workspace_members m
       JOIN workspaces w ON w.id = m.workspace_id
       JOIN roles r ON r.id = m.role_id
      WHERE m.status = 'invited' AND lower(m.invited_email) = lower($1)
      ORDER BY m.created_at DESC`,
    [email],
  );
  return rows;
}

const localeOf = (req) => (req.headers['accept-language']?.startsWith('en') ? 'en' : 'vi');

async function activeVerificationPolicy(db = { query }) {
  const { rows } = await db.query(`SELECT version,value FROM system_config_versions WHERE config_key='auth.verification' AND status='active'`);
  return { version: rows[0]?.version || 1, mode: rows[0]?.value?.mode || 'EMAIL_ONLY' };
}

router.get('/verification-policy', async (_req, res) => {
  const policy = await activeVerificationPolicy();
  res.json({ mode: policy.mode, email_required: true, phone_required: false, sms_ready: config.smsProviderReady });
});

// ================= Đăng ký / xác minh email =================

const registerSchema = z.object({
  email: z.string().email().max(200),
  phone: z.string().trim().min(9).max(20).optional().or(z.literal('')),
  password: passwordSchema,
  fullName: z.string().trim().min(1).max(120),
  accountType: z.enum(['teacher', 'student', 'parent']).default('teacher'),
  locale: z.enum(['vi', 'en']).default('vi'),
  acceptTerms: z.literal(true),
  termsVersion: z.literal('2026-12-13'),
});

router.post('/register', async (req, res) => {
  const data = validate(registerSchema, req.body);
  const email = normalizeEmail(data.email);
  const phone = data.phone ? normalizePhone(data.phone) : null;
  if (data.phone && !phone) throw badRequest('PHONE_INVALID');
  const exists = await query('SELECT 1 FROM users WHERE email = $1 OR ($2::text IS NOT NULL AND phone = $2)', [email, phone]);
  // Public registration intentionally returns one generic conflict.
  if (exists.rows[0]) return res.status(202).json({ pending: true, email });
  const hash = await bcrypt.hash(data.password, 10);
  const policy = await activeVerificationPolicy();
  const verify = !policySatisfied(policy.mode, { email_verified_at: null, phone_verified_at: null });

  const user = await tx(async (c) => {
    const person = await c.query(`INSERT INTO persons(full_name) VALUES ($1) RETURNING id`, [data.fullName]);
    const { rows } = await c.query(
      `INSERT INTO users(person_id,email,phone,password_hash,full_name,account_type,locale,status,email_verified_at,terms_accepted_at,terms_version,terms_accepted_ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10,$11) RETURNING *`,
      [person.rows[0].id, email, phone, hash, data.fullName, data.accountType, data.locale, verify ? 'pending' : 'active', verify ? null : new Date(), data.termsVersion, req.ip || null],
    );
    await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,verified_at,source) VALUES ($1,'email',$2,$2,$3,'account')`, [person.rows[0].id, email, verify ? null : new Date()]);
    if (phone) await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,verified_at,source) VALUES ($1,'phone',$2,$2,NULL,'account')`, [person.rows[0].id, phone]);
    await ensurePersonalWorkspace(c, rows[0]);
    return rows[0];
  });

  if (verify) {
    await issueEmailToken(user, 'verify_email');
    return res.status(202).json({ pending: true, email: user.email });
  }
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

router.post('/verify-email', async (req, res) => {
  const { token } = validate(z.object({ token: z.string().min(10) }), req.body);
  const { user } = await consumeEmailToken(token, ['verify_email']);
  if (user.status === 'disabled') throw unauthorized('ACCOUNT_DISABLED');
  const policy = await activeVerificationPolicy();
  // Phone is optional. Accounts without one complete registration by verifying email,
  // even when the global policy also supports/requires phone verification.
  const canActivate = policySatisfied(user.phone ? policy.mode : 'EMAIL_ONLY', { ...user, email_verified_at: new Date() });
  const { rows } = await query(
    `UPDATE users SET status = CASE WHEN $2 THEN 'active' ELSE status END,
            email_verified_at = COALESCE(email_verified_at, now()),
            last_login_at = CASE WHEN $2 THEN now() ELSE last_login_at END,
            login_count = login_count + CASE WHEN $2 THEN 1 ELSE 0 END
      WHERE id = $1 RETURNING *`,
    [user.id, canActivate],
  );
  await query(`UPDATE person_contacts SET verified_at=COALESCE(verified_at,now()) WHERE person_id=$1 AND kind='email' AND revoked_at IS NULL`, [rows[0].person_id]);
  // Xác minh xong đăng nhập luôn
  if (!canActivate) return res.json({ pending: true, next: 'phone' });
  res.json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
});

// Luôn trả 200 để không lộ email nào đã đăng ký
router.post('/resend-verification', async (req, res) => {
  const { email } = validate(z.object({ email: z.string().email() }), req.body);
  const { rows } = await query(`SELECT * FROM users WHERE email = $1 AND status = 'pending'`, [email.toLowerCase()]);
  if (rows[0] && throttle(`verify:${rows[0].id}`)) {
    const hasPassword = await query(`SELECT 1 FROM email_tokens WHERE user_id = $1 AND purpose = 'set_password' AND used_at IS NULL AND expires_at > now()`, [rows[0].id]);
    // Tài khoản do admin tạo (chưa đặt mật khẩu) => gửi lại link đặt mật khẩu
    await issueEmailToken(rows[0], hasPassword.rows[0] ? 'set_password' : 'verify_email');
  }
  res.json({ ok: true });
});

// ================= Đăng nhập =================

const loginSchema = z.object({ identifier: z.string().min(3).optional(), email: z.string().optional(), password: z.string().min(1) });

const challengeHash = (id, code) => crypto.createHmac('sha256', config.otpSecret).update(`${id}:${code}`).digest('hex');

async function issueAdminMfa(user) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const id = crypto.randomUUID();
  await query(
    `INSERT INTO auth_challenges(id,account_id,purpose,channel,destination_hash,secret_hash,max_attempts,expires_at)
     VALUES ($1,$2,'admin_mfa','email',$3,$4,$5,now()+make_interval(secs => $6::int))`,
    [id, user.id, crypto.createHash('sha256').update(user.email).digest('hex'), challengeHash(id, code), config.otpMaxAttempts, config.otpTtlSeconds],
  );
  const sent = await sendMail({ to: user.email, template: 'admin_mfa', locale: user.locale, data: { name: user.full_name, code } });
  if (!sent) {
    await query(`UPDATE auth_challenges SET consumed_at=now() WHERE id=$1`, [id]);
    throw badRequest('MFA_DELIVERY_FAILED');
  }
  return id;
}

router.post('/login', async (req, res) => {
  const data = validate(loginSchema, req.body);
  const identifier = data.identifier || data.email || '';
  const email = normalizeEmail(identifier);
  const phone = normalizePhone(identifier);
  const { rows } = await query('SELECT * FROM users WHERE email = $1 OR ($2::text IS NOT NULL AND phone = $2)', [email, phone]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(data.password, user.password_hash))) {
    throw unauthorized('INVALID_CREDENTIALS', 'Wrong email or password');
  }
  if (user.status === 'disabled') throw unauthorized('ACCOUNT_DISABLED');
  if (user.status === 'pending') throw unauthorized('EMAIL_NOT_VERIFIED');
  if (user.is_system_admin && config.requireAdminMfa) {
    const challengeId = await issueAdminMfa(user);
    return res.status(202).json({ mfa_required: true, challenge_id: challengeId, destination: `**${user.email.slice(-4)}` });
  }
  await query('UPDATE users SET last_login_at = now(), login_count = login_count + 1 WHERE id = $1', [user.id]);
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.post('/mfa/verify', async (req, res) => {
  const d = validate(z.object({ challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }), req.body);
  const result = await tx(async (c) => {
    const q = await c.query(`SELECT * FROM auth_challenges WHERE id=$1 AND purpose='admin_mfa' FOR UPDATE`, [d.challengeId]);
    const challenge = q.rows[0];
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at) <= new Date()) return { error: 'MFA_INVALID' };
    if (challenge.attempts >= challenge.max_attempts) return { error: 'MFA_LOCKED' };
    if (!crypto.timingSafeEqual(Buffer.from(challenge.secret_hash), Buffer.from(challengeHash(challenge.id, d.code)))) {
      await c.query('UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1', [challenge.id]);
      return { error: 'MFA_INVALID' };
    }
    await c.query('UPDATE auth_challenges SET consumed_at=now() WHERE id=$1', [challenge.id]);
    const u = await c.query(`UPDATE users SET last_login_at=now(),login_count=login_count+1 WHERE id=$1 AND status='active' RETURNING *`, [challenge.account_id]);
    if (!u.rows[0]?.is_system_admin) return { error: 'MFA_INVALID' };
    return u.rows[0];
  });
  if (result.error) throw unauthorized(result.error);
  res.json({ token: signToken(result), user: publicUser(result) });
});

router.get('/me', authRequired, async (req, res) => {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  // Phụ huynh tạo tài khoản trước khi có tính năng soạn đề: tạo không gian cá nhân khi đăng nhập
  if (rows[0]?.account_type === 'parent') await ensurePersonalWorkspace({ query }, rows[0]);
  res.json({
    user: publicUser(rows[0]),
    plan: await currentPlan(req.user.id),
    workspaces: await listMyWorkspaces(req.user.id, rows[0].is_system_admin),
    invites: await pendingInvites(rows[0].email),
    screen_visibility: await screenVisibility({ query }),
  });
});

router.post('/logout', authRequired, async (req, res) => {
  await query(`UPDATE users SET auth_version=auth_version+1 WHERE id=$1`, [req.user.id]);
  res.status(204).end();
});

router.post('/logout-all', authRequired, async (req, res) => {
  await query(`UPDATE users SET auth_version=auth_version+1 WHERE id=$1`, [req.user.id]);
  await query(`UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE account_id=$1`, [req.user.id]);
  res.status(204).end();
});

const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  locale: z.enum(['vi', 'en']).optional(),
});

router.patch('/me', authRequired, async (req, res) => {
  const d = validate(profileSchema, req.body);
  const { rows } = await query(
    `UPDATE users SET full_name = COALESCE($2, full_name), locale = COALESCE($3, locale),
            row_version = row_version + 1
      WHERE id = $1 RETURNING *`,
    [req.user.id, d.fullName ?? null, d.locale ?? null],
  );
  if (d.fullName) await query(`UPDATE persons SET full_name=$2,row_version=row_version+1,updated_at=now() WHERE id=$1`, [rows[0].person_id, d.fullName]);
  res.json({ user: publicUser(rows[0]) });
});

// Ảnh đại diện: chỉ lưu ảnh cuối — upload ảnh mới thì ảnh cũ bị xóa khỏi đĩa ngay lập tức.
router.post('/me/avatar', authRequired, uploadAvatar.single('avatar'), async (req, res) => {
  if (!req.file) throw badRequest('AVATAR_FILE_REQUIRED');
  const prev = (await query(`SELECT avatar_path FROM users WHERE id = $1`, [req.user.id])).rows[0]?.avatar_path;
  const { rows } = await query(
    `UPDATE users SET avatar_path = $2, row_version = row_version + 1 WHERE id = $1 RETURNING *`,
    [req.user.id, req.file.filename],
  );
  if (prev && prev !== req.file.filename) await deleteUploadFiles([prev]);
  res.json({ user: publicUser(rows[0]) });
});

router.post('/contact-change/request',authRequired,async(req,res)=>{const d=validate(z.object({kind:z.enum(['email','phone']),value:z.string().trim().min(3).max(200)}),req.body);if(d.kind==='phone'&&!config.smsProviderReady)throw badRequest('SMS_PROVIDER_DISABLED');const value=d.kind==='email'?normalizeEmail(d.value):normalizePhone(d.value);if(!value)throw badRequest('CONTACT_INVALID');const exists=await query(`SELECT 1 FROM users WHERE id<>$1 AND (($2='email' AND email=$3) OR ($2='phone' AND phone=$3))`,[req.user.id,d.kind,value]);if(exists.rows[0])throw conflict('CONTACT_ALREADY_USED');const id=crypto.randomUUID(),code=String(crypto.randomInt(0,1000000)).padStart(6,'0');await query(`INSERT INTO auth_challenges(id,account_id,purpose,channel,destination_hash,secret_hash,payload,max_attempts,expires_at) VALUES($1,$2,'contact_change',$3,$4,$5,$6,$7,now()+make_interval(secs=>$8::int))`,[id,req.user.id,d.kind,crypto.createHash('sha256').update(value).digest('hex'),challengeHash(id,code),JSON.stringify({kind:d.kind,value}),config.otpMaxAttempts,config.otpTtlSeconds]);if(d.kind==='email')await sendRawMail({to:value,subject:'Xác nhận thay đổi email',body:`Mã xác nhận của bạn là: ${code}\nMã có hiệu lực trong ${Math.ceil(config.otpTtlSeconds/60)} phút.`,throwOnError:true});res.status(202).json({challengeId:id,destination:d.kind==='email'?`${value.slice(0,2)}***${value.slice(value.indexOf('@'))}`:`***${value.slice(-3)}`});});

router.post('/contact-change/confirm',authRequired,async(req,res)=>{const d=validate(z.object({challengeId:z.string().uuid(),code:z.string().regex(/^\d{6}$/)}),req.body);const result=await tx(async c=>{const x=(await c.query(`SELECT * FROM auth_challenges WHERE id=$1 AND account_id=$2 AND purpose='contact_change' FOR UPDATE`,[d.challengeId,req.user.id])).rows[0];if(!x||x.consumed_at||new Date(x.expires_at)<=new Date())throw badRequest('CHALLENGE_INVALID');if(x.attempts>=x.max_attempts)throw badRequest('CHALLENGE_LOCKED');if(!crypto.timingSafeEqual(Buffer.from(x.secret_hash),Buffer.from(challengeHash(x.id,d.code)))){await c.query(`UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1`,[x.id]);throw badRequest('CHALLENGE_INVALID');}const{kind,value}=x.payload;const u=(await c.query(`SELECT * FROM users WHERE id=$1 FOR UPDATE`,[req.user.id])).rows[0];if(kind==='email')await c.query(`UPDATE users SET email=$2,email_verified_at=now(),auth_version=auth_version+1,row_version=row_version+1 WHERE id=$1`,[u.id,value]);else await c.query(`UPDATE users SET phone=$2,phone_verified_at=now(),auth_version=auth_version+1,row_version=row_version+1 WHERE id=$1`,[u.id,value]);await c.query(`UPDATE person_contacts SET revoked_at=now() WHERE person_id=$1 AND kind=$2 AND source='account' AND revoked_at IS NULL`,[u.person_id,kind]);await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,verified_at,source) VALUES($1,$2,$3,$3,now(),'account')`,[u.person_id,kind,value]);await c.query(`UPDATE auth_challenges SET consumed_at=now() WHERE id=$1`,[x.id]);return{kind};});res.json({...result,sessionRevoked:true});});

// ================= Mật khẩu =================

async function applyNewPassword(db, userId, passwordHash) {
  const { rows } = await db.query(
    `UPDATE users SET password_hash = $2, password_changed_at = now(), must_change_password = false WHERE id = $1 RETURNING *`,
    [userId, passwordHash],
  );
  await db.query(`UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND purpose IN ('reset_password','change_password') AND used_at IS NULL`, [userId]);
  return rows[0];
}

/**
 * Đổi mật khẩu khi đang đăng nhập:
 *  - Nếu tài khoản bị buộc đổi mật khẩu (lần đầu) => đổi ngay
 *  - Ngược lại => gửi email xác nhận; mật khẩu mới chỉ có hiệu lực sau khi bấm link
 */
router.post('/change-password', authRequired, async (req, res) => {
  const d = validate(z.object({ currentPassword: z.string(), newPassword: passwordSchema }), req.body);
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const user = rows[0];
  if (!(await bcrypt.compare(d.currentPassword, user.password_hash))) throw badRequest('WRONG_PASSWORD');
  if (d.currentPassword === d.newPassword) throw badRequest('SAME_PASSWORD');
  const newHash = await bcrypt.hash(d.newPassword, 10);
  if (user.must_change_password) {
    const updated = await applyNewPassword({ query }, user.id, newHash);
    return res.json({ changed: true, token: signToken(updated), user: publicUser(updated) });
  }
  if (!throttle(`chpw:${user.id}`, 30)) throw badRequest('TOO_MANY_REQUESTS');
  const sent = await issueEmailToken(user, 'change_password', { payload: { password_hash: newHash } });
  if (!sent) throw badRequest('MAIL_FAILED');
  res.json({ pending: true, email: user.email });
});

router.post('/confirm-password-change', async (req, res) => {
  const { token } = validate(z.object({ token: z.string().min(10) }), req.body);
  const result = await tx(async (c) => {
    const { token: row, user } = await consumeEmailToken(token, ['change_password'], c);
    if (!row.payload?.password_hash) throw badRequest('TOKEN_INVALID');
    return applyNewPassword(c, user.id, row.payload.password_hash);
  });
  sendMail({ to: result.email, template: 'password_changed', locale: result.locale, data: { name: result.full_name } });
  res.json({ ok: true, token: signToken(result), user: publicUser(result) });
});

router.post('/forgot-password', async (req, res) => {
  const { email } = validate(z.object({ email: z.string().email() }), req.body);
  const { rows } = await query(`SELECT * FROM users WHERE email = $1 AND status <> 'disabled'`, [email.toLowerCase()]);
  if (rows[0] && throttle(`reset:${rows[0].id}`)) await issueEmailToken(rows[0], 'reset_password');
  res.json({ ok: true });
});

// Đặt lại mật khẩu (quên mật khẩu) hoặc đặt mật khẩu lần đầu (tài khoản do admin tạo)
router.post('/reset-password', async (req, res) => {
  const d = validate(z.object({ token: z.string().min(10), password: passwordSchema }), req.body);
  const hash = await bcrypt.hash(d.password, 10);
  const user = await tx(async (c) => {
    const { user: u } = await consumeEmailToken(d.token, ['reset_password', 'set_password'], c);
    if (u.status === 'disabled') throw unauthorized('ACCOUNT_DISABLED');
    await applyNewPassword(c, u.id, hash);
    // Nhận được email => email đã được xác minh
    const r = await c.query(
      `UPDATE users SET status = 'active', email_verified_at = COALESCE(email_verified_at, now()),
              last_login_at = now(), login_count = login_count + 1
        WHERE id = $1 RETURNING *`,
      [u.id],
    );
    return r.rows[0];
  });
  sendMail({ to: user.email, template: 'password_changed', locale: user.locale || localeOf(req), data: { name: user.full_name } });
  res.json({ ok: true, token: signToken(user), user: publicUser(user) });
});

export default router;
