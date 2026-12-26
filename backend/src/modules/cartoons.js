// Bài Giảng Qua Phim (mục con của Giảng dạy): danh sách tập phim theo Khối lớp → Bộ môn, trang xem phim,
// và quản trị (thêm/sửa tập, chọn nguồn phát server hoặc YouTube, tải file lên server).
// File trên server nằm trong MEDIA_DIR theo cấu trúc cartoons/lop-<khối>/<bộ-môn>/tap-<số>.<đuôi>
// và được phát qua /api/media (đã hỗ trợ tua - HTTP Range).
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { badRequest, notFound, validate } from '../lib/http.js';
import { audit } from '../lib/util.js';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { packageHls, playlistDuration, extractThumbnail, KEY_URI_PLACEHOLDER } from '../lib/hls.js';
import { MEDIA_DIR, parseVideoLink } from './siteMedia.js';
import { checkScript, normalizeScript, withStatusLine } from '../lib/cartoonScript.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Đường dẫn tương đối an toàn trong MEDIA_DIR, chỉ trong thư mục cartoons/. */
const SAFE_REL = /^cartoons\/(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*\.(mp4|webm|jpg|jpeg|png|webp|vtt)$/i;
const KIND_EXT = { video: /\.(mp4|webm)$/i, thumbnail: /\.(jpe?g|png|webp)$/i, subtitle: /\.(vtt|srt)$/i };
const KIND_COL = { video: 'video_file', thumbnail: 'thumbnail_file', subtitle: 'subtitle_file' };
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB) || 200;

/** Tên thư mục không dấu: "Tự nhiên và Xã hội" → "tu-nhien-va-xa-hoi". */
export function slugify(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'mon-hoc';
}
export const episodeDir = (grade, subjectName) => `cartoons/lop-${grade}/${slugify(subjectName)}`;
export const episodeBase = (no) => `tap-${String(no).padStart(2, '0')}`;

/* ---------- chống tải video: HLS mã hóa + link ký số gắn người xem, hết hạn sau STREAM_TTL ---------- */
const STREAM_TTL_SEC = 4 * 3600;
const sign = (epId, uid, exp) => crypto.createHmac('sha256', config.jwtSecret).update(`cartoon-stream:${epId}:${uid}:${exp}`).digest('base64url');
export function streamToken(epId, uid) {
  const exp = Math.floor(Date.now() / 1000) + STREAM_TTL_SEC;
  return `${uid}.${exp}.${sign(epId, uid, exp)}`;
}
function verifyToken(epId, token) {
  const [uid, expS, sig] = String(token || '').split('.');
  const exp = Number(expS);
  if (!uid || !sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const good = sign(epId, uid, exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
const hlsDirOf = (ep) => `${episodeDir(ep.grade_level, ep.subject_name)}/${episodeBase(ep.episode_no)}-hls`;
const hlsReady = (row) => !!(row.hls_dir && row.hls_key && fs.existsSync(path.join(abs(row.hls_dir), 'index.m3u8')));

/** Đóng gói (lại) video trên server thành HLS mã hóa; lưu khóa vào DB. */
export async function buildHls(ep) {
  const src = ep.video_file && fileInfo(ep.video_file);
  if (!src) throw badRequest('VIDEO_FILE_MISSING', 'Tập này chưa có video trên server');
  const dir = hlsDirOf(ep);
  const { key, segments } = await packageHls(abs(ep.video_file), abs(dir));
  // Thời lượng lấy theo danh sách đoạn HLS nếu admin chưa nhập.
  const dur = playlistDuration(abs(dir)) || null;
  await query(`UPDATE cartoon_episodes SET hls_dir=$2, hls_key=$3, hls_ready_at=now(), duration_sec=COALESCE(duration_sec, $4), updated_at=now() WHERE id=$1`, [ep.id, dir, key, dur]);
  return { dir, segments };
}

/** Chuyển phụ đề .srt sang WebVTT (thẻ <track> của trình duyệt chỉ đọc WebVTT). */
export function srtToVtt(text) {
  const body = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return body.startsWith('WEBVTT') ? body : `WEBVTT\n\n${body.trim()}\n`;
}

const abs = (rel) => path.join(MEDIA_DIR, ...rel.split('/'));
function fileInfo(rel) {
  if (!rel || !SAFE_REL.test(rel) || rel.includes('..')) return null;
  try {
    const st = fs.statSync(abs(rel));
    return st.isFile() ? { rel, url: `/api/media/${rel.split('/').map(encodeURIComponent).join('/')}?v=${Math.floor(st.mtimeMs / 1000)}`, size: st.size } : null;
  } catch { return null; }
}

/** Link YouTube hợp lệ → link nhúng (youtube-nocookie) và mã video. */
export function youtubeInfo(url) {
  const link = parseVideoLink(url);
  if (!link || link.kind !== 'embed' || !/youtube/.test(link.embed)) return null;
  const id = link.embed.match(/\/embed\/([\w-]+)/)?.[1];
  return id ? { embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, id, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } : null;
}

function cardOf(row) {
  const thumb = fileInfo(row.thumbnail_file);
  const yt = youtubeInfo(row.video_url);
  return {
    id: row.id, grade_level: row.grade_level, subject_id: row.subject_id, subject_name: row.subject_name,
    episode_no: row.episode_no, title: row.title, summary: row.summary, series_title: row.series_title,
    duration_sec: row.duration_sec, thumbnail_url: thumb?.url || yt?.thumb || null, status: row.status,
  };
}

/** Nguồn thực tế sẽ phát: theo lựa chọn của admin (video_source); nếu nguồn đã chọn chưa sẵn sàng
 * thì dùng nguồn còn lại. null nếu không nguồn nào phát được. */
export function activeSource(row) {
  const yt = !!youtubeInfo(row.video_url);
  const server = hlsReady(row);
  if (row.video_source === 'youtube') return yt ? 'youtube' : server ? 'server' : null;
  return server ? 'server' : yt ? 'youtube' : null;
}

/** Cách phát tập phim. Mỗi tập lưu 2 nguồn: link YouTube (video_url) và file trên server (video_file);
 * admin chọn nguồn phát (video_source). Nguồn server chỉ phát dạng HLS mã hóa
 * (không bao giờ đưa link .mp4 cho người xem). Trả về null nếu không nguồn nào phát được. */
function playbackOf(row, uid) {
  const src = activeSource(row);
  if (src === 'youtube') return { source: 'youtube', kind: 'embed', url: youtubeInfo(row.video_url).embed };
  if (src !== 'server') return null;
  const t = uid ? streamToken(row.id, uid) : '';
  return { source: 'server', kind: 'hls', url: `/api/cartoon-stream/${row.id}/index.m3u8?t=${encodeURIComponent(t)}`, subtitle_url: fileInfo(row.subtitle_file)?.url || null, poster_url: fileInfo(row.thumbnail_file)?.url || null };
}

const EP_SELECT = `SELECT e.*, s.name AS subject_name FROM cartoon_episodes e JOIN subjects s ON s.id = e.subject_id`;

/* ============================ Người dùng (đã đăng nhập) ============================ */
const r = Router();

/** Bộ môn của một khối lớp kèm số tập đã đăng, và số tập của từng khối lớp. */
r.get('/catalog', async (req, res) => {
  const d = validate(z.object({ grade: z.coerce.number().int().min(1).max(12) }), req.query);
  const subjects = (await query(
    `SELECT s.id, s.code, s.name, count(e.id)::int AS episodes
       FROM subjects s
       LEFT JOIN cartoon_episodes e ON e.subject_id = s.id AND e.grade_level = $1 AND e.status = 'PUBLISHED'
      WHERE s.status = 'ACTIVE' AND $1 = ANY(s.grade_levels)
      GROUP BY s.id ORDER BY s.sort_order, s.name`, [d.grade])).rows;
  const grades = (await query(`SELECT grade_level AS grade, count(*)::int AS episodes FROM cartoon_episodes WHERE status='PUBLISHED' GROUP BY grade_level`)).rows;
  res.json({ subjects, grades });
});

/** Các tập mới nhất (hiện nổi bật ở trang Tổng quan) và tổng số tập đã đăng. */
r.get('/featured', async (req, res) => {
  const limit = Math.min(8, Math.max(1, Number(req.query.limit) || 4));
  const { rows } = await query(`${EP_SELECT} WHERE e.status='PUBLISHED' ORDER BY e.created_at DESC, e.episode_no DESC LIMIT $1`, [limit]);
  const total = (await query(`SELECT count(*)::int n FROM cartoon_episodes WHERE status='PUBLISHED'`)).rows[0].n;
  res.json({ items: rows.map(cardOf), total });
});

/** Danh sách tập phim (đã đăng) của một bộ môn, xếp theo số tập tăng dần, có phân trang. */
r.get('/', async (req, res) => {
  const d = validate(z.object({
    grade: z.coerce.number().int().min(1).max(12),
    subjectId: z.string().uuid(),
    limit: z.coerce.number().int().min(1).max(48).default(12),
    offset: z.coerce.number().int().min(0).default(0),
    all: z.coerce.number().int().optional(), // admin: hiện cả bản nháp / tập đang ẩn
  }), req.query);
  const all = d.all === 1 && req.user.isSystemAdmin;
  const where = `WHERE e.grade_level=$1 AND e.subject_id=$2 ${all ? '' : `AND e.status='PUBLISHED'`}`;
  const total = (await query(`SELECT count(*)::int n FROM cartoon_episodes e ${where}`, [d.grade, d.subjectId])).rows[0].n;
  const { rows } = await query(`${EP_SELECT} ${where} ORDER BY e.episode_no LIMIT $3 OFFSET $4`, [d.grade, d.subjectId, d.limit, d.offset]);
  // Admin: kèm trạng thái kịch bản và tập đã có video chưa (để hiện nhãn trên ảnh bìa).
  res.json({ items: rows.map((row) => (all ? { ...cardOf(row), script_status: row.script_status, playable: !!activeSource(row) } : cardOf(row))), total });
});

/** Xem một tập: thông tin, cách phát, tập trước / tập sau. */
r.get('/:id', async (req, res) => {
  if (!ID.test(req.params.id)) throw notFound('EPISODE_NOT_FOUND');
  const row = (await query(`${EP_SELECT} WHERE e.id=$1`, [req.params.id])).rows[0];
  // Tập chưa đăng: chỉ admin xem trước được.
  if (!row || (row.status !== 'PUBLISHED' && !req.user.isSystemAdmin)) throw notFound('EPISODE_NOT_FOUND');
  const near = (await query(
    `SELECT id, episode_no, title FROM cartoon_episodes
      WHERE grade_level=$1 AND subject_id=$2 AND status='PUBLISHED' AND episode_no IN (
        (SELECT max(episode_no) FROM cartoon_episodes WHERE grade_level=$1 AND subject_id=$2 AND status='PUBLISHED' AND episode_no < $3),
        (SELECT min(episode_no) FROM cartoon_episodes WHERE grade_level=$1 AND subject_id=$2 AND status='PUBLISHED' AND episode_no > $3))`,
    [row.grade_level, row.subject_id, row.episode_no])).rows;
  res.json({
    ...cardOf(row),
    playback: playbackOf(row, req.user.id),
    prev: near.find((x) => x.episode_no < row.episode_no) || null,
    next: near.find((x) => x.episode_no > row.episode_no) || null,
  });
});

export default r;

/* ============================ Quản trị: /api/admin/cartoons ============================ */
export const cartoonsAdminRouter = Router();

function adminView(full) {
  const { hls_key: _k, script_text: _s, ...row } = full; // không gửi khóa giải mã ra ngoài; kịch bản lấy qua /:id/script
  const ytOk = !!youtubeInfo(row.video_url);
  const hls = hlsReady(full);
  const active = activeSource(full);
  return {
    ...row,
    files: { video: fileInfo(row.video_file), thumbnail: fileInfo(row.thumbnail_file), subtitle: fileInfo(row.subtitle_file) },
    youtube_ok: ytOk,
    hls_ready: hls,
    // Nguồn thực tế sẽ phát: nguồn admin chọn; nếu nguồn đó chưa sẵn sàng thì dùng nguồn còn lại.
    active_source: active,
    playable: !!active,
    folder: episodeDir(row.grade_level, row.subject_name),
  };
}
async function loadEpisode(id) {
  if (!ID.test(id)) throw notFound('EPISODE_NOT_FOUND');
  const row = (await query(`${EP_SELECT} WHERE e.id=$1`, [id])).rows[0];
  if (!row) throw notFound('EPISODE_NOT_FOUND');
  return row;
}

cartoonsAdminRouter.get('/', async (req, res) => {
  const grade = Number(req.query.grade) || null;
  const subjectId = ID.test(String(req.query.subjectId || '')) ? String(req.query.subjectId) : null;
  const { rows } = await query(
    `${EP_SELECT} WHERE ($1::int IS NULL OR e.grade_level=$1) AND ($2::uuid IS NULL OR e.subject_id=$2)
      ORDER BY e.grade_level, s.sort_order, s.name, e.episode_no`, [grade, subjectId]);
  res.json({ items: rows.map(adminView), media_dir: MEDIA_DIR, max_video_mb: MAX_VIDEO_MB });
});

cartoonsAdminRouter.get('/:id', async (req, res) => {
  res.json({ ...adminView(await loadEpisode(req.params.id)), max_video_mb: MAX_VIDEO_MB });
});

const fileField = z.string().trim().max(300).nullish().transform((v) => v || null)
  .refine((v) => v === null || (SAFE_REL.test(v) && !v.includes('..')), 'Đường dẫn file phải nằm trong thư mục cartoons/');
const episodeSchema = z.object({
  grade_level: z.coerce.number().int().min(1).max(12),
  subject_id: z.string().uuid(),
  episode_no: z.coerce.number().int().min(1).max(9999),
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().max(1000).default(''),
  series_title: z.string().trim().max(200).default(''),
  duration_sec: z.coerce.number().int().min(0).max(36000).nullish(),
  video_source: z.enum(['server', 'youtube']).default('server'), // nguồn phát admin chọn (nguồn kia dùng dự phòng)
  video_url: z.string().trim().max(500).nullish().transform((v) => v || null),
  video_file: fileField, thumbnail_file: fileField, subtitle_file: fileField,
  status: z.enum(['DRAFT', 'PUBLISHED', 'HIDDEN']).default('DRAFT'),
});
async function checkEpisode(d) {
  const subject = (await query(`SELECT id, grade_levels FROM subjects WHERE id=$1 AND status='ACTIVE'`, [d.subject_id])).rows[0];
  if (!subject || !subject.grade_levels.includes(d.grade_level)) throw badRequest('SUBJECT_GRADE_INVALID', 'Bộ môn không thuộc khối lớp đã chọn');
  if (d.video_url && !youtubeInfo(d.video_url)) throw badRequest('YOUTUBE_LINK_INVALID', 'Link YouTube không hợp lệ (dạng https://www.youtube.com/watch?v=... hoặc https://youtu.be/...)');
}
const dupError = (e) => (e?.code === '23505' ? badRequest('EPISODE_NO_TAKEN', 'Số tập này đã có trong bộ môn và khối lớp đã chọn') : e);

cartoonsAdminRouter.post('/', async (req, res) => {
  const d = validate(episodeSchema, req.body);
  await checkEpisode(d);
  const row = (await query(
    `INSERT INTO cartoon_episodes(grade_level,subject_id,episode_no,title,summary,series_title,duration_sec,video_source,video_url,video_file,thumbnail_file,subtitle_file,status,created_by,updated_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) RETURNING id`,
    [d.grade_level, d.subject_id, d.episode_no, d.title, d.summary, d.series_title, d.duration_sec ?? null, d.video_source, d.video_url,
      d.video_file, d.thumbnail_file, d.subtitle_file, d.status, req.user.id]).catch((e) => { throw dupError(e); })).rows[0];
  await audit(null, { userId: req.user.id, action: 'admin.cartoon.create', entity: 'cartoon_episode', entityId: row.id, data: d });
  res.status(201).json(adminView(await loadEpisode(row.id)));
});

cartoonsAdminRouter.patch('/:id', async (req, res) => {
  const cur = await loadEpisode(req.params.id);
  const d = validate(episodeSchema.partial(), req.body);
  const merged = { ...cur, ...d };
  await checkEpisode(merged);
  const cols = Object.keys(d).filter((k) => k in episodeSchema.shape);
  if (cols.length) {
    const sets = cols.map((k, i) => `${k}=$${i + 2}`).join(', ');
    await query(`UPDATE cartoon_episodes SET ${sets}, updated_by=$${cols.length + 2}, updated_at=now() WHERE id=$1`,
      [cur.id, ...cols.map((k) => d[k] ?? null), req.user.id]).catch((e) => { throw dupError(e); });
  }
  await audit(null, { userId: req.user.id, action: 'admin.cartoon.update', entity: 'cartoon_episode', entityId: cur.id, data: d });
  res.json(adminView(await loadEpisode(cur.id)));
});

cartoonsAdminRouter.delete('/:id', async (req, res) => {
  const cur = await loadEpisode(req.params.id);
  await query(`DELETE FROM cartoon_episodes WHERE id=$1`, [cur.id]);
  await audit(null, { userId: req.user.id, action: 'admin.cartoon.delete', entity: 'cartoon_episode', entityId: cur.id, data: { title: cur.title } });
  res.json({ ok: true }); // file trên server giữ lại; xóa tay nếu cần
});

/** Tải file của tập lên server: ?kind=video|thumbnail|subtitle. Lưu đúng cấu trúc thư mục, thay file cũ. */
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const dir = abs(req.episodeDir);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      } catch (err) { cb(err); }
    },
    // Ghi ra tên tạm trước; chỉ thay file cũ khi đã nhận đủ (và với video: đóng gói HLS thành công).
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${req.episodeBase}.upload-${Date.now()}${ext === '.srt' ? '.srt.tmp' : ext === '.jpeg' ? '.jpg' : ext}`);
    },
  }),
  limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (KIND_EXT[req.uploadKind]?.test(file.originalname || '')) cb(null, true);
    else cb(badRequest('FILE_TYPE_NOT_ALLOWED', { video: 'Chỉ nhận video .mp4 hoặc .webm', thumbnail: 'Chỉ nhận ảnh .jpg, .png hoặc .webp', subtitle: 'Chỉ nhận phụ đề .vtt hoặc .srt' }[req.uploadKind]));
  },
});
cartoonsAdminRouter.post('/:id/upload', async (req, _res, next) => {
  try {
    const kind = String(req.query.kind || '');
    if (!KIND_COL[kind]) throw badRequest('UPLOAD_KIND_INVALID', 'kind phải là video, thumbnail hoặc subtitle');
    const ep = await loadEpisode(req.params.id);
    Object.assign(req, { uploadKind: kind, episodeDir: episodeDir(ep.grade_level, ep.subject_name), episodeBase: episodeBase(ep.episode_no), episode: ep });
    next();
  } catch (e) { next(e); }
}, upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('FILE_EMPTY', 'Chưa nhận được file');
  const ep = req.episode;
  const tmpName = req.file.filename;
  let name;
  if (tmpName.endsWith('.srt.tmp')) { // .srt → .vtt
    name = `${req.episodeBase}.vtt`;
    fs.writeFileSync(path.join(req.file.destination, name), srtToVtt(fs.readFileSync(req.file.path, 'utf8')));
    fs.unlinkSync(req.file.path);
  } else {
    name = `${req.episodeBase}${path.extname(tmpName)}`;
    if (req.uploadKind === 'video') {
      // Đóng gói HLS mã hóa ngay từ file tạm; lỗi (file hỏng) thì bỏ file tạm, giữ nguyên video cũ.
      try { await buildHls({ ...ep, video_file: `${req.episodeDir}/${tmpName}` }); }
      catch (e) { fs.rmSync(req.file.path, { force: true }); throw badRequest('VIDEO_PACKAGE_FAILED', `Không xử lý được video: ${e.message}`); }
    }
    fs.renameSync(req.file.path, path.join(req.file.destination, name));
  }
  const rel = `${req.episodeDir}/${name}`;
  const old = ep[KIND_COL[req.uploadKind]];
  if (old && old !== rel && fileInfo(old)) fs.rmSync(abs(old), { force: true }); // file cũ khác đuôi / khác thư mục
  await query(`UPDATE cartoon_episodes SET ${KIND_COL[req.uploadKind]}=$2, updated_by=$3, updated_at=now() WHERE id=$1`, [ep.id, rel, req.user.id]);
  if (req.uploadKind === 'video' && !fileInfo(ep.thumbnail_file)) { // chưa có ảnh bìa: chụp từ video
    const thumb = `${req.episodeDir}/${req.episodeBase}.jpg`;
    try {
      await extractThumbnail(abs(rel), abs(thumb));
      await query(`UPDATE cartoon_episodes SET thumbnail_file=$2 WHERE id=$1`, [ep.id, thumb]);
    } catch { /* video quá ngắn / lỗi chụp: bỏ qua, admin tự tải ảnh bìa */ }
  }
  await audit(null, { userId: req.user.id, action: 'admin.cartoon.upload', entity: 'cartoon_episode', entityId: req.episode.id, data: { kind: req.uploadKind, file: rel, size: req.file.size } });
  res.status(201).json(adminView(await loadEpisode(req.episode.id)));
});

/* ---------- Kịch bản / lời thoại: admin đọc, sửa, phê duyệt ---------- */
async function scriptView(id) {
  const row = (await query(
    `SELECT e.id, e.grade_level, e.episode_no, e.title, e.script_key, e.script_text, e.script_status,
            e.script_updated_at, e.script_approved_at, s.name AS subject_name,
            uu.full_name AS script_updated_by_name, ua.full_name AS script_approved_by_name
       FROM cartoon_episodes e JOIN subjects s ON s.id = e.subject_id
       LEFT JOIN users uu ON uu.id = e.script_updated_by
       LEFT JOIN users ua ON ua.id = e.script_approved_by
      WHERE e.id = $1`, [id])).rows[0];
  if (!row) throw notFound('EPISODE_NOT_FOUND');
  return { ...row, check: checkScript(row.script_text || '') };
}

cartoonsAdminRouter.get('/:id/script', async (req, res) => {
  const ep = await loadEpisode(req.params.id);
  res.json(await scriptView(ep.id));
});

/** Lưu kịch bản. approve=true: lưu và duyệt; approve=false: lưu, trạng thái về "chờ duyệt"
 * (sửa sau khi đã duyệt thì phải duyệt lại, để video chỉ dựng từ bản đã duyệt). */
cartoonsAdminRouter.put('/:id/script', async (req, res) => {
  const ep = await loadEpisode(req.params.id);
  const d = validate(z.object({ text: z.string().max(100000), approve: z.boolean().default(false) }), req.body);
  const body = normalizeScript(d.text);
  if (!body.trim()) throw badRequest('SCRIPT_EMPTY', 'Kịch bản đang trống');
  const text = withStatusLine(body, d.approve);
  await query(
    `UPDATE cartoon_episodes SET script_text=$2, script_status=$3, script_updated_at=now(), script_updated_by=$4,
            script_approved_at=CASE WHEN $3='APPROVED' THEN now() ELSE NULL END,
            script_approved_by=CASE WHEN $3='APPROVED' THEN $4::uuid ELSE NULL END, updated_at=now()
      WHERE id=$1`, [ep.id, text, d.approve ? 'APPROVED' : 'PENDING', req.user.id]);
  await audit(null, { userId: req.user.id, action: d.approve ? 'admin.cartoon.script.approve' : 'admin.cartoon.script.update', entity: 'cartoon_episode', entityId: ep.id, data: { chars: text.length } });
  res.json(await scriptView(ep.id));
});

/** Duyệt / bỏ duyệt mà không sửa nội dung. */
cartoonsAdminRouter.post('/:id/script/approve', async (req, res) => {
  const ep = await loadEpisode(req.params.id);
  const d = validate(z.object({ approved: z.boolean() }), req.body);
  if (!ep.script_text?.trim()) throw badRequest('SCRIPT_EMPTY', 'Tập này chưa có kịch bản');
  await query(
    `UPDATE cartoon_episodes SET script_text=$2, script_status=$3,
            script_approved_at=CASE WHEN $3='APPROVED' THEN now() ELSE NULL END,
            script_approved_by=CASE WHEN $3='APPROVED' THEN $4::uuid ELSE NULL END, updated_at=now()
      WHERE id=$1`, [ep.id, withStatusLine(ep.script_text, d.approved), d.approved ? 'APPROVED' : 'PENDING', req.user.id]);
  await audit(null, { userId: req.user.id, action: d.approved ? 'admin.cartoon.script.approve' : 'admin.cartoon.script.unapprove', entity: 'cartoon_episode', entityId: ep.id, data: {} });
  res.json(await scriptView(ep.id));
});

/** Đóng gói lại HLS cho một tập (vd. sau khi chép video bằng scp). */
cartoonsAdminRouter.post('/:id/hls', async (req, res) => {
  const ep = await loadEpisode(req.params.id);
  const r = await buildHls(ep);
  await audit(null, { userId: req.user.id, action: 'admin.cartoon.hls', entity: 'cartoon_episode', entityId: ep.id, data: r });
  res.json(adminView(await loadEpisode(ep.id)));
});

/* ============================ Luồng phát: /api/cartoon-stream (xác thực bằng link ký số) ============================
 * Thẻ <video> / hls.js không gửi được header Authorization trên mọi trình duyệt (Safari phát HLS gốc),
 * nên danh sách đoạn và khóa giải mã dùng link ký số gắn người xem, hết hạn sau vài giờ. */
export const cartoonStreamRouter = Router();
async function streamEpisode(req) {
  if (!ID.test(req.params.id) || !verifyToken(req.params.id, req.query.t)) throw notFound('STREAM_LINK_EXPIRED');
  const row = (await query(`SELECT id, status, video_source, hls_dir, hls_key FROM cartoon_episodes WHERE id=$1`, [req.params.id])).rows[0];
  if (!row || !hlsReady(row)) throw notFound('EPISODE_NOT_FOUND');
  if (row.status !== 'PUBLISHED') { // tập chưa đăng: chỉ admin (chủ link ký số) xem trước
    const uid = String(req.query.t).split('.')[0];
    const u = ID.test(uid) && (await query(`SELECT is_system_admin FROM users WHERE id=$1`, [uid])).rows[0];
    if (!u?.is_system_admin) throw notFound('EPISODE_NOT_FOUND');
  }
  return row;
}
cartoonStreamRouter.get('/:id/index.m3u8', async (req, res) => {
  const row = await streamEpisode(req);
  const t = encodeURIComponent(String(req.query.t));
  const base = `/api/media/${row.hls_dir.split('/').map(encodeURIComponent).join('/')}`;
  const text = fs.readFileSync(path.join(abs(row.hls_dir), 'index.m3u8'), 'utf8')
    .replace(`URI="${KEY_URI_PLACEHOLDER}"`, `URI="/api/cartoon-stream/${row.id}/key?t=${t}"`)
    .replace(/^(seg\d+\.ts)$/gm, `${base}/$1`);
  res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'private, no-store' });
  res.send(text);
});
cartoonStreamRouter.get('/:id/key', async (req, res) => {
  const row = await streamEpisode(req);
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store' });
  res.send(Buffer.from(row.hls_key));
});
