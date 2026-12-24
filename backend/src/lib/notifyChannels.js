// Kênh gửi thông báo: web (trong ứng dụng) luôn có; email / SMS / thông báo đẩy chỉ khi
// quản trị hệ thống bật cho loại thông báo đó (notification_channel_policies) và người nhận không tự tắt.
import { query } from '../db/pool.js';

/**
 * Ghi nhận thông báo đã hiện trên web và xếp hàng gửi qua các kênh khác theo cấu hình hệ thống.
 * Worker (workers/jobs.js) sẽ gửi các bản ghi QUEUED.
 * `emailBody` (nếu có) là nội dung riêng cho email/SMS (vd. kèm nhận xét chấm bài chi tiết),
 * khác với nội dung gọn `body` hiển thị trên web.
 */
export async function queueChannels(db, { notificationId, userId, eventType, at = null, emailBody = null }) {
  const c = db || { query };
  await c.query(
    `INSERT INTO notification_deliveries(notification_id, channel, status) VALUES ($1,'IN_APP','DELIVERED') ON CONFLICT DO NOTHING`,
    [notificationId],
  );
  await c.query(
    `INSERT INTO notification_deliveries(notification_id, channel, status, next_attempt_at, body_override)
     SELECT $1, v.channel, 'QUEUED', $4::timestamptz, CASE WHEN v.channel IN ('EMAIL','SMS') THEN $5 ELSE NULL END
       FROM notification_channel_policies p
       CROSS JOIN LATERAL (VALUES ('EMAIL', p.email), ('SMS', p.sms), ('WEB_PUSH', p.web_push)) AS v(channel, enabled)
      WHERE p.event_type = $3 AND v.enabled
        AND COALESCE((SELECT np.enabled FROM notification_preferences np
                       WHERE np.account_id = $2 AND np.event_type = $3 AND np.channel = v.channel), true)
     ON CONFLICT DO NOTHING`,
    [notificationId, userId, eventType, at, emailBody],
  );
}

/** Tạo một thông báo cho một người dùng và xếp hàng các kênh. Trả về id thông báo. */
export async function createNotification(db, { userId, workspaceId = null, type, title, body = null, link = null, category = null, emailBody = null }) {
  const c = db || { query };
  const { rows } = await c.query(
    `INSERT INTO notifications(user_id, workspace_id, type, title, body, link, category) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,'LEARNING')) RETURNING id`,
    [userId, workspaceId, type, title, body, link, category],
  );
  await queueChannels(c, { notificationId: rows[0].id, userId, eventType: type, emailBody });
  return rows[0].id;
}
