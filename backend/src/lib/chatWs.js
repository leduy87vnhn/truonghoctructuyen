// F10 Chat WebSocket handler — single-instance MVP (no Redis pub/sub required)
import { EventEmitter } from 'node:events';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/pool.js';

export const chatBus = new EventEmitter();
chatBus.setMaxListeners(0);

/** Map: roomId -> Set<ws> of live subscriptions */
const roomSubs = new Map();

function subAdd(roomId, ws) {
  if (!roomSubs.has(roomId)) roomSubs.set(roomId, new Set());
  roomSubs.get(roomId).add(ws);
}

function subRemove(roomId, ws) {
  roomSubs.get(roomId)?.delete(ws);
}

function sendJson(ws, obj) {
  if (ws.readyState === 1 /* OPEN */) ws.send(JSON.stringify(obj));
}

/** Broadcast an event to all subscribers of a room except the sender (optional). */
export function broadcastToRoom(roomId, event, excludeWs = null) {
  for (const ws of roomSubs.get(roomId) ?? []) {
    if (ws !== excludeWs) sendJson(ws, event);
  }
}

/** Revoke membership: close socket and notify subscriber. */
export function revokeSubscription(accountId, roomId) {
  chatBus.emit(`revoke:${accountId}:${roomId}`);
}

/** Called once per HTTP upgrade. `wss` is a `ws.WebSocketServer` in noServer mode. */
export function handleUpgrade(wss, request, socket, head) {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
}

/** Attach connection lifecycle to a wss instance. */
export function attachWss(wss) {
  wss.on('connection', async (ws, req) => {
    // ── Auth ──────────────────────────────────────────────────────────────────
    let accountId;
    try {
      const url = new URL(req.url, 'http://localhost');
      const token = url.searchParams.get('token')
        ?? (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!token) throw new Error('NO_TOKEN');
      const payload = jwt.verify(token, config.jwtSecret);
      const { rows } = await query(
        `SELECT id, account_type, status, auth_version FROM users WHERE id=$1`,
        [payload.sub],
      );
      const u = rows[0];
      if (!u || u.status !== 'active') throw new Error('INVALID_USER');
      if (Number(payload.av ?? 1) !== Number(u.auth_version ?? 1)) throw new Error('SESSION_REVOKED');
      accountId = u.id;
    } catch (err) {
      sendJson(ws, { type: 'error', code: 'AUTH_FAILED', message: err.message });
      ws.close(4001, 'AUTH_FAILED');
      return;
    }

    const subscribedRooms = new Set();
    let alive = true;

    ws.on('close', () => {
      alive = false;
      for (const rid of subscribedRooms) subRemove(rid, ws);
    });

    ws.on('error', () => ws.close());

    ws.on('message', async (data) => {
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (!alive) return;

      // ── Subscribe ───────────────────────────────────────────────────────────
      if (msg.type === 'subscribe') {
        const roomId = String(msg.room_id ?? '');
        if (!roomId) return;
        // Verify membership
        const { rows } = await query(
          `SELECT joined_seq FROM chat_members WHERE room_id=$1 AND account_id=$2 AND left_at IS NULL`,
          [roomId, accountId],
        );
        if (!rows[0]) {
          sendJson(ws, { type: 'error', code: 'NOT_A_MEMBER', room_id: roomId });
          return;
        }
        subscribedRooms.add(roomId);
        subAdd(roomId, ws);
        // Handle revoke events for this account/room
        const revokeKey = `revoke:${accountId}:${roomId}`;
        const revokeHandler = () => {
          sendJson(ws, { type: 'membership.revoked', room_id: roomId });
          subscribedRooms.delete(roomId);
          subRemove(roomId, ws);
          chatBus.off(revokeKey, revokeHandler);
        };
        chatBus.once(revokeKey, revokeHandler);
        sendJson(ws, { type: 'subscribed', room_id: roomId, joined_seq: rows[0].joined_seq });
        return;
      }

      // ── Unsubscribe ─────────────────────────────────────────────────────────
      if (msg.type === 'unsubscribe') {
        const roomId = String(msg.room_id ?? '');
        subscribedRooms.delete(roomId);
        subRemove(roomId, ws);
        return;
      }

      // ── Ping ────────────────────────────────────────────────────────────────
      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong' });
        return;
      }
    });
  });
}
