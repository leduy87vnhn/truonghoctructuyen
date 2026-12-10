import { query, tx } from '../db/pool.js';
import { conflict } from './http.js';

export const normalizeCategory = value => String(value || 'GENERAL').trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, '_').slice(0, 100) || 'GENERAL';

export function effectiveLimit(databaseLimit, environmentMaximum) {
  const db = databaseLimit == null ? 0 : Number(databaseLimit);
  const env = Number(environmentMaximum) || 0;
  if (db === 0) return env;
  if (env === 0) return db;
  return Math.min(db, env);
}

export async function reserveDailyUsage({ channel, category, amount = 1, environmentMaximum = 0 }) {
  const key = normalizeCategory(category);
  return tx(async c => {
    const policy = (await c.query(`SELECT daily_limit,enabled FROM system_daily_limits WHERE channel=$1 AND category=$2`, [channel, key])).rows[0];
    if (policy && !policy.enabled) throw conflict('CHANNEL_CATEGORY_DISABLED');
    const limit = effectiveLimit(policy?.daily_limit, environmentMaximum);
    if (Number(environmentMaximum) > 0) {
      const total = await c.query(`INSERT INTO system_daily_usage(channel,category,usage_date,used) VALUES($1,'__TOTAL__',CURRENT_DATE,$2)
        ON CONFLICT(channel,category,usage_date) DO UPDATE SET used=system_daily_usage.used+excluded.used,updated_at=now()
        WHERE system_daily_usage.used+excluded.used<=$3 RETURNING used`, [channel, amount, environmentMaximum]);
      if (!total.rows[0]) throw conflict(`${channel}_ENV_DAILY_LIMIT_REACHED`);
    }
    const { rows } = await c.query(`INSERT INTO system_daily_usage(channel,category,usage_date,used) VALUES($1,$2,CURRENT_DATE,$3)
      ON CONFLICT(channel,category,usage_date) DO UPDATE SET used=system_daily_usage.used+excluded.used,updated_at=now()
      WHERE $4::bigint=0 OR system_daily_usage.used+excluded.used<=$4 RETURNING used`, [channel, key, amount, limit]);
    if (!rows[0]) throw conflict(`${channel}_DAILY_LIMIT_REACHED`);
    return { category: key, used: Number(rows[0].used), limit };
  });
}

export async function listDailyLimits(environmentMaximums) {
  const { rows } = await query(`SELECT l.*,COALESCE(u.used,0)::bigint used FROM system_daily_limits l LEFT JOIN system_daily_usage u ON u.channel=l.channel AND u.category=l.category AND u.usage_date=CURRENT_DATE ORDER BY l.channel,l.category`);
  return rows.map(row => ({ ...row, used: Number(row.used), environmentMaximum: environmentMaximums[row.channel] || 0, effectiveLimit: effectiveLimit(row.daily_limit, environmentMaximums[row.channel] || 0) }));
}

/** Hoàn lại lượt đã giữ bởi reserveDailyUsage (vd. gọi OpenAI thất bại). Không bao giờ ném lỗi. */
export async function releaseDailyUsage({ channel, category, amount = 1, environmentMaximum = 0 }) {
  const key = normalizeCategory(category);
  try {
    await query(`UPDATE system_daily_usage SET used=GREATEST(used-$3,0),updated_at=now()
      WHERE channel=$1 AND usage_date=CURRENT_DATE AND (category=$2 OR ($4 AND category='__TOTAL__'))`,
      [channel, key, amount, Number(environmentMaximum) > 0]);
  } catch (err) {
    console.error('[daily usage] release failed', channel, key, err?.message);
  }
}
