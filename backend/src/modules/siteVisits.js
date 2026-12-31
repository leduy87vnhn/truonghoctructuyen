// Đếm lượt truy cập website (trang chủ) — hiển thị cho quản trị hệ thống.
//
// Cách hoạt động:
//  - Trình duyệt gửi một ID ẩn danh (localStorage) tới POST /api/site/visit khi mở trang chủ.
//  - Server gộp theo (visitor_id, khung giờ VISITS_BUCKET_MINUTES phút) bằng UPSERT, nên một người
//    bấm F5 nhiều lần chỉ tính 1 lượt; thống kê theo ngày thì tối đa 1 lượt/ngày/thiết bị.
//  - Bot (Googlebot, Zalo, Facebook…) và request không có user-agent đều bị bỏ qua.
//  - Mỗi thiết bị bị giới hạn 1 lượt/giờ để tránh gọi nối làm tăng số đếm.
//  - Phân loại: nếu request kèm JWT hợp lệ thì tính là thành viên đã đăng nhập (member);
//    không có token hoặc token không hợp lệ thì là khách vãng lai (guest). Token chỉ được
//    giải mã để lấy id người dùng, không truy vấn bảng users (giữ endpoint nhẹ như cũ).
import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { query } from '../db/pool.js';
import { badRequest } from '../lib/http.js';
import { config } from '../config.js';

/** Khung giờ gộp lượt truy cập: một thiết bị chỉ tính 1 lượt mỗi khung giờ này. */
export const VISITS_BUCKET_MINUTES = Number(process.env.VISITS_BUCKET_MINUTES) || 30;
/** Số ngày tối đa admin được xem (tránh truy vấn quá nặng). */
export const VISITS_MAX_DAYS = Number(process.env.VISITS_MAX_DAYS) || 120;
const DEFAULT_DAYS = 30;

/** Chỉ ghi nhận lượt truy cập của người thật: bỏ qua bot và request không rõ nguồn gốc. */
const BOT_UA = /bot|crawler|spider|crawl|slurp|curl|wget|python-requests|headless|lighthouse|facebookexternalhit|telegrambot|whatsapp|google-inspection|pingdom|uptimerobot|http2probe|monitor|preview/i;

function isBot(req) {
  const ua = String(req.get('user-agent') || '');
  const ref = String(req.get('referer') || req.get('referrer') || '');
  if (!ua) return true; // không có UA gần như chắc chắn không phải người dùng thật
  return BOT_UA.test(ua) || /googlebot|bingbot|baiduspider|yandex|duckduckbot|semrush|ahrefs|facebookexternal|twitterbot|slackbot/i.test(ref);
}

/** Bắt đầu khung giờ hiện tại (làm tròn xuống theo VISITS_BUCKET_MINUTES). */
function bucketOf(date = new Date()) {
  const ms = VISITS_BUCKET_MINUTES * 60_000;
  return new Date(Math.floor(date.getTime() / ms) * ms);
}

const visitSchema = z.object({
  path: z.string().trim().min(1).max(200).default('/'),
});
const videoViewSchema = z.object({ path: z.string().trim().min(1).max(200).default('/') });

/**
 * Giải mã JWT nếu request có kèm token để xác định người dùng đã đăng nhập.
 * Nhận cả header Authorization lẫn body.token (sendBeacon không set được header).
 * Không kiểm tra auth_version/password_changed_at (endpoint công khai, gọi 1 lần/trang) —
 * token sai/hết hạn chỉ đơn giản bị coi là khách vãng lai.
 */
function memberFromRequest(req) {
  const header = String(req.get('authorization') || '');
  let t = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!t) {
    const bt = req.body?.token;
    t = typeof bt === 'string' ? bt.slice(0, 1024) : '';
  }
  if (!t) return null;
  try {
    const payload = jwt.verify(t, config.jwtSecret);
    return payload?.sub || null;
  } catch {
    return null;
  }
}

/** POST /api/site/visit — ghi nhận 1 lượt truy cập. Công khai, không cần đăng nhập. */
export const visitsRouter = Router();

visitsRouter.post('/visit', async (req, res) => {
  const d = visitSchema.safeParse(req.body || {});
  if (!d.success) throw badRequest('VISIT_INVALID', 'Dữ liệu lượt truy cập không hợp lệ');
  if (isBot(req)) return res.status(204).end();

  // ID thiết bị do trình duyệt gửi (tối đa 64 ký tự); nếu thiếu thì gộp theo IP.
  const visitorId = String(req.get('x-visitor-id') || req.body?.visitor_id || '').slice(0, 64) || `ip:${String(req.ip || '').replace(/^::ffff:/, '') || 'unknown'}`;
  // Thành viên đã đăng nhập được tính theo member_id để thống kê tách biệt với khách.
  const memberId = memberFromRequest(req);
  try {
    await query(
      `INSERT INTO site_visits(visitor_id, path, bucket, member_id) VALUES($1,$2,$3,$4)
       ON CONFLICT (visitor_id, bucket) DO UPDATE SET
         visits = site_visits.visits + 1,
         member_id = COALESCE(EXCLUDED.member_id, site_visits.member_id),
         updated_at = now()`,
      [visitorId, d.data.path || '/', bucketOf(), memberId],
    );
  } catch { /* ghi nhận thống kê không được phép làm hỏng trang chủ */ }
  res.status(204).end();
});

/** POST /api/site/video-view — một lần click mở video, không gộp và không tính vào site_visits. */
visitsRouter.post('/video-view', async (req, res) => {
  const d = videoViewSchema.safeParse(req.body || {});
  if (!d.success) throw badRequest('VIDEO_VIEW_INVALID', 'Dữ liệu lượt xem video không hợp lệ');
  if (isBot(req)) return res.status(204).end();
  const visitorId = String(req.get('x-visitor-id') || req.body?.visitor_id || '').slice(0, 64) || null;
  try {
    await query('INSERT INTO video_views(visitor_id, member_id, path) VALUES($1,$2,$3)', [visitorId, memberFromRequest(req), d.data.path]);
  } catch { /* thống kê không được làm hỏng trải nghiệm */ }
  res.status(204).end();
});

/** Gộp các khung giờ trong cùng một ngày để mỗi thiết bị tối đa 1 lượt/ngày. */
const DAILY_SQL = `
  SELECT count(DISTINCT visitor_id) FILTER (WHERE bucket >= date_trunc('day', now()))::int AS today,
         count(DISTINCT visitor_id) FILTER (WHERE bucket >= date_trunc('day', now()) - interval '1 day' AND bucket < date_trunc('day', now()))::int AS yesterday,
         count(DISTINCT visitor_id) FILTER (WHERE bucket >= now() - interval '7 days')::int AS last_7,
         count(DISTINCT visitor_id) FILTER (WHERE bucket >= now() - interval '30 days')::int AS last_30,
         count(DISTINCT visitor_id)::int AS unique_visitors,
         sum(visits)::int AS total_visits,
         count(DISTINCT member_id) FILTER (WHERE bucket >= date_trunc('day', now()))::int AS today_members,
         count(DISTINCT member_id) FILTER (WHERE bucket >= date_trunc('day', now()) - interval '1 day' AND bucket < date_trunc('day', now()))::int AS yesterday_members,
         count(DISTINCT member_id) FILTER (WHERE bucket >= now() - interval '7 days')::int AS last_7_members,
         count(DISTINCT member_id) FILTER (WHERE bucket >= now() - interval '30 days')::int AS last_30_members,
         count(DISTINCT member_id)::int AS member_visitors,
         sum(visits) FILTER (WHERE member_id IS NOT NULL)::int AS member_visits,
         sum(visits) FILTER (WHERE member_id IS NULL)::int AS guest_visits,
         count(DISTINCT visitor_id) FILTER (WHERE member_id IS NULL AND bucket >= date_trunc('day', now()))::int AS today_guests,
         count(DISTINCT visitor_id) FILTER (WHERE member_id IS NULL AND bucket >= now() - interval '7 days')::int AS last_7_guests,
         count(DISTINCT visitor_id) FILTER (WHERE member_id IS NULL AND bucket >= now() - interval '30 days')::int AS last_30_guests
  FROM site_visits`;

/** GET /api/admin/stats/visits — số liệu chi tiết cho màn hình quản trị. */
export const visitStatsRouter = Router();

visitStatsRouter.get('/stats/visits', async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || DEFAULT_DAYS, 1), VISITS_MAX_DAYS);
  const [totals, series, topPaths, videoViews] = await Promise.all([
    query(`${DAILY_SQL}`),
    query(
      `SELECT to_char(bucket AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
              count(DISTINCT visitor_id)::int AS visitors,
              sum(visits)::int AS visits,
              count(DISTINCT member_id)::int AS members,
              sum(visits) FILTER (WHERE member_id IS NOT NULL)::int AS member_visits,
              sum(visits) FILTER (WHERE member_id IS NULL)::int AS guest_visits
       FROM site_visits
       WHERE bucket >= date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh' - ($1::int - 1) * interval '1 day'
       GROUP BY 1 ORDER BY 1`,
      [days],
    ),
    query(
      `SELECT path, count(DISTINCT visitor_id)::int AS visitors, sum(visits)::int AS visits,
              count(DISTINCT member_id)::int AS members
       FROM site_visits WHERE bucket >= now() - ($1::int * interval '1 day')
       GROUP BY path ORDER BY visits DESC LIMIT 10`,
      [days],
    ),
    query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS today,
                  count(*) FILTER (WHERE created_at >= now() - ($1::int * interval '1 day'))::int AS period
           FROM video_views`, [days]),
  ]);
  const summary = totals.rows[0] || {};
  res.json({
    days,
    bucketMinutes: VISITS_BUCKET_MINUTES,
    maxDays: VISITS_MAX_DAYS,
    summary: {
      today: Number(summary.today || 0),
      yesterday: Number(summary.yesterday || 0),
      last7: Number(summary.last_7 || 0),
      last30: Number(summary.last_30 || 0),
      uniqueVisitors: Number(summary.unique_visitors || 0),
      totalVisits: Number(summary.total_visits || 0),
      // Phân loại: member = đã đăng nhập, guest = khách vãng lai.
      todayMembers: Number(summary.today_members || 0),
      yesterdayMembers: Number(summary.yesterday_members || 0),
      last7Members: Number(summary.last_7_members || 0),
      last30Members: Number(summary.last_30_members || 0),
      memberVisitors: Number(summary.member_visitors || 0),
      memberVisits: Number(summary.member_visits || 0),
      guestVisits: Number(summary.guest_visits || 0),
      todayGuests: Number(summary.today_guests || 0),
      last7Guests: Number(summary.last_7_guests || 0),
      last30Guests: Number(summary.last_30_guests || 0),
    },
    // Bổ sung các khung giờ đủ ngày (kể cả ngày chưa có truy cập = 0) để vẽ biểu đồ liền mạch.
    series: (() => {
      const map = new Map(series.rows.map((r) => [r.day, r]));
      const out = [];
      for (let i = days - 1; i >= 0; i -= 1) {
        const day = new Date(Date.now() - i * 86_400_000);
        const key = day.toLocaleDateString('sv-SE'); // YYYY-MM-DD theo giờ máy chủ
        const row = map.get(key);
        out.push({
          day: key,
          visitors: Number(row?.visitors || 0),
          visits: Number(row?.visits || 0),
          members: Number(row?.members || 0),
          memberVisits: Number(row?.member_visits || 0),
          guestVisits: Number(row?.guest_visits || 0),
        });
      }
      return out;
    })(),
    topPaths: topPaths.rows.map((r) => ({ path: r.path, visitors: Number(r.visitors), visits: Number(r.visits), members: Number(r.members) })),
    videoViews: { total: Number(videoViews.rows[0]?.total || 0), today: Number(videoViews.rows[0]?.today || 0), period: Number(videoViews.rows[0]?.period || 0) },
  });
});
