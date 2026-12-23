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
import { syncPlanState } from '../lib/planChange.js';
import { ensurePersonalWorkspace, passwordSchema } from './auth.js';
import { AUTH_POLICY_MODES, normalizePhone } from '../lib/identity.js';
import { effectiveLimit, listDailyLimits, normalizeCategory } from '../lib/dailyLimits.js';
import { sendSms, smsRuntimeState } from '../lib/sms.js';
import { loadExamQuestions } from '../lib/grading.js';
import { CONFIGURABLE_SCREEN_KEYS, screenVisibility, UI_SCREENS } from '../lib/uiScreens.js';

const router = Router();

router.get('/screen-visibility', async (_req, res) => {
  const visibility = await screenVisibility({ query });
  res.json({ screens: UI_SCREENS.map((screen) => ({ ...screen, visible: screen.systemOnly ? false : visibility[screen.key] !== false, configurable: !screen.systemOnly })) });
});

router.put('/screen-visibility', async (req, res) => {
  const d = validate(z.object({ screens: z.array(z.object({ key: z.string().trim().min(1).max(100), visible: z.boolean() })).max(100) }), req.body);
  const invalid = d.screens.find((screen) => !CONFIGURABLE_SCREEN_KEYS.has(screen.key));
  if (invalid) throw badRequest('SCREEN_NOT_CONFIGURABLE', `Màn hình ${invalid.key} không được phép thay đổi`);
  const unique = new Map(d.screens.map((screen) => [screen.key, screen.visible]));
  await tx(async (c) => {
    for (const [key, visible] of unique) {
      await c.query(
        `INSERT INTO ui_screen_settings(screen_key,visible_to_users,updated_by,updated_at) VALUES($1,$2,$3,now())
         ON CONFLICT(screen_key) DO UPDATE SET visible_to_users=excluded.visible_to_users,updated_by=excluded.updated_by,updated_at=now()`,
        [key, visible, req.user.id],
      );
    }
    await audit(c, { userId: req.user.id, action: 'admin.screen_visibility.update', entity: 'ui_screen_settings', data: { screens: Object.fromEntries(unique) } });
  });
  res.json({ saved: unique.size, visibility: await screenVisibility({ query }) });
});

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
  if (req.query.plan) {
    params.push(req.query.plan);
    where.push(`COALESCE(sub.code, 'FREE') = $${params.length}`);
  }
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const { rows } = await query(
    `SELECT u.id, u.email, u.full_name, u.account_type, u.status, u.is_system_admin, u.email_verified_at, u.must_change_password,
            u.last_login_at, u.last_seen_at, u.login_count, u.created_at, u.phone, u.locale,
            (SELECT json_agg(json_build_object('name', w.name, 'role', r.name) ORDER BY w.name)
               FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id JOIN roles r ON r.id = m.role_id
              WHERE m.user_id = u.id AND m.status = 'active' AND w.type = 'organization') AS organizations,
            COALESCE(sub.code, 'FREE') AS plan_code, sub.starts_at AS plan_starts_at, sub.ends_at AS plan_ends_at,
            count(*) OVER () AS total
       FROM users u
       LEFT JOIN LATERAL (
         SELECT p.code, s.starts_at, s.ends_at FROM account_subscriptions s
           JOIN plan_versions v ON v.id = s.plan_version_id JOIN subscription_plans p ON p.id = v.plan_id
          WHERE s.account_id = u.id AND s.state = 'ACTIVE' AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now())
          ORDER BY s.starts_at DESC LIMIT 1) sub ON true
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  res.json({ items: rows.map(({ total, ...r }) => r), total: rows[0]?.total || 0 });
});

// Admin đặt thẳng gói của một tài khoản. Vĩnh viễn (không hạn) chỉ admin đặt được;
// gói mua qua thanh toán luôn có hạn 1 năm. Chọn FREE = hủy gói trả phí, về Standard.
// Mã gói: FREE = Standard, VIP = Plus, SUPER_VIP = Pro (xem lib/planChange.js).
router.put('/users/:id/plan', async (req, res) => {
  const d = validate(z.object({
    planCode: z.enum(['FREE', 'VIP', 'SUPER_VIP']),
    permanent: z.boolean().default(false),
    endsAt: z.string().date().nullish(),
    reason: z.string().trim().max(300).nullish(),
  }), req.body);
  if (d.planCode !== 'FREE' && !d.permanent && !d.endsAt) throw badRequest('PLAN_END_REQUIRED');
  const result = await tx(async (c) => {
    const user = (await c.query(`SELECT id, email FROM users WHERE id = $1 FOR UPDATE`, [req.params.id])).rows[0];
    if (!user) throw notFound('USER_NOT_FOUND');
    // Hết hạn tính đến cuối ngày đã chọn theo giờ Việt Nam.
    const endsAt = d.planCode === 'FREE' || d.permanent ? null
      : (await c.query(`SELECT (($1::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 second' AS t`, [d.endsAt])).rows[0].t;
    if (endsAt && new Date(endsAt) <= new Date()) throw badRequest('PLAN_END_IN_PAST');
    const cancelled = (await c.query(
      `UPDATE account_subscriptions SET state = 'CANCELLED' WHERE account_id = $1 AND state = 'ACTIVE' AND (ends_at IS NULL OR ends_at > now())`,
      [user.id],
    )).rowCount;
    let sub = null;
    if (d.planCode !== 'FREE') {
      sub = (await c.query(
        `INSERT INTO account_subscriptions(account_id, plan_version_id, starts_at, ends_at, state)
         SELECT $1, v.id, now(), $3, 'ACTIVE' FROM plan_versions v JOIN subscription_plans p ON p.id = v.plan_id
          WHERE p.code = $2 AND v.status = 'ACTIVE' ORDER BY v.version DESC LIMIT 1 RETURNING *`,
        [user.id, d.planCode, endsAt],
      )).rows[0];
      if (!sub) throw badRequest('ACTIVE_PLAN_VERSION_NOT_FOUND');
    }
    await audit(c, { userId: req.user.id, action: 'admin.user.plan', entity: 'user', entityId: user.id,
      data: { email: user.email, planCode: d.planCode, permanent: d.permanent, endsAt, cancelled, reason: d.reason || null } });
    // Gói thay đổi => thông báo web + email cho người dùng (worker gửi).
    await syncPlanState(c, user.id, { source: 'admin', actorId: req.user.id });
    return { planCode: d.planCode, endsAt, permanent: d.planCode !== 'FREE' && d.permanent, cancelled };
  });
  res.json(result);
});

const createUserSchema = z.object({
  email: z.string().email().max(200),
  phone: z.string().trim().min(9).max(20).optional().or(z.literal('')),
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
  const phone = d.phone ? normalizePhone(d.phone) : null;
  if (d.phone && !phone) throw badRequest('PHONE_INVALID');
  const exists = await query('SELECT 1 FROM users WHERE email = $1 OR ($2::text IS NOT NULL AND phone = $2)', [email, phone]);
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
    await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,verified_at,source) VALUES ($1,'email',$2,$2,$3,'account')`, [person.rows[0].id, email, d.mode === 'password' ? new Date() : null]);
    if (phone) await c.query(`INSERT INTO person_contacts(person_id,kind,normalized_value,display_value,source) VALUES ($1,'phone',$2,$2,'account')`, [person.rows[0].id, phone]);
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
    // Admin chủ động phê duyệt user (pending → active): tặng 1 tháng gói Plus (VIP) miễn phí,
    // cộng dồn vào thời hạn còn lại nếu đang có gói trả phí hiệu lực. Admin tự duyệt không nhận quà.
    const approving = d.status === 'active' && u.status === 'pending' && !u.is_system_admin;
    if (approving) {
      const sub = (await c.query(
        `INSERT INTO account_subscriptions(account_id, plan_version_id, starts_at, ends_at, state)
         SELECT $1, v.id, now(),
                GREATEST(
                  ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' - interval '1 second',
                  COALESCE((SELECT s.ends_at FROM account_subscriptions s
                             JOIN plan_versions pv ON pv.id = s.plan_version_id
                             JOIN subscription_plans p ON p.id = pv.plan_id
                            WHERE s.account_id = $1 AND p.code = 'VIP' AND s.state = 'ACTIVE' AND s.ends_at > now()
                            ORDER BY s.ends_at DESC LIMIT 1), '-infinity'::timestamptz)
                ),
                'ACTIVE'
           FROM plan_versions v JOIN subscription_plans p ON p.id = v.plan_id
          WHERE p.code = 'VIP' AND v.status = 'ACTIVE' ORDER BY v.version DESC LIMIT 1 RETURNING id`,
        [u.id],
      )).rows[0];
      if (sub) await syncPlanState(c, u.id, { source: 'admin', actorId: req.user.id });
    }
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

const broadcastAudience = z.enum(['all', 'teacher', 'student', 'parent']);
const broadcastWhere = (audience, params = []) => {
  const where = [`status='active'`, `email_verified_at IS NOT NULL`];
  if (audience !== 'all') { params.push(audience); where.push(`account_type=$${params.length}`); }
  return where.join(' AND ');
};

router.get('/email-broadcasts/audience-count', async (req, res) => {
  const audience = validate(z.object({ audience: broadcastAudience.default('all') }), req.query).audience;
  const params = [];
  const { rows } = await query(`SELECT count(*)::int AS count FROM users WHERE ${broadcastWhere(audience, params)}`, params);
  res.json({ audience, count: rows[0].count });
});

router.get('/email-broadcasts', async (_req, res) => {
  const { rows } = await query(
    `SELECT b.id,b.title,b.audience,b.recipient_count,b.created_at,u.full_name AS created_by_name,
            count(d.id) FILTER (WHERE d.status IN ('ACCEPTED','DELIVERED'))::int AS sent_count,
            count(d.id) FILTER (WHERE d.status IN ('QUEUED','SENDING','FAILED_RETRYABLE'))::int AS pending_count,
            count(d.id) FILTER (WHERE d.status='FAILED_PERMANENT')::int AS failed_count
       FROM admin_email_broadcasts b JOIN users u ON u.id=b.created_by
       LEFT JOIN notifications n ON n.event_id=b.id
       LEFT JOIN notification_deliveries d ON d.notification_id=n.id AND d.channel='EMAIL'
      GROUP BY b.id,u.full_name ORDER BY b.created_at DESC LIMIT 30`,
  );
  res.json(rows);
});

router.post('/email-broadcasts', async (req, res) => {
  const d = validate(z.object({
    title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(10000),
    audience: broadcastAudience.default('all'), confirmed: z.literal(true),
  }), req.body);
  const result = await tx(async (c) => {
    const params = [];
    const where = broadcastWhere(d.audience, params);
    const broadcast = (await c.query(
      `INSERT INTO admin_email_broadcasts(title,body,audience,created_by) VALUES($1,$2,$3,$4) RETURNING *`,
      [d.title, d.body, d.audience, req.user.id],
    )).rows[0];
    const inserted = await c.query(
      `INSERT INTO notifications(user_id,type,title,body,link,event_id,category)
       SELECT id,'admin_email_broadcast',$${params.length + 1},$${params.length + 2},'/notifications',$${params.length + 3},'SYSTEM'
         FROM users WHERE ${where}
       ON CONFLICT(event_id,user_id) WHERE event_id IS NOT NULL DO NOTHING RETURNING id`,
      [...params, d.title, d.body, broadcast.id],
    );
    await c.query(
      `INSERT INTO notification_deliveries(notification_id,channel,status)
       SELECT id,'IN_APP','DELIVERED' FROM notifications WHERE event_id=$1 ON CONFLICT DO NOTHING`, [broadcast.id],
    );
    await c.query(
      `INSERT INTO notification_deliveries(notification_id,channel,status)
       SELECT id,'EMAIL','QUEUED' FROM notifications WHERE event_id=$1 ON CONFLICT DO NOTHING`, [broadcast.id],
    );
    await c.query(`UPDATE admin_email_broadcasts SET recipient_count=$2 WHERE id=$1`, [broadcast.id, inserted.rowCount]);
    await audit(c, { userId: req.user.id, action: 'admin.email_broadcast.create', entity: 'admin_email_broadcast', entityId: broadcast.id, data: { audience: d.audience, recipients: inserted.rowCount, title: d.title } });
    return { ...broadcast, recipient_count: inserted.rowCount };
  });
  res.status(202).json(result);
});

const environmentMaximums = () => ({ EMAIL: config.mail.sesDailySendLimit, SMS: config.sms.dailySendLimit, OPENAI: config.openai.dailyRequestLimit });
router.get('/daily-limits', async (_req, res) => {
  res.json({ limits: await listDailyLimits(environmentMaximums()), environmentMaximums: environmentMaximums(), semantics: '0 means unlimited' });
});
const dailyLimitSchema = z.object({ channel: z.enum(['EMAIL','SMS','OPENAI']), category: z.string().trim().min(1).max(100), dailyLimit: z.number().int().nonnegative(), enabled: z.boolean() });
async function saveDailyLimit(db, d, userId) {
  const category = normalizeCategory(d.category), maximum = environmentMaximums()[d.channel];
  if (maximum > 0 && (d.dailyLimit === 0 || d.dailyLimit > maximum)) throw badRequest('LIMIT_EXCEEDS_ENV_MAXIMUM', `${d.channel}/${category}`);
  const { rows } = await db.query(`INSERT INTO system_daily_limits(channel,category,daily_limit,enabled,updated_by) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(channel,category) DO UPDATE SET daily_limit=excluded.daily_limit,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now() RETURNING *`, [d.channel,category,d.dailyLimit,d.enabled,userId]);
  await audit(db,{userId,action:'admin.daily_limit.update',entity:'system_daily_limit',entityId:rows[0].id,data:{channel:d.channel,category,dailyLimit:d.dailyLimit,effectiveLimit:effectiveLimit(d.dailyLimit,maximum)}});
  return {...rows[0],environmentMaximum:maximum,effectiveLimit:effectiveLimit(d.dailyLimit,maximum)};
}
router.put('/daily-limits', async (req, res) => {
  const d = validate(dailyLimitSchema, req.body);
  res.json(await saveDailyLimit({ query }, d, req.user.id));
});
// Lưu nhiều hạn mức một lần (nút "Lưu tất cả"): cùng một transaction — một dòng lỗi thì không dòng nào được lưu.
router.put('/daily-limits/bulk', async (req, res) => {
  const { limits } = validate(z.object({ limits: z.array(dailyLimitSchema).min(1).max(100) }), req.body);
  const saved = await tx(async (c) => {
    const out = [];
    for (const d of limits) out.push(await saveDailyLimit(c, d, req.user.id));
    return out;
  });
  res.json({ saved: saved.length, limits: saved });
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
    `SELECT p.code AS plan_code,p.name,v.id AS plan_version_id,a.capability,a.provider,a.quota_units,a.fallback_provider,a.fallback_quota_units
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

const aiRouteSchema = z.object({
  planCode: z.enum(['FREE','VIP','SUPER_VIP']),
  capability: z.enum(AI_CAPABILITIES),
  provider: z.enum(['DISABLED','LOCAL','OPENAI']),
  quotaUnits: z.number().int().nonnegative(),
  // Tầng 2: dùng khi hết quota tầng 1
  fallbackProvider: z.enum(['DISABLED','LOCAL','OPENAI']).default('DISABLED'),
  fallbackQuotaUnits: z.number().int().nonnegative().default(0),
});
async function saveAiRoute(db, d, userId) {
  for (const p of [d.provider, d.fallbackProvider]) {
    if (p === 'LOCAL' && (!config.localAi.enabled || !config.localAi.baseURL)) throw badRequest('LOCAL_AI_NOT_CONFIGURED');
    if (p === 'OPENAI' && !config.openai.apiKey) throw badRequest('OPENAI_NOT_CONFIGURED');
  }
  const fbProvider = d.fallbackProvider || 'DISABLED';
  const { rows } = await db.query(
    `INSERT INTO ai_routing_policies(plan_version_id,capability,provider,model,quota_units,fallback_provider,fallback_quota_units)
     SELECT v.id,$2,$3,NULL,$4,$5,$6 FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id
      WHERE p.code=$1 AND v.status='ACTIVE'
     ON CONFLICT(plan_version_id,capability) DO UPDATE SET provider=EXCLUDED.provider,model=NULL,quota_units=EXCLUDED.quota_units,
        fallback_provider=EXCLUDED.fallback_provider,fallback_quota_units=EXCLUDED.fallback_quota_units
     RETURNING *`,
    [d.planCode,d.capability,d.provider,d.quotaUnits,fbProvider,fbProvider === 'DISABLED' ? 0 : (d.fallbackQuotaUnits || 0)],
  );
  if (!rows[0]) throw badRequest('ACTIVE_PLAN_VERSION_NOT_FOUND');
  await audit(db,{userId,action:'admin.ai_routing.update',entity:'ai_routing_policy',entityId:rows[0].id,data:d});
  return rows[0];
}
router.put('/ai-routing', async (req, res) => {
  const d = validate(aiRouteSchema, req.body);
  res.json(await saveAiRoute({ query }, d, req.user.id));
});
// Lưu nhiều dòng định tuyến một lần (nút "Lưu tất cả"): cùng một transaction.
router.put('/ai-routing/bulk', async (req, res) => {
  const { routes } = validate(z.object({ routes: z.array(aiRouteSchema).min(1).max(100) }), req.body);
  const saved = await tx(async (c) => {
    const out = [];
    for (const d of routes) out.push(await saveAiRoute(c, d, req.user.id));
    return out;
  });
  res.json({ saved: saved.length, routes: saved });
});

// ================= Kho đề toàn hệ thống =================
// Quản trị xem mọi đề: lọc theo mã đề / tên, khối, môn, trạng thái, khoảng thời gian xuất bản.
router.get('/exams', async (req, res) => {
  const q = req.query;
  const params = [];
  const where = [`e.status <> 'archived'`];
  const add = (cond, val) => { params.push(val); where.push(cond.replaceAll('?', `$${params.length}`)); };
  if (q.q) {
    const raw = String(q.q).toUpperCase().replace(/[\s-]/g, '');
    const body = raw.startsWith('DE') ? raw.slice(2) : raw;
    params.push(`%${q.q}%`);
    const i = params.length;
    params.push(/^[A-Z0-9]{6}$/.test(body) ? `DE-${body}` : '');
    where.push(`(e.title ILIKE $${i} OR e.share_code = $${i + 1} OR e.share_code ILIKE $${i})`);
  }
  if (q.grade) add(`e.grade_level = ?`, String(q.grade));
  if (q.subjectId) add(`e.subject_id = ?::uuid`, q.subjectId);
  if (q.status) add(`e.status = ?`, q.status);
  if (['AI','USER','WEB','ADMIN'].includes(q.origin)) add(`e.content_origin = ?`, q.origin);
  // Ngày lọc hiểu theo giờ Việt Nam
  if (q.from) add(`e.published_at >= (?::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'`, q.from);
  if (q.to) add(`e.published_at < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'`, q.to);
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const offset = Math.max(Number(q.offset) || 0, 0);
  const sql = `FROM exams e LEFT JOIN users u ON u.id = e.created_by LEFT JOIN workspaces w ON w.id = e.workspace_id WHERE ${where.join(' AND ')}`;
  const [rows, total] = await Promise.all([
    query(
      `SELECT e.id, e.share_code, e.title, e.subject, e.grade_level, e.kind, e.status, e.content_origin, e.published_at, e.created_at, e.updated_at,
              u.full_name AS author_name, u.email AS author_email, u.account_type AS author_type, w.name AS workspace_name, w.type AS workspace_type,
              (SELECT count(*)::int FROM exam_questions eq WHERE eq.exam_id = e.id) AS question_count,
              (SELECT count(*)::int FROM assignments a WHERE a.exam_id = e.id) AS assignment_count,
              (SELECT count(*)::int FROM exam_bookmarks b WHERE b.exam_id = e.id) AS saved_count,
              (SELECT count(*)::int FROM exams c WHERE c.source_exam_id = e.id) AS copy_count
         ${sql} ORDER BY e.published_at DESC NULLS LAST, e.updated_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT count(*)::int AS n ${sql}`, params),
  ]);
  res.json({ items: rows.rows, total: total.rows[0].n, limit, offset });
});

router.get('/exams/:id', async (req, res) => {
  const { rows } = await query(
    `SELECT e.*, u.full_name AS author_name, w.name AS workspace_name FROM exams e
       LEFT JOIN users u ON u.id = e.created_by LEFT JOIN workspaces w ON w.id = e.workspace_id WHERE e.id = $1`,
    [req.params.id],
  );
  if (!rows[0]) throw notFound('EXAM_NOT_FOUND');
  res.json({ exam: rows[0], questions: await loadExamQuestions({ query }, rows[0].id) });
});

router.patch('/exams/:id/origin', async (req, res) => {
  const { origin } = validate(z.object({ origin: z.enum(['AI','USER','WEB','ADMIN']) }), req.body);
  const { rows } = await query(`UPDATE exams SET content_origin=$2,updated_at=now() WHERE id=$1 RETURNING *`, [req.params.id, origin]);
  if (!rows[0]) throw notFound('EXAM_NOT_FOUND');
  await audit(null, { userId: req.user.id, action: 'admin.exam_origin.update', entity: 'exam', entityId: rows[0].id, data: { origin } });
  res.json(rows[0]);
});

// ================= Kênh gửi thông báo =================
// Web (trong ứng dụng) luôn bật. Quản trị quyết định loại nào gửi thêm email / SMS / thông báo đẩy.
router.get('/notification-channels', async (_req, res) => {
  const { rows } = await query(
    `SELECT p.event_type, p.label, p.audience, p.email, p.sms, p.web_push, p.updated_at, u.full_name AS updated_by_name
       FROM notification_channel_policies p LEFT JOIN users u ON u.id = p.updated_by ORDER BY p.sort_order, p.event_type`,
  );
  res.json({
    policies: rows,
    providers: { email: mailConfigured(), sms: !!config.smsProviderReady, web_push: !!(config.webPush.publicKey && config.webPush.privateKey) },
  });
});

router.put('/notification-channels', async (req, res) => {
  const { policies } = validate(z.object({
    policies: z.array(z.object({ eventType: z.string().trim().min(1).max(60), email: z.boolean(), sms: z.boolean(), webPush: z.boolean() })).min(1).max(100),
  }), req.body);
  const saved = await tx(async (c) => {
    let n = 0;
    for (const p of policies) {
      const r = await c.query(
        `UPDATE notification_channel_policies SET email = $2, sms = $3, web_push = $4, updated_by = $5, updated_at = now()
          WHERE event_type = $1 AND (email, sms, web_push) IS DISTINCT FROM ($2, $3, $4)`,
        [p.eventType, p.email, p.sms, p.webPush, req.user.id],
      );
      n += r.rowCount;
    }
    await audit(c, { userId: req.user.id, action: 'admin.notification_channels', entity: 'notification_channel_policies', data: { changed: n, policies } });
    return n;
  });
  res.json({ saved });
});

// ================= Năm học & học kỳ (cấp hệ thống) =================
// Chỉ quản trị hệ thống tạo/sửa. Áp dụng cho mọi lớp không gắn với trường;
// lớp gắn trường dùng năm học do quản trị trường tạo.

router.get('/academic-years', async (_req, res) => {
  const { rows } = await query(
    `SELECT y.*,
            COALESCE(json_agg(json_build_object('id',t.id,'code',t.code,'name',t.name,'start_date',t.start_date,'end_date',t.end_date) ORDER BY t.start_date)
                     FILTER (WHERE t.id IS NOT NULL), '[]') AS terms,
            (SELECT count(*)::int FROM classes c WHERE c.academic_year_id = y.id) AS class_count
       FROM academic_years y LEFT JOIN academic_terms t ON t.academic_year_id = y.id
      WHERE y.school_id IS NULL AND y.workspace_id IS NULL
      GROUP BY y.id ORDER BY y.start_date DESC`,
  );
  res.json(rows);
});

const termSchema = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(100),
  startDate: z.string().date(),
  endDate: z.string().date(),
});
const yearSchema = z.object({
  code: z.string().trim().min(3).max(20),
  startDate: z.string().date(),
  endDate: z.string().date(),
  terms: z.array(termSchema).min(1).max(6),
});

function checkTerms(d) {
  if (d.startDate >= d.endDate) throw badRequest('YEAR_RANGE_INVALID');
  const terms = [...d.terms].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (let i = 0; i < terms.length; i += 1) {
    const t = terms[i];
    if (t.startDate > t.endDate || t.startDate < d.startDate || t.endDate > d.endDate) throw conflict('TERM_OUTSIDE_YEAR');
    if (i > 0 && t.startDate <= terms[i - 1].endDate) throw conflict('TERM_OVERLAP');
  }
  if (new Set(d.terms.map((t) => t.code.toUpperCase())).size !== d.terms.length) throw conflict('TERM_CODE_DUPLICATE');
}

router.post('/academic-years', async (req, res) => {
  const d = validate(yearSchema, req.body);
  checkTerms(d);
  const year = await tx(async (c) => {
    const dup = await c.query(`SELECT 1 FROM academic_years WHERE school_id IS NULL AND workspace_id IS NULL AND code = $1`, [d.code]);
    if (dup.rows[0]) throw conflict('ACADEMIC_YEAR_EXISTS');
    const y = (await c.query(`INSERT INTO academic_years(code, start_date, end_date) VALUES ($1,$2,$3) RETURNING *`, [d.code, d.startDate, d.endDate])).rows[0];
    for (const t of d.terms) {
      await c.query(`INSERT INTO academic_terms(academic_year_id, code, name, start_date, end_date) VALUES ($1,upper($2),$3,$4,$5)`, [y.id, t.code, t.name, t.startDate, t.endDate]);
    }
    // Lớp độc lập chưa có năm học được gắn vào năm học vừa tạo nếu năm học này đang diễn ra.
    const today = new Date().toISOString().slice(0, 10);
    let attached = 0;
    if (d.startDate <= today && d.endDate >= today) {
      attached = (await c.query(
        `UPDATE classes SET academic_year_id = $1, updated_at = now()
          WHERE academic_year_id IS NULL AND (school_id IS NULL OR school_link_status <> 'LINKED')`,
        [y.id],
      )).rowCount;
    }
    await audit(c, { userId: req.user.id, action: 'admin.academic_year.create', entity: 'academic_year', entityId: y.id, data: { code: d.code, attached } });
    return { ...y, attached_classes: attached };
  });
  res.status(201).json(year);
});

router.put('/academic-years/:id', async (req, res) => {
  const d = validate(yearSchema, req.body);
  checkTerms(d);
  const year = await tx(async (c) => {
    const y = (await c.query(`SELECT * FROM academic_years WHERE id = $1 AND school_id IS NULL AND workspace_id IS NULL FOR UPDATE`, [req.params.id])).rows[0];
    if (!y) throw notFound('ACADEMIC_YEAR_NOT_FOUND');
    const updated = (await c.query(
      `UPDATE academic_years SET code = $2, start_date = $3, end_date = $4, row_version = row_version + 1, updated_at = now() WHERE id = $1 RETURNING *`,
      [y.id, d.code, d.startDate, d.endDate],
    )).rows[0];
    const existing = (await c.query(`SELECT * FROM academic_terms WHERE academic_year_id = $1`, [y.id])).rows;
    const byCode = new Map(existing.map((t) => [t.code, t]));
    const keep = new Set();
    for (const t of d.terms) {
      const code = t.code.toUpperCase();
      keep.add(code);
      if (byCode.has(code)) {
        await c.query(`UPDATE academic_terms SET name = $2, start_date = $3, end_date = $4, row_version = row_version + 1, updated_at = now() WHERE id = $1`, [byCode.get(code).id, t.name, t.startDate, t.endDate]);
      } else {
        await c.query(`INSERT INTO academic_terms(academic_year_id, code, name, start_date, end_date) VALUES ($1,$2,$3,$4,$5)`, [y.id, code, t.name, t.startDate, t.endDate]);
      }
    }
    for (const t of existing) {
      if (keep.has(t.code)) continue;
      const used = await c.query(
        `SELECT 1 FROM assignments WHERE term_id = $1 UNION ALL SELECT 1 FROM assessments WHERE term_id = $1 UNION ALL SELECT 1 FROM grading_policies WHERE term_id = $1 LIMIT 1`,
        [t.id],
      );
      if (used.rows[0]) throw conflict('TERM_IN_USE');
      await c.query(`DELETE FROM academic_terms WHERE id = $1`, [t.id]);
    }
    await audit(c, { userId: req.user.id, action: 'admin.academic_year.update', entity: 'academic_year', entityId: y.id, data: { code: d.code } });
    return updated;
  });
  res.json(year);
});

export default router;
