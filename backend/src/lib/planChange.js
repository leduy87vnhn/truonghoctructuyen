// Báo cho người dùng mỗi khi gói tài khoản (Standard / Plus / Pro) thay đổi — dù do admin đặt,
// do duyệt thanh toán, do gói hết hạn hay gói hẹn ngày bắt đầu vừa có hiệu lực.
//
// Cách làm: "gói đã báo lần cuối" của mỗi tài khoản là sự kiện PLAN_CHANGED mới nhất trong
// notification_outbox (không có => Standard). syncPlanState so sánh với gói đang hiệu lực; khác
// nhau thì ghi một sự kiện PLAN_CHANGED mới. Worker xử lý sự kiện đó: tạo thông báo trên web và
// LUÔN gửi email (không phụ thuộc cấu hình kênh thông báo), sau đó vẫn theo cấu hình cho SMS/push.
// Thay đổi tự động (hết hạn, đến ngày bắt đầu) được runPlanReconcileCycle phát hiện định kỳ.
import { config } from '../config.js';
import { queueChannels } from './notifyChannels.js';

/** Tên gói hiển thị cho người dùng; mã trong CSDL vẫn là FREE / VIP / SUPER_VIP. */
export const PLAN_LABEL = { FREE: 'Standard', VIP: 'Plus', SUPER_VIP: 'Pro' };
const RANK = { FREE: 0, VIP: 1, SUPER_VIP: 2 };
const label = (code) => PLAN_LABEL[code] || code;

/** Gói đang hiệu lực của tài khoản (cùng quy tắc với /me/subscription và trang quản lý người dùng). */
const EFFECTIVE = (acc) => `(SELECT p.code FROM account_subscriptions s
    JOIN plan_versions v ON v.id = s.plan_version_id JOIN subscription_plans p ON p.id = v.plan_id
   WHERE s.account_id = ${acc} AND s.state = 'ACTIVE' AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now())
   ORDER BY s.starts_at DESC LIMIT 1)`;
const EFFECTIVE_ENDS = (acc) => `(SELECT s.ends_at FROM account_subscriptions s
   WHERE s.account_id = ${acc} AND s.state = 'ACTIVE' AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now())
   ORDER BY s.starts_at DESC LIMIT 1)`;
const LAST_NOTIFIED = (acc) => `(SELECT o.payload->>'plan' FROM notification_outbox o
   WHERE o.event_type = 'PLAN_CHANGED' AND o.aggregate_id = ${acc} ORDER BY o.created_at DESC LIMIT 1)`;

/**
 * Ghi sự kiện PLAN_CHANGED nếu gói đang hiệu lực khác gói đã báo lần cuối. Gọi trong transaction
 * ngay sau khi thay đổi account_subscriptions. source: 'admin' | 'payment' | 'auto'.
 * Trả về { from, to } khi có thay đổi, null khi không.
 */
export async function syncPlanState(c, accountId, { source = 'auto', actorId = null } = {}) {
  // Dùng hashtextextended(key, 0) giống các lock khác trong dự án (exams.js, chat.js) để tránh
  // xung đột khoá với các khoá 32-bit phát sinh từ hashtext(text).
  await c.query(`SELECT pg_advisory_xact_lock(hashtextextended('plan-state:' || $1::text, 0))`, [accountId]);
  const acc = '$1::uuid';
  const { rows } = await c.query(
    `SELECT COALESCE(${EFFECTIVE(acc)}, 'FREE') AS plan, ${EFFECTIVE_ENDS(acc)} AS ends_at,
            COALESCE(${LAST_NOTIFIED(acc)}, 'FREE') AS last`,
    [accountId],
  );
  const { plan, ends_at: endsAt, last } = rows[0];
  if (plan === last) return null;
  await c.query(
    `INSERT INTO notification_outbox(event_id, event_type, aggregate_id, payload) VALUES (gen_random_uuid(), 'PLAN_CHANGED', $1, $2)`,
    [accountId, JSON.stringify({ accountId, plan, previous: last, endsAt, source, actorId })],
  );
  return { from: last, to: plan };
}

const fmtDate = (d) => new Date(d).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Nội dung thông báo/email cho một sự kiện PLAN_CHANGED. */
export function planChangeMessage({ plan, previous, endsAt, source }) {
  if (source === 'welcome') {
    return {
      title: `Chào mừng! Bạn được tặng ${WELCOME_GIFT.months} tháng gói ${label(plan)} miễn phí`,
      body: `Chào mừng bạn đến với Lớp Học Trực Tuyến! Tài khoản mới của bạn được tặng miễn phí ${WELCOME_GIFT.months} tháng gói ${label(plan)} — gói cao nhất, dùng đầy đủ các tính năng AI: sinh câu hỏi, ra đề, trợ lý soạn bài, AI chấm bài và chấm bài từ ảnh chụp. `
        + `Quà tặng có hiệu lực đến hết ngày ${fmtDate(endsAt)}. Sau thời gian này tài khoản tự chuyển về gói Standard miễn phí, dữ liệu của bạn vẫn được giữ nguyên; bạn có thể nâng cấp bất cứ lúc nào tại trang Gói tài khoản.`,
      link: '/subscription',
    };
  }
  const up = (RANK[plan] ?? 0) > (RANK[previous] ?? 0);
  const title = `Gói tài khoản của bạn đã chuyển sang ${label(plan)}`;
  const why = source === 'admin' ? ' theo cập nhật của quản trị viên'
    : source === 'payment' ? ' sau khi thanh toán được xác nhận'
    : !up && previous !== 'FREE' ? ` vì gói ${label(previous)} đã hết hạn` : '';
  const term = plan === 'FREE' ? 'Dữ liệu của bạn vẫn được giữ nguyên. Bạn có thể nâng cấp lại bất cứ lúc nào tại trang Gói tài khoản.'
    : endsAt ? `Gói có hiệu lực đến hết ngày ${fmtDate(endsAt)}.`
    : 'Gói không giới hạn thời gian.';
  return { title, body: `Gói tài khoản của bạn vừa chuyển từ ${label(previous)} sang ${label(plan)}${why}. ${term}`, link: '/subscription' };
}

/** Worker: biến sự kiện PLAN_CHANGED thành thông báo web + email bắt buộc. */
export async function handlePlanChanged(c, e) {
  const p = e.payload || {};
  if (p.baseline || !p.accountId) return;
  const { title, body, link } = planChangeMessage(p);
  const n = (await c.query(
    `INSERT INTO notifications(user_id, type, title, body, link, event_id, category) VALUES ($1,'subscription',$2,$3,$4,$5,'SYSTEM')
     ON CONFLICT(event_id, user_id) WHERE event_id IS NOT NULL DO UPDATE SET event_id = excluded.event_id RETURNING id`,
    [p.accountId, title, body, link, e.event_id],
  )).rows[0];
  await queueChannels(c, { notificationId: n.id, userId: p.accountId, eventType: 'subscription' });
  // Email luôn gửi cho thay đổi gói, kể cả khi quản trị chưa bật kênh email cho loại thông báo này.
  await c.query(`INSERT INTO notification_deliveries(notification_id, channel, status) VALUES ($1,'EMAIL','QUEUED') ON CONFLICT DO NOTHING`, [n.id]);
}

/** Quà tài khoản mới: WELCOME_GIFT_MONTHS tháng gói Pro (mặc định 1; đặt 0 để tắt). */
export const WELCOME_GIFT = { plan: 'SUPER_VIP', months: Math.max(0, Number(process.env.WELCOME_GIFT_MONTHS ?? 1) || 0) };

let lastGift = 0;
/**
 * Worker: tặng gói Pro cho tài khoản vừa chuyển sang active (đăng ký, xác minh email, đặt mật khẩu qua link mời,
 * admin tạo/mở khóa…), mỗi tài khoản đúng một lần. Gói kết thúc vào cuối ngày (giờ Việt Nam) sau đúng N tháng.
 * Email báo quà tặng đi qua cơ chế đổi gói (PLAN_CHANGED, source 'welcome').
 */
export async function runWelcomeGiftCycle(tx) {
  if (Date.now() - lastGift < 15000) return false;
  lastGift = Date.now();
  if (!WELCOME_GIFT.months) return false;
  const ids = await tx(async (c) => (await c.query(
    `SELECT id FROM users WHERE welcome_gift_state IS NULL AND status = 'active' ORDER BY created_at LIMIT 50`,
  )).rows.map((r) => r.id));
  for (const id of ids) {
    await tx(async (c) => {
      const u = (await c.query(`SELECT id, is_system_admin, welcome_gift_state, status FROM users WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!u || u.welcome_gift_state || u.status !== 'active') return;
      const paid = (await c.query(`SELECT 1 FROM account_subscriptions WHERE account_id = $1 AND state = 'ACTIVE' AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())`, [id])).rows[0];
      if (u.is_system_admin || paid) {
        await c.query(`UPDATE users SET welcome_gift_state = 'SKIPPED', welcome_gift_at = now() WHERE id = $1`, [id]);
        return;
      }
      const sub = (await c.query(
        `INSERT INTO account_subscriptions(account_id, plan_version_id, starts_at, ends_at, state)
         SELECT $1, v.id, now(),
                (((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + make_interval(months => $3) + interval '1 day')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 second',
                'ACTIVE'
           FROM plan_versions v JOIN subscription_plans p ON p.id = v.plan_id
          WHERE p.code = $2 AND v.status = 'ACTIVE' ORDER BY v.version DESC LIMIT 1 RETURNING id`,
        [id, WELCOME_GIFT.plan, WELCOME_GIFT.months],
      )).rows[0];
      if (!sub) { console.error('[welcome-gift] không có phiên bản gói đang hoạt động cho', WELCOME_GIFT.plan); return; }
      await c.query(`UPDATE users SET welcome_gift_state = 'GRANTED', welcome_gift_at = now() WHERE id = $1`, [id]);
      await syncPlanState(c, id, { source: 'welcome' });
    });
  }
  return false;
}

/**
 * Lần đầu chạy bản có tính năng này: coi gói hiện tại của mọi tài khoản là "đã báo" (không gửi gì),
 * để không gửi email hàng loạt cho người đang dùng Plus/Pro từ trước.
 */
async function ensureBaseline(c) {
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('plan-state:baseline'))`);
  const done = (await c.query(`SELECT 1 FROM notification_outbox WHERE event_type = 'PLAN_BASELINE' LIMIT 1`)).rows[0];
  if (done) return;
  await c.query(
    `INSERT INTO notification_outbox(event_id, event_type, aggregate_id, payload, status, processed_at)
     SELECT gen_random_uuid(), 'PLAN_CHANGED', a.id,
            jsonb_build_object('accountId', a.id, 'plan', COALESCE(${EFFECTIVE('a.id')}, 'FREE'), 'baseline', true), 'PROCESSED', now()
       FROM (SELECT DISTINCT account_id AS id FROM account_subscriptions) a
      WHERE COALESCE(${EFFECTIVE('a.id')}, 'FREE') <> COALESCE(${LAST_NOTIFIED('a.id')}, 'FREE')`,
  );
  await c.query(
    `INSERT INTO notification_outbox(event_id, event_type, aggregate_id, payload, status, processed_at)
     VALUES (gen_random_uuid(), 'PLAN_BASELINE', gen_random_uuid(), '{}', 'PROCESSED', now())`,
  );
}

let baselineReady = false;
let lastReconcile = 0;
/**
 * Worker: tìm tài khoản có gói đang hiệu lực khác gói đã báo (hết hạn, gói hẹn ngày vừa bắt đầu…)
 * và ghi sự kiện PLAN_CHANGED. Chạy tối đa mỗi config.planReconcileMs (mặc định 60 giây).
 */
export async function runPlanReconcileCycle(tx) {
  if (Date.now() - lastReconcile < (config.planReconcileMs ?? 60000)) return false;
  lastReconcile = Date.now();
  if (!baselineReady) { await tx(ensureBaseline); baselineReady = true; }
  const ids = await tx(async (c) => (await c.query(
    `SELECT a.id FROM (SELECT DISTINCT account_id AS id FROM account_subscriptions) a
      WHERE COALESCE(${EFFECTIVE('a.id')}, 'FREE') <> COALESCE(${LAST_NOTIFIED('a.id')}, 'FREE') LIMIT 100`,
  )).rows.map((r) => r.id));
  for (const id of ids) await tx((c) => syncPlanState(c, id, { source: 'auto' }));
  return false; // không giữ vòng lặp worker; các sự kiện mới sẽ được runOutboxCycle xử lý ngay sau
}
