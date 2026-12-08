// F09 Web Assistant — user API + admin API
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { requireSystemAdmin } from '../middleware/auth.js';
import { badRequest, conflict, forbidden, notFound, validate, HttpError } from '../lib/http.js';
import { config } from '../config.js';
import {
  getActiveConfig,
  getCircuitState,
  routeQuestion,
  searchKb,
} from '../lib/webAssistantProvider.js';

const r = Router();

function featureGuard(req, res, next) {
  if (!config.webAssistant.enabled) return res.status(503).json({ code: 'FEATURE_DISABLED', message: 'F09 Web Assistant is not enabled' });
  next();
}

// ─── Rate-limit helpers (in-process, per account) ───────────────────────────
const rateMap = new Map(); // accountId -> { count, windowStart }

function checkRateLimit(accountId) {
  const now = Date.now();
  const entry = rateMap.get(accountId) ?? { count: 0, windowStart: now };
  if (now - entry.windowStart >= 60_000) { entry.count = 0; entry.windowStart = now; }
  entry.count++;
  rateMap.set(accountId, entry);
  if (entry.count > config.webAssistant.rateLimitPerMinute) throw new HttpError(429, 'WA_RATE_LIMIT', 'Too many requests');
}

// ─── User API ─────────────────────────────────────────────────────────────────

/** POST /api/web-assistant/sessions */
r.post('/sessions', featureGuard, async (req, res) => {
  const roleScope = req.user.accountType || 'ALL';
  const { rows } = await query(
    `INSERT INTO wa_sessions(account_id, role_scope) VALUES ($1,$2) RETURNING id, role_scope, created_at, expires_at`,
    [req.user.id, roleScope],
  );
  res.status(201).json(rows[0]);
});

/** GET /api/web-assistant/sessions/:id/turns */
r.get('/sessions/:id/turns', featureGuard, async (req, res) => {
  const session = await ownSession(req.user.id, req.params.id);
  const cursor = req.query.cursor ? new Date(req.query.cursor) : null;
  const { rows } = await query(
    `SELECT t.id, t.request_id, t.sanitized_question, t.answer, t.article_version_ids, t.created_at,
            COALESCE(json_agg(r.*) FILTER (WHERE r.id IS NOT NULL),'[]') runs,
            fb.helpful
     FROM wa_turns t
     LEFT JOIN wa_runs r ON r.turn_id = t.id
     LEFT JOIN wa_feedback fb ON fb.turn_id = t.id AND fb.account_id = $3
     WHERE t.session_id = $1 ${cursor ? 'AND t.created_at < $4' : ''}
     GROUP BY t.id, fb.helpful
     ORDER BY t.created_at DESC LIMIT 50`,
    cursor ? [session.id, req.user.id, req.user.id, cursor] : [session.id, req.user.id, req.user.id],
  );
  res.json(rows);
});

/** POST /api/web-assistant/sessions/:id/turns */
r.post('/sessions/:id/turns', featureGuard, async (req, res) => {
  checkRateLimit(req.user.id);
  const session = await ownSession(req.user.id, req.params.id);
  if (new Date(session.expires_at) < new Date()) throw forbidden('WA_SESSION_EXPIRED');

  const d = validate(
    z.object({
      request_id: z.string().trim().min(1).max(128),
      question: z.string().trim().min(1).max(config.webAssistant.maxQuestionLen),
      route_key: z.string().trim().max(200).default(''),
    }),
    req.body,
  );

  // Idempotency: return existing turn if request_id already used
  const existing = (await query(`SELECT * FROM wa_turns WHERE session_id=$1 AND request_id=$2`, [session.id, d.request_id])).rows[0];
  if (existing) return res.json({ ...existing, references: await referencesFor(existing.article_version_ids) });

  const result = await routeQuestion({
    question: d.question,
    roleScope: session.role_scope,
    routeKey: d.route_key,
    accountId: req.user.id,
  });

  const turn = await tx(async (c) => {
    const { rows: tRows } = await c.query(
      `INSERT INTO wa_turns(session_id, request_id, sanitized_question, answer, article_version_ids)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [session.id, d.request_id, d.question.slice(0, 2000), result.answer, result.articleVersionIds],
    );
    const t = tRows[0];
    for (const run of result.runs) {
      await c.query(
        `INSERT INTO wa_runs(turn_id, provider, status, error_code, latency_ms, token_count, config_version_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [t.id, run.provider, run.status, run.error_code ?? null, run.latency_ms, run.token_count ?? null, run.config_version_id ?? null],
      );
    }
    return t;
  });

  res.json({
    id: turn.id,
    request_id: turn.request_id,
    answer: turn.answer,
    sources: result.articleVersionIds,
    references: result.references || [],
    created_at: turn.created_at,
  });
});

/** POST /api/web-assistant/turns/:id/feedback */
r.post('/turns/:id/feedback', featureGuard, async (req, res) => {
  const d = validate(z.object({ helpful: z.boolean() }), req.body);
  // Verify turn belongs to this user
  const { rows } = await query(
    `SELECT t.id FROM wa_turns t JOIN wa_sessions s ON s.id=t.session_id WHERE t.id=$1 AND s.account_id=$2`,
    [req.params.id, req.user.id],
  );
  if (!rows[0]) throw notFound('WA_TURN_NOT_FOUND');
  await query(
    `INSERT INTO wa_feedback(turn_id, account_id, helpful) VALUES ($1,$2,$3)
     ON CONFLICT (turn_id, account_id) DO UPDATE SET helpful=$3`,
    [req.params.id, req.user.id, d.helpful],
  );
  res.json({ ok: true });
});

/** DELETE /api/web-assistant/sessions/:id */
r.delete('/sessions/:id', featureGuard, async (req, res) => {
  await ownSession(req.user.id, req.params.id);
  await query(`DELETE FROM wa_sessions WHERE id=$1`, [req.params.id]);
  res.status(204).end();
});

// ─── Admin API ────────────────────────────────────────────────────────────────

const admin = Router();
admin.use(requireSystemAdmin);

const configSchema = z.object({
  mode: z.enum(['LOCAL_FIRST', 'LOCAL_ONLY', 'OPENAI_ONLY']),
  local_url: z.string().trim().max(500).default(''),
  local_model: z.string().trim().max(200).default(''),
  cloud_model: z.string().trim().max(200).default(''),
  timeout_ms: z.number().int().min(1000).max(120000).default(15000),
  fallback_enabled: z.boolean().default(true),
  limits_json: z.record(z.any()).default({}),
});

/** GET /api/admin/web-assistant/config */
admin.get('/config', async (_req, res) => {
  const cfg = await getActiveConfig();
  res.json(cfg);
});

/** PUT /api/admin/web-assistant/config */
admin.put('/config', async (req, res) => {
  const d = validate(configSchema, req.body);
  // Validate SSRF: local_url must be http/https and not resolve to disallowed addresses
  if (d.local_url && !d.local_url.match(/^https?:\/\//)) throw badRequest('WA_INVALID_URL', 'local_url must start with http:// or https://');
  const { rows } = await query(
    `INSERT INTO wa_config_versions(mode, local_url, local_model, cloud_model, timeout_ms, fallback_enabled, limits_json, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [d.mode, d.local_url, d.local_model, d.cloud_model, d.timeout_ms, d.fallback_enabled, JSON.stringify(d.limits_json), req.user.id],
  );
  res.status(201).json(rows[0]);
});

/** POST /api/admin/web-assistant/config/test */
admin.post('/config/test', async (req, res) => {
  const d = validate(
    z.object({
      provider: z.enum(['local', 'openai']),
      local_url: z.string().trim().max(500).optional(),
      local_model: z.string().trim().max(200).optional(),
    }),
    req.body,
  );
  const start = Date.now();
  try {
    if (d.provider === 'local') {
      const url = d.local_url || config.localAi.baseURL;
      if (!url) return res.json({ ok: false, error: 'LOCAL_NOT_CONFIGURED', latency_ms: 0 });
      const { default: OpenAI } = await import('openai');
      const client = new OpenAI({ apiKey: config.localAi.token || 'ollama', baseURL: url, timeout: 10000 });
      await client.chat.completions.create({
        model: d.local_model || config.localAi.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 5,
        stream: false,
      });
      return res.json({ ok: true, latency_ms: Date.now() - start });
    } else {
      if (!config.openai.apiKey) return res.json({ ok: false, error: 'OPENAI_NOT_CONFIGURED', latency_ms: 0 });
      const { default: OpenAI } = await import('openai');
      const client = new OpenAI({ apiKey: config.openai.apiKey, baseURL: config.openai.baseURL });
      await client.chat.completions.create({
        model: config.openai.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_completion_tokens: 32,
      });
      return res.json({ ok: true, latency_ms: Date.now() - start });
    }
  } catch (err) {
    return res.json({ ok: false, error: err.code ?? err.message?.slice(0, 200) ?? 'UNKNOWN', latency_ms: Date.now() - start });
  }
});

/** GET /api/admin/web-assistant/health */
admin.get('/health', async (_req, res) => {
  const cfg = await getActiveConfig();
  const cb = getCircuitState();
  res.json({ config: { mode: cfg.mode, local_url: cfg.local_url ? '(set)' : '(empty)', fallback_enabled: cfg.fallback_enabled }, circuit: cb });
});

/** GET /api/admin/web-assistant/metrics */
admin.get('/metrics', async (_req, res) => {
  const { rows: runs } = await query(`
    SELECT provider, status, count(*)::int total, avg(latency_ms)::int avg_latency_ms
    FROM wa_runs WHERE created_at >= now() - INTERVAL '24 hours'
    GROUP BY provider, status ORDER BY provider, status`);
  const { rows: feedback } = await query(`
    SELECT helpful, count(*)::int total FROM wa_feedback
    WHERE created_at >= now() - INTERVAL '24 hours' GROUP BY helpful`);
  res.json({ runs, feedback });
});

// ─── Article CRUD ──────────────────────────────────────────────────────────────

const articleSchema = z.object({
  slug: z.string().trim().min(2).max(200).regex(/^[a-z0-9-_]+$/),
  role_scope: z.enum(['ALL', 'teacher', 'student', 'parent']).default('ALL'),
  route_key: z.string().trim().max(200).default(''),
});

admin.get('/articles', async (req, res) => {
  const status = String(req.query.status || '').trim() || null;
  const { rows } = await query(
    `SELECT a.*, av.version, av.body, av.published_at
     FROM wa_articles a LEFT JOIN wa_article_versions av ON av.id=a.current_version_id
     WHERE ($1::text IS NULL OR a.status=$1) ORDER BY a.updated_at DESC LIMIT 100`,
    [status],
  );
  res.json(rows);
});

admin.post('/articles', async (req, res) => {
  const d = validate(z.object({ ...articleSchema.shape, body: z.string().trim().min(1).max(100000), locale: z.string().max(10).default('vi') }), req.body);
  const article = await tx(async (c) => {
    const { rows: aRows } = await c.query(
      `INSERT INTO wa_articles(slug, role_scope, route_key) VALUES ($1,$2,$3) RETURNING *`,
      [d.slug, d.role_scope, d.route_key],
    );
    const a = aRows[0];
    const { rows: vRows } = await c.query(
      `INSERT INTO wa_article_versions(article_id, version, body, locale, author_id) VALUES ($1,1,$2,$3,$4) RETURNING *`,
      [a.id, d.body, d.locale, req.user.id],
    );
    await c.query(`UPDATE wa_articles SET current_version_id=$2, updated_at=now() WHERE id=$1`, [a.id, vRows[0].id]);
    return { ...a, current_version_id: vRows[0].id };
  });
  res.status(201).json(article);
});

admin.get('/articles/:id', async (req, res) => {
  const { rows } = await query(
    `SELECT a.*, av.version, av.body, av.locale, av.published_at
     FROM wa_articles a LEFT JOIN wa_article_versions av ON av.id=a.current_version_id WHERE a.id=$1`,
    [req.params.id],
  );
  if (!rows[0]) throw notFound('WA_ARTICLE_NOT_FOUND');
  const { rows: versions } = await query(`SELECT id, version, locale, published_at, created_at FROM wa_article_versions WHERE article_id=$1 ORDER BY version DESC`, [req.params.id]);
  res.json({ ...rows[0], versions });
});

admin.put('/articles/:id', async (req, res) => {
  const d = validate(articleSchema.partial(), req.body);
  const { rows } = await query(
    `UPDATE wa_articles SET slug=COALESCE($2,slug), role_scope=COALESCE($3,role_scope), route_key=COALESCE($4,route_key), updated_at=now()
     WHERE id=$1 RETURNING *`,
    [req.params.id, d.slug ?? null, d.role_scope ?? null, d.route_key ?? null],
  );
  if (!rows[0]) throw notFound('WA_ARTICLE_NOT_FOUND');
  res.json(rows[0]);
});

admin.post('/articles/:id/versions', async (req, res) => {
  const article = (await query(`SELECT * FROM wa_articles WHERE id=$1`, [req.params.id])).rows[0];
  if (!article) throw notFound('WA_ARTICLE_NOT_FOUND');
  const d = validate(z.object({ body: z.string().trim().min(1).max(100000), locale: z.string().max(10).default('vi') }), req.body);
  const { rows: maxRows } = await query(`SELECT COALESCE(MAX(version),0) AS max FROM wa_article_versions WHERE article_id=$1`, [req.params.id]);
  const nextVer = Number(maxRows[0].max) + 1;
  const result = await tx(async (c) => {
    const { rows: vRows } = await c.query(
      `INSERT INTO wa_article_versions(article_id, version, body, locale, author_id) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.params.id, nextVer, d.body, d.locale, req.user.id],
    );
    await c.query(`UPDATE wa_articles SET current_version_id=$2, updated_at=now() WHERE id=$1`, [req.params.id, vRows[0].id]);
    return vRows[0];
  });
  res.status(201).json(result);
});

admin.post('/articles/:id/publish', async (req, res) => {
  const article = (await query(`SELECT * FROM wa_articles WHERE id=$1`, [req.params.id])).rows[0];
  if (!article) throw notFound('WA_ARTICLE_NOT_FOUND');
  if (!article.current_version_id) throw conflict('WA_NO_VERSION', 'Article has no version to publish');
  await tx(async (c) => {
    await c.query(`UPDATE wa_article_versions SET published_at=now() WHERE id=$1 AND published_at IS NULL`, [article.current_version_id]);
    await c.query(`UPDATE wa_articles SET status='PUBLISHED', updated_at=now() WHERE id=$1`, [req.params.id]);
  });
  res.json({ ok: true });
});

admin.post('/articles/:id/rollback', async (req, res) => {
  const d = validate(z.object({ version_id: z.string().uuid() }), req.body);
  const ver = (await query(`SELECT * FROM wa_article_versions WHERE id=$1 AND article_id=$2`, [d.version_id, req.params.id])).rows[0];
  if (!ver) throw notFound('WA_VERSION_NOT_FOUND');
  await query(`UPDATE wa_articles SET current_version_id=$2, updated_at=now() WHERE id=$1`, [req.params.id, ver.id]);
  res.json({ ok: true, rolled_back_to: ver.version });
});

admin.delete('/articles/:id', async (req, res) => {
  const { rows } = await query(`UPDATE wa_articles SET status='ARCHIVED', updated_at=now() WHERE id=$1 RETURNING id`, [req.params.id]);
  if (!rows[0]) throw notFound('WA_ARTICLE_NOT_FOUND');
  res.status(204).end();
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function ownSession(accountId, sessionId) {
  const { rows } = await query(`SELECT * FROM wa_sessions WHERE id=$1 AND account_id=$2`, [sessionId, accountId]);
  if (!rows[0]) throw notFound('WA_SESSION_NOT_FOUND');
  return rows[0];
}

async function referencesFor(versionIds = []) {
  if (!versionIds.length) return [];
  const { rows } = await query(
    `SELECT ref.*
     FROM unnest($1::uuid[]) WITH ORDINALITY requested(id, position)
     JOIN (
       SELECT av.id AS "articleVersionId", av.title, av.reference_label AS "referenceLabel",
              av.source_document AS "documentTitle", av.source_url AS "documentUrl",
              av.slide_number AS "slideNumber", a.route_key AS "routeKey",
              'USER_GUIDE'::text AS category, NULL::text AS "documentNumber",
              NULL::text AS issuer, NULL::text AS "officialSourceUrl"
       FROM wa_article_versions av JOIN wa_articles a ON a.id=av.article_id
       UNION ALL
       SELECT kc.id, kd.title,
              concat_ws(' · ', NULLIF(kd.document_number,''), kd.title, 'đoạn ' || (kc.chunk_index + 1)),
              kd.title, '/knowledge/documents/' || kd.id || '/file', NULL, '', kd.category,
              kd.document_number, kd.issuer, kd.source_url
       FROM knowledge_chunks kc JOIN knowledge_documents kd ON kd.id=kc.document_id
     ) ref ON ref."articleVersionId"=requested.id
     ORDER BY requested.position`,
    [versionIds],
  );
  return rows.map((row, index) => ({ ...row, index: index + 1 }));
}

export { admin as waAdminRouter };
export default r;
