// F10 Chat & Communication — REST API
import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound, validate, HttpError } from '../lib/http.js';
import { config } from '../config.js';
import { broadcastToRoom, revokeSubscription } from '../lib/chatWs.js';
import { checkLookupRate, findAccountByContact } from '../lib/guardians.js';
import { createNotification } from '../lib/notifyChannels.js';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { audit } from '../lib/util.js';
import { CHAT_LIMITS, CHAT_UPLOAD_DIR, deleteChatFiles, getChatSettings, saveChatSettings } from '../lib/chatSettings.js';

const r = Router();

function featureGuard(_req, res, next) {
  if (!config.chat.enabled) return res.status(503).json({ code: 'FEATURE_DISABLED', message: 'F10 Chat is not enabled' });
  next();
}

r.use(featureGuard);

// ── Rate-limit (per account, in-process) ──────────────────────────────────────
const rateMap = new Map();
function checkRate(accountId) {
  const now = Date.now();
  const e = rateMap.get(accountId) ?? { count: 0, windowStart: now };
  if (now - e.windowStart >= 60_000) { e.count = 0; e.windowStart = now; }
  e.count++;
  rateMap.set(accountId, e);
  if (e.count > config.chat.rateLimitPerMinute) throw new HttpError(429, 'CHAT_RATE_LIMIT', 'Too many requests');
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Quản trị hệ thống quản lý được mọi nhóm chat lớp/trường (chỉ xem, không tham gia):
 * nếu không phải thành viên thì trả về một "thành viên tạm" đọc từ đầu phòng.
 */
async function adminRoomMember(roomId, accountId) {
  const room = (await query(`SELECT kind, status FROM chat_rooms WHERE id=$1`, [roomId])).rows[0];
  if (!room || room.status === 'ARCHIVED' || !['CLASS', 'SCHOOL'].includes(room.kind)) return null;
  const isAdmin = (await query(`SELECT is_system_admin FROM users WHERE id=$1`, [accountId])).rows[0];
  return isAdmin?.is_system_admin ? { role: 'ADMIN', joined_seq: 1, kind: room.kind, community_code: null, account_type: null, admin_view: true } : null;
}

async function requireMember(roomId, accountId, { moderator = false } = {}) {
  const { rows } = await query(
    `SELECT cm.role, cm.joined_seq, cr.kind, cr.community_code, u.account_type
       FROM chat_members cm JOIN chat_rooms cr ON cr.id=cm.room_id JOIN users u ON u.id=cm.account_id
      WHERE cm.room_id=$1 AND cm.account_id=$2 AND cm.left_at IS NULL`,
    [roomId, accountId],
  );
  if (!rows[0]) rows[0] = await adminRoomMember(roomId, accountId);
  if (!rows[0]) throw forbidden('CHAT_NOT_MEMBER');
  if (rows[0].kind === 'COMMUNITY' && !communityAllows(rows[0].community_code, rows[0].account_type)) throw forbidden('CHAT_COMMUNITY_FORBIDDEN');
  if (moderator && rows[0].role !== 'MODERATOR') throw forbidden('CHAT_MODERATOR_REQUIRED');
  return rows[0];
}

async function requireRoomActive(roomId) {
  const { rows } = await query(`SELECT * FROM chat_rooms WHERE id=$1`, [roomId]);
  if (!rows[0]) throw notFound('CHAT_ROOM_NOT_FOUND');
  if (rows[0].status === 'ARCHIVED') throw forbidden('CHAT_ROOM_ARCHIVED');
  return rows[0];
}

async function requireSender(messageId, accountId) {
  const { rows } = await query(`SELECT * FROM chat_messages WHERE id=$1`, [messageId]);
  if (!rows[0]) throw notFound('CHAT_MESSAGE_NOT_FOUND');
  if (rows[0].sender_id !== accountId) throw forbidden('CHAT_NOT_SENDER');
  return rows[0];
}


// ── Các kênh cộng đồng theo loại tài khoản. Tự tham gia khi mở chat. ──
const COMMUNITY_CODES = {
  teacher: ['GENERAL', 'TEACHERS'],
  parent: ['GENERAL', 'PARENTS'],
  student: ['STUDENTS'],
};
const communityAllows = (code, accountType) => COMMUNITY_CODES[accountType]?.includes(code) ?? false;
async function ensureCommunityMember(userId, accountType) {
  const codes = COMMUNITY_CODES[accountType] || [];
  if (!codes.length) return;
  // Người mới vào chỉ thấy tin từ lúc tham gia (joined_seq), không đọc lại lịch sử cũ.
  await query(
    `INSERT INTO chat_members(room_id, account_id, joined_seq)
     SELECT id,$1,GREATEST(next_seq - 50, 1) FROM chat_rooms
      WHERE kind='COMMUNITY' AND community_code=ANY($2::text[])
     ON CONFLICT (room_id, account_id) DO UPDATE SET left_at=NULL`,
    [userId, codes],
  );
}

const pair = (a, b) => (a < b ? [a, b] : [b, a]);
async function areFriends(a, b) {
  const [lo, hi] = pair(a, b);
  return !!(await query(`SELECT 1 FROM friendships WHERE account_low=$1 AND account_high=$2 AND status='ACCEPTED'`, [lo, hi])).rows[0];
}
async function isBlocked(a, b) {
  return !!(await query(`SELECT 1 FROM chat_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)`, [a, b])).rows[0];
}

// ── GET /api/chat/rooms ───────────────────────────────────────────────────────
// unread_count: số tin CHƯA XEM của người khác kể từ lần xem trước (tối đa 100 để không quét cả phòng lớn).
r.get('/rooms', async (req, res) => {
  await ensureCommunityMember(req.user.id, req.user.accountType);
  const { rows } = await query(
    `SELECT cr.id, cr.kind, cr.scope_id, cr.status, cr.community_code,
            CASE
              WHEN cr.kind='CLASS' THEN cls.name
              WHEN cr.kind='SCHOOL' THEN sch.name
              WHEN cr.kind='COMMUNITY' AND cr.community_code='TEACHERS' THEN 'Cộng Đồng Giáo Viên'
              WHEN cr.kind='COMMUNITY' AND cr.community_code='PARENTS' THEN 'Cộng Đồng Phụ Huynh'
              WHEN cr.kind='COMMUNITY' AND cr.community_code='STUDENTS' THEN 'Nhóm Bạn Cùng Tiến'
              WHEN cr.kind='COMMUNITY' THEN 'Cộng đồng giáo viên & phụ huynh'
              WHEN cr.kind='DM' THEN peer.full_name
            END AS display_name,
            peer.id AS peer_id,
            CASE WHEN peer.avatar_path IS NOT NULL THEN '/uploads/' || peer.avatar_path END AS avatar_url,
            cm.last_read_seq, cm.muted_until, cm.role,
            (SELECT count(*)::int FROM (
               SELECT 1 FROM chat_messages m
                WHERE m.room_id=cr.id AND m.seq > cm.last_read_seq AND m.seq >= cm.joined_seq
                  AND m.sender_id<>$1 AND m.status='VISIBLE' LIMIT 100) x) AS unread_count,
            lm.seq AS last_seq, lm.kind AS last_kind, left(lm.body_text, 120) AS last_text, lm.created_at AS last_at,
            lm.sender_id AS last_sender_id, lu.full_name AS last_sender_name
       FROM chat_members cm
       JOIN chat_rooms cr ON cr.id=cm.room_id
       LEFT JOIN classes cls ON cr.kind='CLASS' AND cls.id=cr.scope_id
       LEFT JOIN schools sch ON cr.kind='SCHOOL' AND sch.id=cr.scope_id
       LEFT JOIN LATERAL (
         SELECT u.id, u.full_name, u.avatar_path FROM chat_dm_pairs dp
           JOIN users u ON u.id = CASE WHEN dp.account_low=$1 THEN dp.account_high ELSE dp.account_low END
          WHERE cr.kind='DM' AND dp.room_id=cr.id) peer ON true
       LEFT JOIN LATERAL (
         SELECT m.seq, m.kind, m.body_text, m.created_at, m.sender_id FROM chat_messages m
          WHERE m.room_id=cr.id AND m.status='VISIBLE' AND m.seq >= cm.joined_seq
          ORDER BY m.seq DESC LIMIT 1) lm ON true
       LEFT JOIN users lu ON lu.id=lm.sender_id
      WHERE cm.account_id=$1 AND cm.left_at IS NULL
      ORDER BY COALESCE(lm.created_at, cr.created_at) DESC
      LIMIT 200`,
    [req.user.id],
  );
  res.json(rows);
});

/**
 * Quản trị hệ thống: mọi nhóm lớp / trường (kèm tên hiển thị) trên toàn hệ thống —
 * để admin mở và xem mọi nhóm chat mà mình chưa tham gia.
 */
r.get('/admin-rooms', async (req, res) => {
  if (!req.user.isSystemAdmin) throw forbidden('SYSTEM_ADMIN_ONLY');
  const { rows } = await query(
    `SELECT cr.id, cr.kind, cr.scope_id, cr.status,
            CASE WHEN cr.kind='CLASS' THEN cls.name WHEN cr.kind='SCHOOL' THEN sch.name END AS display_name
       FROM chat_rooms cr
       LEFT JOIN classes cls ON cr.kind='CLASS' AND cls.id=cr.scope_id
       LEFT JOIN schools sch ON cr.kind='SCHOOL' AND sch.id=cr.scope_id
      WHERE cr.kind IN ('CLASS','SCHOOL') AND cr.status <> 'ARCHIVED'
      ORDER BY display_name`);
  res.json(rows);
});

/** Cấu hình chat cho giao diện: có cho gửi ảnh / video không và dung lượng tối đa. */
r.get('/settings', async (_req, res) => {
  const s = await getChatSettings();
  res.json({ imageEnabled: s.imageEnabled, videoEnabled: s.videoEnabled, maxImageMb: s.maxImageMb, maxVideoMb: s.maxVideoMb, retentionDays: s.retentionDays, pageSize: PAGE_SIZE });
});

/** Thành viên phòng — dùng cho gợi ý khi gõ @. Phòng cộng đồng rất đông nên luôn tìm theo tên, tối đa 20. */
r.get('/rooms/:id/members', async (req, res) => {
  await requireMember(req.params.id, req.user.id);
  const q = String(req.query.q || '').trim().slice(0, 60);
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.account_type, CASE WHEN u.avatar_path IS NOT NULL THEN '/uploads/' || u.avatar_path END AS avatar_url,
            count(*) OVER()::int AS total
       FROM chat_members cm JOIN users u ON u.id=cm.account_id AND u.status='active'
      WHERE cm.room_id=$1 AND cm.left_at IS NULL AND u.id<>$2 AND ($3='' OR u.full_name ILIKE '%'||$3||'%')
      ORDER BY u.full_name LIMIT 20`,
    [req.params.id, req.user.id, q],
  );
  const memberCount = Number((await query(`SELECT count(*)::int AS n FROM chat_members WHERE room_id=$1 AND left_at IS NULL`, [req.params.id])).rows[0].n);
  res.json({ items: rows.map(({ total, ...x }) => x), member_count: memberCount });
});

// ── GET /api/chat/rooms/:id/messages ─────────────────────────────────────────
// Mở phòng: 100 tin gần nhất. Kéo lên: ?before_seq=<seq tin cũ nhất đang có> để lấy trang trước (tối đa 100).
const PAGE_SIZE = 100;
const MESSAGE_COLUMNS = `m.id, m.room_id, m.seq, m.sender_id, m.client_msg_id, m.body_text, m.kind, m.attachment, m.mentions,
            m.status, m.created_at, m.deleted_at, u.full_name AS sender_name,
            CASE WHEN u.avatar_path IS NOT NULL THEN '/uploads/' || u.avatar_path END AS sender_avatar_url`;
r.get('/rooms/:id/messages', async (req, res) => {
  const member = await requireMember(req.params.id, req.user.id);
  const before = req.query.before_seq !== undefined ? parseInt(req.query.before_seq, 10) : null;
  const limit = Math.min(Math.max(Number(req.query.limit) || PAGE_SIZE, 1), PAGE_SIZE);
  const params = [req.params.id, limit, member.joined_seq];
  let beforeClause = '';
  if (Number.isFinite(before)) { params.push(before); beforeClause = `AND m.seq < $${params.length}`; }
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS}
     FROM chat_messages m JOIN users u ON u.id=m.sender_id
     WHERE m.room_id=$1 AND m.seq >= $3 ${beforeClause} AND m.status != 'DELETED'
     ORDER BY m.seq DESC
     LIMIT $2`,
    params,
  );
  res.json(rows);
});

/**
 * Tạo tin nhắn (chữ / ảnh / video), phát qua WebSocket và báo cho người được @.
 * Dùng chung cho POST /messages và POST /media.
 */
async function createMessage(req, room, { clientMsgId, text, kind = 'TEXT', attachment = null, mentionIds = [] }) {
  // Idempotency: gửi lại cùng client_msg_id thì trả tin cũ
  const existing = (await query(
    `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m JOIN users u ON u.id=m.sender_id
      WHERE m.room_id=$1 AND m.sender_id=$2 AND m.client_msg_id=$3`,
    [room.id, req.user.id, clientMsgId],
  )).rows[0];
  if (existing) return { msg: existing, created: false };

  // Chỉ @ được thành viên đang ở trong phòng; tên lấy từ CSDL (không tin tên client gửi)
  const ids = [...new Set(mentionIds)].filter((x) => x !== req.user.id).slice(0, 20);
  const mentions = ids.length ? (await query(
    `SELECT u.id, u.full_name AS name FROM chat_members cm JOIN users u ON u.id=cm.account_id
      WHERE cm.room_id=$1 AND cm.left_at IS NULL AND u.id = ANY($2::uuid[])`,
    [room.id, ids],
  )).rows : [];

  const msg = await tx(async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, [req.user.id]);
    const sent = Number((await c.query(
      `SELECT count(*)::int AS count FROM chat_messages WHERE sender_id=$1 AND created_at > now() - interval '1 hour'`,
      [req.user.id],
    )).rows[0].count);
    if (sent >= 100) throw new HttpError(429, 'CHAT_HOURLY_LIMIT', 'Bạn chỉ được gửi tối đa 100 tin nhắn trong 1 giờ trên tất cả các kênh.');
    const seq = (await c.query(`UPDATE chat_rooms SET next_seq=next_seq+1 WHERE id=$1 RETURNING next_seq-1 AS seq`, [room.id])).rows[0].seq;
    const { rows } = await c.query(
      `INSERT INTO chat_messages(room_id, seq, sender_id, client_msg_id, body_text, kind, attachment, mentions)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [room.id, seq, req.user.id, clientMsgId, text, kind, attachment ? JSON.stringify(attachment) : null, JSON.stringify(mentions)],
    );
    // Người gửi đã "xem" tin của chính mình
    await c.query(`UPDATE chat_members SET last_read_seq=GREATEST(last_read_seq,$3) WHERE room_id=$1 AND account_id=$2`, [room.id, req.user.id, seq]);
    return (await c.query(`SELECT ${MESSAGE_COLUMNS} FROM chat_messages m JOIN users u ON u.id=m.sender_id WHERE m.id=$1`, [rows[0].id])).rows[0];
  });

  broadcastToRoom(room.id, { type: 'message.created', event_id: msg.id, ...msg });
  // Báo người được @ (thông báo trên web; email/SMS theo cấu hình kênh của quản trị)
  if (mentions.length) {
    const roomName = await roomDisplayName(room);
    const preview = kind === 'IMAGE' ? '[Ảnh]' : kind === 'VIDEO' ? '[Video]' : text.slice(0, 140);
    for (const m of mentions) {
      if (await isBlocked(req.user.id, m.id)) continue;
      await createNotification(null, {
        userId: m.id, type: 'chat_mention', category: 'SYSTEM', link: `/chat?room=${room.id}`,
        title: `${msg.sender_name} đã nhắc đến bạn${roomName ? ` trong ${roomName}` : ''}`, body: preview,
      }).catch((e) => console.error('[chat mention]', e.message));
    }
  }
  return { msg, created: true };
}

async function roomDisplayName(room) {
  if (room.kind === 'CLASS') return (await query(`SELECT name FROM classes WHERE id=$1`, [room.scope_id])).rows[0]?.name || 'lớp học';
  if (room.kind === 'SCHOOL') return (await query(`SELECT name FROM schools WHERE id=$1`, [room.scope_id])).rows[0]?.name || 'trường';
  if (room.kind === 'COMMUNITY') return { TEACHERS: 'Cộng Đồng Giáo Viên', PARENTS: 'Cộng Đồng Phụ Huynh', STUDENTS: 'Nhóm Bạn Cùng Tiến' }[room.community_code] || 'cộng đồng';
  return '';
}

/** Kiểm tra quyền gửi vào phòng (phòng hoạt động, là thành viên, không bị chặn trong tin riêng). */
async function prepareSend(req) {
  checkRate(req.user.id);
  const room = await requireRoomActive(req.params.id);
  if (room.status === 'LOCKED') throw forbidden('CHAT_ROOM_LOCKED');
  const member = await requireMember(req.params.id, req.user.id);
  // Quản trị hệ thống vào xem nhóm lớp/trường: chỉ đọc, không được gửi tin khi chưa tham gia nhóm.
  if (member.admin_view) throw forbidden('CHAT_NOT_MEMBER');
  if (room.kind === 'DM') {
    const p = (await query(`SELECT account_low, account_high FROM chat_dm_pairs WHERE room_id=$1`, [room.id])).rows[0];
    if (p && await isBlocked(req.user.id, p.account_low === req.user.id ? p.account_high : p.account_low)) throw forbidden('CHAT_BLOCKED');
  }
  return room;
}

const mentionList = z.array(z.string().uuid()).max(20).default([]);

// ── POST /api/chat/rooms/:id/messages ─────────────────────────────────────────
r.post('/rooms/:id/messages', async (req, res) => {
  const room = await prepareSend(req);
  const d = validate(z.object({
    client_msg_id: z.string().trim().min(1).max(128),
    text: z.string().trim().min(1).max(config.chat.maxMessageLen),
    mentions: mentionList,
  }), req.body);
  if (/<[a-z][\s\S]*>/i.test(d.text)) throw badRequest('CHAT_NO_HTML', 'HTML is not allowed in messages');
  const { msg, created } = await createMessage(req, room, { clientMsgId: d.client_msg_id, text: d.text, mentionIds: d.mentions });
  res.status(created ? 201 : 200).json(msg);
});

// ── POST /api/chat/rooms/:id/media — gửi ảnh / video (kèm chú thích) ──────────
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];
const VIDEO_MIME = ['video/mp4', 'video/webm', 'video/quicktime'];
const chatUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, CHAT_UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${path.extname(file.originalname || '').toLowerCase().replace(/[^.\w]/g, '').slice(0, 6)}`),
  }),
  limits: { fileSize: CHAT_LIMITS.maxVideoMb * 1048576, files: 1 },
  fileFilter: (_req, file, cb) => (IMAGE_MIME.includes(file.mimetype) || VIDEO_MIME.includes(file.mimetype)
    ? cb(null, true) : cb(badRequest('CHAT_FILE_TYPE', 'Chỉ gửi được ảnh (JPG, PNG, WEBP, GIF, HEIC) hoặc video (MP4, WEBM, MOV)'))),
});
r.post('/rooms/:id/media', (req, res, next) => chatUpload.single('file')(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return next(badRequest('CHAT_FILE_TOO_LARGE', 'File quá lớn'));
  return next(err);
}), async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest('CHAT_FILE_REQUIRED', 'Chưa chọn ảnh hoặc video');
  const toDelete = [file.filename];
  try {
    const room = await prepareSend(req);
    const s = await getChatSettings();
    const isImage = IMAGE_MIME.includes(file.mimetype);
    if (isImage && !s.imageEnabled) throw forbidden('CHAT_IMAGE_DISABLED', 'Quản trị viên chưa cho phép gửi ảnh');
    if (!isImage && !s.videoEnabled) throw forbidden('CHAT_VIDEO_DISABLED', 'Quản trị viên chưa cho phép gửi video');
    const maxMb = isImage ? s.maxImageMb : s.maxVideoMb;
    if (file.size > maxMb * 1048576) throw badRequest('CHAT_FILE_TOO_LARGE', `File vượt quá ${maxMb} MB`);
    const d = validate(z.object({
      client_msg_id: z.string().trim().min(1).max(128),
      text: z.string().trim().max(config.chat.maxMessageLen).default(''),
      mentions: z.preprocess((v) => { try { return typeof v === 'string' ? JSON.parse(v || '[]') : v; } catch { return []; } }, mentionList),
    }), req.body);
    if (/<[a-z][\s\S]*>/i.test(d.text)) throw badRequest('CHAT_NO_HTML', 'HTML is not allowed in messages');

    let attachment;
    if (isImage) {
      // Nén ảnh: xoay đúng chiều, tối đa 1600px, WEBP — giảm dung lượng lưu trữ / băng thông. GIF giữ nguyên (ảnh động).
      if (file.mimetype === 'image/gif') {
        const meta = await sharp(file.path, { animated: true }).metadata().catch(() => ({}));
        attachment = { path: file.filename, mime: 'image/gif', size: file.size, width: meta.width || null, height: meta.pageHeight || meta.height || null };
      } else {
        const out = `${path.basename(file.filename, path.extname(file.filename))}.webp`;
        let info;
        try {
          info = await sharp(file.path).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80 }).toFile(path.join(CHAT_UPLOAD_DIR, out));
        } catch {
          throw badRequest('CHAT_IMAGE_UNREADABLE', 'Không đọc được ảnh này, hãy chọn ảnh JPG hoặc PNG');
        }
        toDelete.push(out);
        await fsp.unlink(file.path).catch(() => {});
        toDelete.shift();
        attachment = { path: out, mime: 'image/webp', size: info.size, width: info.width, height: info.height };
      }
    } else {
      attachment = { path: file.filename, mime: file.mimetype, size: file.size };
    }
    attachment.url = `/uploads/chat/${attachment.path}`;
    attachment.name = String(Buffer.from(file.originalname || '', 'latin1').toString('utf8')).slice(0, 120);

    const { msg, created } = await createMessage(req, room, {
      clientMsgId: d.client_msg_id, text: d.text, kind: isImage ? 'IMAGE' : 'VIDEO', attachment, mentionIds: d.mentions,
    });
    if (!created) await deleteChatFiles([attachment.path]); // gửi trùng: tin cũ đã có file riêng
    res.status(created ? 201 : 200).json(msg);
  } catch (e) {
    await deleteChatFiles(toDelete);
    throw e;
  }
});

// ── POST /api/chat/rooms/:id/read ─────────────────────────────────────────────
r.post('/rooms/:id/read', async (req, res) => {
  await requireMember(req.params.id, req.user.id);
  const d = validate(z.object({ seq: z.number().int().min(0) }), req.body);
  // Không cho đánh dấu vượt quá tin mới nhất của phòng
  await query(
    `UPDATE chat_members cm SET last_read_seq=GREATEST(cm.last_read_seq, LEAST($3, cr.next_seq - 1))
       FROM chat_rooms cr WHERE cr.id=cm.room_id AND cm.room_id=$1 AND cm.account_id=$2`,
    [req.params.id, req.user.id, d.seq],
  );
  broadcastToRoom(req.params.id, { type: 'read.updated', room_id: req.params.id, account_id: req.user.id, seq: d.seq });
  res.json({ ok: true });
});

// ── POST /api/chat/dm ─────────────────────────────────────────────────────────
r.post('/dm', async (req, res) => {
  const d = validate(z.object({ recipient_account_id: z.string().uuid() }), req.body);
  if (d.recipient_account_id === req.user.id) throw badRequest('CHAT_DM_SELF', 'Cannot DM yourself');

  // Verify they share a room (relationship check for MVP)
  const { rows: shared } = await query(
    `SELECT 1 FROM chat_members a JOIN chat_members b ON b.room_id=a.room_id
     WHERE a.account_id=$1 AND b.account_id=$2 AND a.left_at IS NULL AND b.left_at IS NULL LIMIT 1`,
    [req.user.id, d.recipient_account_id],
  );
  if (!shared[0] && !(await areFriends(req.user.id, d.recipient_account_id))) throw forbidden('CHAT_NO_RELATIONSHIP', 'Hãy kết bạn trước khi nhắn tin riêng');

  // Check blocks
  const { rows: blocks } = await query(
    `SELECT 1 FROM chat_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)`,
    [req.user.id, d.recipient_account_id],
  );
  if (blocks[0]) throw forbidden('CHAT_BLOCKED');

  const lo = req.user.id < d.recipient_account_id ? req.user.id : d.recipient_account_id;
  const hi = req.user.id < d.recipient_account_id ? d.recipient_account_id : req.user.id;

  // Find or create DM room
  const existing = (await query(`SELECT room_id FROM chat_dm_pairs WHERE account_low=$1 AND account_high=$2`, [lo, hi])).rows[0];
  if (existing) {
    const room = (await query(`SELECT * FROM chat_rooms WHERE id=$1`, [existing.room_id])).rows[0];
    return res.json(room);
  }

  const room = await tx(async (c) => {
    const { rows: rRows } = await c.query(`INSERT INTO chat_rooms(kind) VALUES ('DM') RETURNING *`);
    const rm = rRows[0];
    await c.query(`INSERT INTO chat_dm_pairs(room_id, account_low, account_high) VALUES ($1,$2,$3)`, [rm.id, lo, hi]);
    const joinedSeq = rm.next_seq;
    await c.query(
      `INSERT INTO chat_members(room_id, account_id, joined_seq) VALUES ($1,$2,$3),($1,$4,$3)`,
      [rm.id, req.user.id, joinedSeq, d.recipient_account_id],
    );
    return rm;
  });
  res.status(201).json(room);
});

// ── GET /api/chat/contacts ────────────────────────────────────────────────────
r.get('/contacts', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  // Bạn bè + người cùng lớp/trường (không liệt kê cả kênh cộng đồng).
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.account_type, bool_or(x.friend) AS is_friend
       FROM (
         SELECT cm2.account_id AS uid, false AS friend
           FROM chat_members cm JOIN chat_rooms cr ON cr.id=cm.room_id AND cr.kind IN ('CLASS','SCHOOL')
           JOIN chat_members cm2 ON cm2.room_id=cm.room_id AND cm2.account_id<>$1 AND cm2.left_at IS NULL
          WHERE cm.account_id=$1 AND cm.left_at IS NULL
         UNION ALL
         SELECT CASE WHEN f.account_low=$1 THEN f.account_high ELSE f.account_low END, true
           FROM friendships f WHERE (f.account_low=$1 OR f.account_high=$1) AND f.status='ACCEPTED'
       ) x JOIN users u ON u.id=x.uid AND u.status='active'
      WHERE ($2='' OR u.full_name ILIKE '%'||$2||'%')
      GROUP BY u.id ORDER BY bool_or(x.friend) DESC, u.full_name LIMIT 50`,
    [req.user.id, q],
  );
  res.json(rows);
});

// ── Bạn bè ────────────────────────────────────────────────────────────────────
r.get('/friends', async (req, res) => {
  const { rows } = await query(
    `SELECT f.id, f.status, f.created_at, f.responded_at, (f.requester_id=$1) AS outgoing,
            u.id AS user_id, u.full_name, u.account_type
       FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
      WHERE (f.requester_id=$1 OR f.addressee_id=$1) AND u.status='active'
      ORDER BY f.status, u.full_name`,
    [req.user.id],
  );
  res.json({
    friends: rows.filter((x) => x.status === 'ACCEPTED'),
    incoming: rows.filter((x) => x.status === 'PENDING' && !x.outgoing),
    outgoing: rows.filter((x) => x.status === 'PENDING' && x.outgoing),
  });
});

// Gửi lời mời kết bạn: tìm CHÍNH XÁC theo email hoặc số điện thoại đăng nhập.
r.post('/friends/requests', async (req, res) => {
  const d = validate(z.object({ contact: z.string().trim().min(3).max(200) }), req.body);
  checkLookupRate(req.user.id);
  const target = await findAccountByContact({ query }, d.contact);
  if (!target) throw notFound('ACCOUNT_NOT_FOUND', 'Không có tài khoản nào dùng email / số điện thoại này');
  if (target.id === req.user.id) throw badRequest('FRIEND_SELF', 'Không thể kết bạn với chính mình');
  if (await isBlocked(req.user.id, target.id)) throw forbidden('CHAT_BLOCKED', 'Không thể gửi lời mời kết bạn tới tài khoản này');
  const [lo, hi] = pair(req.user.id, target.id);
  const me = (await query(`SELECT full_name FROM users WHERE id=$1`, [req.user.id])).rows[0];
  const out = await tx(async (c) => {
    const ex = (await c.query(`SELECT * FROM friendships WHERE account_low=$1 AND account_high=$2 FOR UPDATE`, [lo, hi])).rows[0];
    if (ex?.status === 'ACCEPTED') throw conflict('ALREADY_FRIENDS', 'Hai bạn đã là bạn bè');
    if (ex && ex.requester_id === req.user.id) throw conflict('FRIEND_REQUEST_PENDING', 'Đã gửi lời mời, đang chờ người kia đồng ý');
    if (ex) {
      // Người kia đã mời mình trước → đồng ý luôn.
      await c.query(`UPDATE friendships SET status='ACCEPTED', responded_at=now() WHERE id=$1`, [ex.id]);
      await createNotification(c, { userId: target.id, type: 'friend', title: `${me.full_name} đã đồng ý kết bạn`, link: '/chat', category: 'SYSTEM' });
      return { status: 'ACCEPTED', user: { id: target.id, full_name: target.full_name } };
    }
    await c.query(
      `INSERT INTO friendships(requester_id, addressee_id, account_low, account_high) VALUES ($1,$2,$3,$4)`,
      [req.user.id, target.id, lo, hi],
    );
    await createNotification(c, { userId: target.id, type: 'friend', title: `${me.full_name} muốn kết bạn với bạn`, body: 'Mở Tin nhắn → Bạn bè để đồng ý.', link: '/chat?tab=friends', category: 'SYSTEM' });
    return { status: 'PENDING', user: { id: target.id, full_name: target.full_name } };
  });
  res.status(201).json(out);
});

r.post('/friends/requests/:id/:decision', async (req, res) => {
  if (!['accept', 'decline'].includes(req.params.decision)) throw badRequest('DECISION_INVALID');
  const f = (await query(`SELECT * FROM friendships WHERE id=$1 AND addressee_id=$2 AND status='PENDING'`, [req.params.id, req.user.id])).rows[0];
  if (!f) throw notFound('FRIEND_REQUEST_NOT_FOUND');
  if (req.params.decision === 'accept') {
    await query(`UPDATE friendships SET status='ACCEPTED', responded_at=now() WHERE id=$1`, [f.id]);
    const me = (await query(`SELECT full_name FROM users WHERE id=$1`, [req.user.id])).rows[0];
    await createNotification(null, { userId: f.requester_id, type: 'friend', title: `${me.full_name} đã đồng ý kết bạn`, link: '/chat', category: 'SYSTEM' });
  } else {
    await query(`DELETE FROM friendships WHERE id=$1`, [f.id]);
  }
  res.json({ ok: true });
});

// Huỷ lời mời mình đã gửi, hoặc huỷ kết bạn.
r.delete('/friends/:userId', async (req, res) => {
  const [lo, hi] = pair(req.user.id, req.params.userId);
  await query(`DELETE FROM friendships WHERE account_low=$1 AND account_high=$2`, [lo, hi]);
  res.json({ ok: true });
});

// ── PUT /api/chat/rooms/:id/mute ──────────────────────────────────────────────
r.put('/rooms/:id/mute', async (req, res) => {
  await requireMember(req.params.id, req.user.id);
  const d = validate(z.object({ until: z.string().datetime().nullish() }), req.body);
  await query(
    `UPDATE chat_members SET muted_until=$3 WHERE room_id=$1 AND account_id=$2`,
    [req.params.id, req.user.id, d.until ?? null],
  );
  res.json({ ok: true });
});

// ── DELETE /api/chat/messages/:id ────────────────────────────────────────────
r.delete('/messages/:id', async (req, res) => {
  const msg = await requireSender(req.params.id, req.user.id);
  if (msg.status === 'DELETED') return res.status(204).end();
  await query(
    `UPDATE chat_messages SET status='DELETED', deleted_at=now(), attachment=NULL WHERE id=$1`,
    [req.params.id],
  );
  await deleteChatFiles([msg.attachment?.path]);
  broadcastToRoom(msg.room_id, { type: 'message.hidden', room_id: msg.room_id, message_id: msg.id, seq: msg.seq, reason: 'DELETED' });
  res.status(204).end();
});

// ── POST /api/chat/messages/:id/report ───────────────────────────────────────
r.post('/messages/:id/report', async (req, res) => {
  const msg = (await query(`SELECT * FROM chat_messages WHERE id=$1`, [req.params.id])).rows[0];
  if (!msg) throw notFound('CHAT_MESSAGE_NOT_FOUND');
  await requireMember(msg.room_id, req.user.id);
  const d = validate(z.object({ reason: z.string().trim().min(1).max(1000) }), req.body);
  const { rows } = await query(
    `INSERT INTO chat_reports(message_id, reporter_id, reason) VALUES ($1,$2,$3) RETURNING *`,
    [req.params.id, req.user.id, d.reason],
  );
  res.status(201).json(rows[0]);
});

// ── POST /api/chat/blocks ─────────────────────────────────────────────────────
r.post('/blocks', async (req, res) => {
  const d = validate(z.object({ blocked_id: z.string().uuid() }), req.body);
  if (d.blocked_id === req.user.id) throw badRequest('CHAT_BLOCK_SELF', 'Cannot block yourself');
  const { rows } = await query(
    `INSERT INTO chat_blocks(blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING *`,
    [req.user.id, d.blocked_id],
  );
  const [lo, hi] = pair(req.user.id, d.blocked_id);
  await query(`DELETE FROM friendships WHERE account_low=$1 AND account_high=$2`, [lo, hi]);
  res.status(201).json(rows[0] ?? { blocker_id: req.user.id, blocked_id: d.blocked_id });
});

// ── DELETE /api/chat/blocks/:blocked_id ───────────────────────────────────────
r.delete('/blocks/:blocked_id', async (req, res) => {
  await query(`DELETE FROM chat_blocks WHERE blocker_id=$1 AND blocked_id=$2`, [req.user.id, req.params.blocked_id]);
  res.status(204).end();
});

// ── Admin: room provisioning ──────────────────────────────────────────────────

export const chatAdminRouter = Router();

/** GET/PUT /api/admin/chat/settings — bật/tắt gửi ảnh, video; dung lượng tối đa; số ngày tự xóa tin. */
chatAdminRouter.get('/settings', async (_req, res) => {
  const s = await getChatSettings({ fresh: true });
  const usage = (await query(
    `SELECT count(*)::int AS messages, count(*) FILTER (WHERE kind='IMAGE')::int AS images, count(*) FILTER (WHERE kind='VIDEO')::int AS videos,
            COALESCE(sum((attachment->>'size')::bigint),0)::bigint AS bytes, min(created_at) AS oldest
       FROM chat_messages WHERE status<>'DELETED'`,
  )).rows[0];
  res.json({ settings: s, limits: CHAT_LIMITS, usage: { ...usage, bytes: Number(usage.bytes) } });
});
chatAdminRouter.put('/settings', async (req, res) => {
  const d = validate(z.object({
    imageEnabled: z.boolean(),
    videoEnabled: z.boolean(),
    maxImageMb: z.number().int().min(1).max(CHAT_LIMITS.maxImageMb),
    maxVideoMb: z.number().int().min(1).max(CHAT_LIMITS.maxVideoMb),
    retentionDays: z.number().int().min(0).max(CHAT_LIMITS.retentionDays),
  }), req.body);
  res.json(await saveChatSettings(d, { userId: req.user.id, audit }));
});

/** POST /api/admin/chat/rooms — provision a SCHOOL or CLASS room idempotently */
chatAdminRouter.post('/rooms', async (req, res) => {
  const d = validate(
    z.object({
      kind: z.enum(['SCHOOL', 'CLASS']),
      scope_id: z.string().uuid(),
    }),
    req.body,
  );
  const { rows } = await query(
    `INSERT INTO chat_rooms(kind, scope_id) VALUES ($1,$2)
     ON CONFLICT (kind, scope_id) WHERE scope_id IS NOT NULL DO UPDATE SET kind=EXCLUDED.kind
     RETURNING *`,
    [d.kind, d.scope_id],
  );
  res.status(rows[0] ? 201 : 200).json(rows[0]);
});

/** POST /api/admin/chat/rooms/:id/members — add a member to a room */
chatAdminRouter.post('/rooms/:id/members', async (req, res) => {
  const d = validate(
    z.object({
      account_id: z.string().uuid(),
      role: z.enum(['MEMBER', 'MODERATOR']).default('MEMBER'),
    }),
    req.body,
  );
  const room = (await query(`SELECT * FROM chat_rooms WHERE id=$1`, [req.params.id])).rows[0];
  if (!room) throw notFound('CHAT_ROOM_NOT_FOUND');
  if (room.kind === 'COMMUNITY') {
    const account = (await query(`SELECT account_type FROM users WHERE id=$1`, [d.account_id])).rows[0];
    if (!account || !communityAllows(room.community_code, account.account_type)) throw badRequest('CHAT_COMMUNITY_AUDIENCE_MISMATCH');
  }
  const joinedSeq = room.next_seq;
  await query(
    `INSERT INTO chat_members(room_id, account_id, role, joined_seq) VALUES ($1,$2,$3,$4)
     ON CONFLICT (room_id, account_id) DO UPDATE SET left_at=NULL, role=$3`,
    [req.params.id, d.account_id, d.role, joinedSeq],
  );
  res.status(201).json({ ok: true });
});

/** DELETE /api/admin/chat/rooms/:id/members/:account_id — remove a member */
chatAdminRouter.delete('/rooms/:id/members/:account_id', async (req, res) => {
  await query(
    `UPDATE chat_members SET left_at=now() WHERE room_id=$1 AND account_id=$2`,
    [req.params.id, req.params.account_id],
  );
  revokeSubscription(req.params.account_id, req.params.id);
  broadcastToRoom(req.params.id, { type: 'membership.revoked', room_id: req.params.id, account_id: req.params.account_id });
  res.status(204).end();
});

/** PUT /api/admin/chat/rooms/:id/status — lock or archive a room */
chatAdminRouter.put('/rooms/:id/status', async (req, res) => {
  const d = validate(z.object({ status: z.enum(['ACTIVE', 'LOCKED', 'ARCHIVED']) }), req.body);
  const { rows } = await query(`UPDATE chat_rooms SET status=$2 WHERE id=$1 RETURNING *`, [req.params.id, d.status]);
  if (!rows[0]) throw notFound('CHAT_ROOM_NOT_FOUND');
  res.json(rows[0]);
});

/** GET /api/admin/chat/reports — pending moderation reports */
chatAdminRouter.get('/reports', async (req, res) => {
  const status = String(req.query.status || 'PENDING').trim();
  const { rows } = await query(
    `SELECT r.*, m.body_text, m.room_id, m.sender_id FROM chat_reports r
     JOIN chat_messages m ON m.id=r.message_id
     WHERE r.status=$1 ORDER BY r.created_at LIMIT 50`,
    [status],
  );
  res.json(rows);
});

/** POST /api/admin/chat/reports/:id/review */
chatAdminRouter.post('/reports/:id/review', async (req, res) => {
  const d = validate(z.object({
    action: z.enum(['HIDE', 'DISMISS']),
    reason: z.string().trim().max(1000).default(''),
  }), req.body);
  const report = (await query(`SELECT * FROM chat_reports WHERE id=$1`, [req.params.id])).rows[0];
  if (!report) throw notFound('CHAT_REPORT_NOT_FOUND');
  await tx(async (c) => {
    await c.query(`UPDATE chat_reports SET status=$2, reviewer_id=$3 WHERE id=$1`, [report.id, d.action === 'HIDE' ? 'REVIEWED' : 'DISMISSED', req.user.id]);
    if (d.action === 'HIDE') {
      const { rows: mRows } = await c.query(`UPDATE chat_messages SET status='HIDDEN' WHERE id=$1 RETURNING *`, [report.message_id]);
      if (mRows[0]) broadcastToRoom(mRows[0].room_id, { type: 'message.hidden', room_id: mRows[0].room_id, message_id: mRows[0].id, seq: mRows[0].seq, reason: 'MODERATION' });
    }
    await c.query(`INSERT INTO chat_audit(actor_id, action, target_id, reason) VALUES ($1,$2,$3,$4)`,
      [req.user.id, `REPORT_${d.action}`, report.message_id, d.reason || null]);
  });
  res.json({ ok: true });
});

export default r;
