// Cấu hình chat do quản trị hệ thống đặt (Quản trị hệ thống → tab "Tin nhắn"):
//   imageEnabled / videoEnabled — cho phép gửi ảnh / video (tốn dung lượng lưu trữ và băng thông)
//   maxImageMb / maxVideoMb     — dung lượng tối đa mỗi file
//   retentionDays               — tin nhắn (kèm ảnh/video) cũ hơn số ngày này tự xóa; 0 = không tự xóa
// Lưu theo phiên bản trong system_config_versions (config_key = 'chat.settings').
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { query, tx } from '../db/pool.js';

const KEY = 'chat.settings';
export const CHAT_DEFAULTS = Object.freeze({ imageEnabled: true, videoEnabled: false, maxImageMb: 10, maxVideoMb: 50, retentionDays: 0 });
export const CHAT_LIMITS = Object.freeze({ maxImageMb: 20, maxVideoMb: 200, retentionDays: 3650 });

/** Thư mục file chat: uploads/chat (phục vụ công khai qua /uploads/chat/<tên ngẫu nhiên>). */
export const CHAT_UPLOAD_DIR = path.join(config.uploadDir, 'chat');
fs.mkdirSync(CHAT_UPLOAD_DIR, { recursive: true });

let cache = null;
let cachedAt = 0;
export async function getChatSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cachedAt < 15000) return cache;
  const row = (await query(`SELECT value, version FROM system_config_versions WHERE config_key=$1 AND status='active'`, [KEY])).rows[0];
  cache = { ...CHAT_DEFAULTS, ...(row?.value || {}), version: row?.version || 0 };
  cachedAt = Date.now();
  return cache;
}

export async function saveChatSettings(value, { userId, audit }) {
  const saved = await tx(async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [KEY]);
    const v = Number((await c.query(`SELECT COALESCE(max(version),0) AS v FROM system_config_versions WHERE config_key=$1`, [KEY])).rows[0].v) + 1;
    await c.query(`UPDATE system_config_versions SET status='superseded' WHERE config_key=$1 AND status='active'`, [KEY]);
    const r = (await c.query(
      `INSERT INTO system_config_versions(config_key,version,value,status,created_by,activated_by,activated_at,reason)
       VALUES ($1,$2,$3,'active',$4,$4,now(),'Cập nhật cấu hình tin nhắn') RETURNING version`,
      [KEY, v, JSON.stringify(value), userId],
    )).rows[0];
    if (audit) await audit(c, { userId, action: 'admin.chat_settings', entity: 'system_config', data: value });
    return r;
  });
  cache = null;
  return { ...CHAT_DEFAULTS, ...value, version: saved.version };
}

/** Xóa file đính kèm chat trên đĩa (bỏ qua file đã mất). */
export async function deleteChatFiles(paths = []) {
  await Promise.all(paths.filter(Boolean).map(async (p) => {
    const name = path.basename(String(p));
    if (!name) return;
    await fsp.unlink(path.join(CHAT_UPLOAD_DIR, name)).catch((e) => { if (e.code !== 'ENOENT') console.error('[chat files]', e.message); });
  }));
}

/**
 * Worker: xóa tin nhắn cũ hơn retentionDays (kèm file ảnh/video). Tin đang có báo cáo vi phạm chờ xử lý
 * được giữ lại tới khi quản trị xử lý xong. Xóa theo lô để không khóa bảng lâu.
 */
let lastRun = 0;
export async function runChatRetentionCycle({ force = false } = {}) {
  if (!force && Date.now() - lastRun < 3600_000) return false;
  lastRun = Date.now();
  const { retentionDays } = await getChatSettings({ fresh: true });
  if (!retentionDays || retentionDays <= 0) return false;
  let total = 0;
  for (let i = 0; i < 50; i += 1) {
    const files = [];
    const n = await tx(async (c) => {
      const { rows } = await c.query(
        `SELECT m.id, m.attachment->>'path' AS path FROM chat_messages m
          WHERE m.created_at < now() - ($1 || ' days')::interval
            AND NOT EXISTS (SELECT 1 FROM chat_reports r WHERE r.message_id = m.id AND r.status = 'PENDING')
          ORDER BY m.created_at LIMIT 500 FOR UPDATE SKIP LOCKED`,
        [String(retentionDays)],
      );
      if (!rows.length) return 0;
      const ids = rows.map((r) => r.id);
      await c.query(`DELETE FROM chat_reports WHERE message_id = ANY($1::uuid[])`, [ids]);
      await c.query(`DELETE FROM chat_messages WHERE id = ANY($1::uuid[])`, [ids]);
      files.push(...rows.map((r) => r.path));
      return rows.length;
    });
    await deleteChatFiles(files);
    total += n;
    if (n < 500) break;
  }
  if (total) console.log(`[worker] chat-retention: đã xóa ${total} tin nhắn cũ hơn ${retentionDays} ngày`);
  return false;
}

