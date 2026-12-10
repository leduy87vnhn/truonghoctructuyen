import { HttpError } from './http.js';

const periodKey = date => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

export async function effectivePlan(db, accountId) {
  const { rows } = await db.query(`SELECT v.id plan_version_id,p.code,p.name,s.ends_at FROM account_subscriptions s JOIN plan_versions v ON v.id=s.plan_version_id JOIN subscription_plans p ON p.id=v.plan_id WHERE s.account_id=$1 AND s.state='ACTIVE' AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()) ORDER BY s.starts_at DESC LIMIT 1`, [accountId]);
  if (rows[0]) return rows[0];
  return (await db.query(`SELECT v.id plan_version_id,p.code,p.name,NULL::timestamptz ends_at FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id WHERE p.code='FREE' AND v.status='ACTIVE' ORDER BY v.version DESC LIMIT 1`)).rows[0];
}

export async function routingPolicy(db, accountId, capability) {
  const plan = await effectivePlan(db, accountId);
  const policy = (await db.query(
    `SELECT a.* FROM ai_routing_policies a
      JOIN plan_versions v ON v.id=a.plan_version_id
      JOIN subscription_plans p ON p.id=v.plan_id
     WHERE p.code=$1 AND v.status='ACTIVE' AND a.capability=$2
     ORDER BY v.version DESC LIMIT 1`,
    [plan.code, capability],
  )).rows[0];
  if (!policy || policy.provider === 'DISABLED') throw new HttpError(403, 'FEATURE_NOT_INCLUDED');
  return { ...policy, plan };
}

export async function reserveAiQuota(db, { accountId, jobId, capability, units = 1 }) {
  const policy = await routingPolicy(db, accountId, capability);
  const period = periodKey(new Date());
  await db.query(`INSERT INTO ai_usage_counters(account_id,capability,period_key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [accountId, capability, period]);
  const counter = (await db.query(`SELECT * FROM ai_usage_counters WHERE account_id=$1 AND capability=$2 AND period_key=$3 FOR UPDATE`, [accountId, capability, period])).rows[0];
  if (Number(counter.used) + Number(counter.reserved) + units > Number(policy.quota_units)) throw new HttpError(429, 'AI_QUOTA_EXCEEDED');
  await db.query(`UPDATE ai_usage_counters SET reserved=reserved+$4,row_version=row_version+1 WHERE account_id=$1 AND capability=$2 AND period_key=$3`, [accountId, capability, period, units]);
  await db.query(`INSERT INTO ai_usage_reservations(job_id,account_id,capability,period_key,reserved_units) VALUES($1,$2,$3,$4,$5)`, [jobId, accountId, capability, period, units]);
  return policy;
}

/** Atomically consume quota for synchronous AI requests that do not create a job. */
export async function consumeAiQuota(db, { accountId, capability, units = 1 }) {
  const policy = await routingPolicy(db, accountId, capability);
  const period = periodKey(new Date());
  await db.query(`INSERT INTO ai_usage_counters(account_id,capability,period_key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [accountId, capability, period]);
  const { rows } = await db.query(
    `UPDATE ai_usage_counters SET used=used+$4,row_version=row_version+1
      WHERE account_id=$1 AND capability=$2 AND period_key=$3
        AND used+reserved+$4 <= $5
      RETURNING used`,
    [accountId, capability, period, units, policy.quota_units],
  );
  if (!rows[0]) throw new HttpError(429, 'AI_QUOTA_EXCEEDED');
  return { ...policy, quota: { accountId, capability, period, units } };
}

/** Hoàn lại lượt đã trừ bởi consumeAiQuota (dùng khi gọi AI thất bại). Không bao giờ ném lỗi. */
export async function refundAiQuota(db, route) {
  const q = route?.quota;
  if (!q) return;
  try {
    await db.query(
      `UPDATE ai_usage_counters SET used=GREATEST(used-$4,0),row_version=row_version+1
        WHERE account_id=$1 AND capability=$2 AND period_key=$3`,
      [q.accountId, q.capability, q.period, q.units],
    );
  } catch (err) {
    console.error('[AI quota] refund failed', q, err?.message);
  }
}

/** Trừ 1 lượt, chạy lệnh AI; nếu lệnh thất bại thì hoàn lại lượt rồi ném lỗi tiếp. */
export async function withAiQuota(db, { accountId, capability, units = 1 }, run) {
  const route = await consumeAiQuota(db, { accountId, capability, units });
  try {
    return await run(route);
  } catch (err) {
    await refundAiQuota(db, route);
    throw err;
  }
}

export async function settleAiQuota(db, jobId, actualUnits = 1) {
  const row = (await db.query(`SELECT * FROM ai_usage_reservations WHERE job_id=$1 FOR UPDATE`, [jobId])).rows[0];
  if (!row || row.state !== 'RESERVED') return;
  const actual = Math.max(0, Math.min(Number(row.reserved_units), Number(actualUnits)));
  await db.query(`UPDATE ai_usage_counters SET reserved=reserved-$4,used=used+$5,row_version=row_version+1 WHERE account_id=$1 AND capability=$2 AND period_key=$3`, [row.account_id, row.capability, row.period_key, row.reserved_units, actual]);
  await db.query(`UPDATE ai_usage_reservations SET state='SETTLED',actual_units=$2,settled_at=now() WHERE id=$1`, [row.id, actual]);
}

export async function releaseAiQuota(db, jobId) {
  const row = (await db.query(`SELECT * FROM ai_usage_reservations WHERE job_id=$1 FOR UPDATE`, [jobId])).rows[0];
  if (!row || row.state !== 'RESERVED') return;
  await db.query(`UPDATE ai_usage_counters SET reserved=reserved-$4,row_version=row_version+1 WHERE account_id=$1 AND capability=$2 AND period_key=$3`, [row.account_id, row.capability, row.period_key, row.reserved_units]);
  await db.query(`UPDATE ai_usage_reservations SET state='RELEASED',settled_at=now() WHERE id=$1`, [row.id]);
}
