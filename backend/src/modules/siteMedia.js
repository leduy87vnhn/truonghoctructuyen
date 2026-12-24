// Video giới thiệu website: quản trị cấu hình theo thứ tự ƯU TIÊN của nhiều nguồn
// (file trên server, link ngoài YouTube/Drive/Vimeo/.mp4). Khi hiển thị, nguồn nào
// lỗi (file không còn trên server, link không hợp lệ…) sẽ tự chuyển sang nguồn
// ưu tiên thấp hơn tiếp theo; cả chuỗi nguồn lỗi thì coi như không hiển thị.
// Cấu hình lưu theo phiên bản trong system_config_versions (config_key = 'site.intro_video').
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import express, { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query, tx } from '../db/pool.js';
import { badRequest, validate } from '../lib/http.js';
import { audit } from '../lib/util.js';

const CONFIG_KEY = 'site.intro_video';
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** Thư mục video trên server, nằm NGOÀI repo để deploy (git pull, build) không đụng tới.
 * Mặc định: <thư mục chứa repo>/media, vd. /home/ubuntu/truonghoctructuyen/media trên production. */
export const MEDIA_DIR = path.resolve(BACKEND_DIR, process.env.MEDIA_DIR || '../../media');
const VIDEO_EXT = /\.(mp4|webm)$/i;
const SAFE_NAME = /^[\w.-]+\.(mp4|webm)$/i;
const DEFAULT_FILE = 'intro.mp4';
const MAX_SOURCES = 4;

/** Phục vụ file video (hỗ trợ tua - HTTP Range). Gắn ở /api/media để nginx proxy sẵn có. */
export const mediaStatic = Router();
// Phim hoạt hình chỉ phát dạng HLS mã hóa: chặn truy cập trực tiếp file video gốc, danh sách đoạn, khóa.
mediaStatic.use('/cartoons', (req, res, next) => (/\.(mp4|webm|mov|m3u8|key|keyinfo)$/i.test(req.path) || /\.tmp-/.test(req.path)
  ? res.status(404).json({ code: 'NOT_FOUND', message: 'Not found' }) : next()));
mediaStatic.use(express.static(MEDIA_DIR, {
  index: false,
  dotfiles: 'ignore',
  maxAge: '1d',
  acceptRanges: true,
  // Video nặng: bật 206 + Content-Length để trình duyệt/mobile phát và tua được
  setHeaders: (res, filePath) => {
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    if (path.extname(filePath).toLowerCase() === '.webm') res.type('video/webm');
    if (path.extname(filePath).toLowerCase() === '.ts') res.type('video/mp2t');
  },
}));
mediaStatic.use((_req, res) => res.status(404).json({ code: 'NOT_FOUND', message: 'Not found' }));

/** Tên file an toàn, giữ gốc tiếng Việt/ASCII, chống path traversal và ghi đè file khác. */
function safeVideoName(original) {
  let name = String(original || '');
  try {
    const fixed = Buffer.from(name, 'latin1').toString('utf8'); // multer đọc theo latin1
    // multer đọc tên file theo latin1 → đổi lại UTF-8 cho tên tiếng Việt; '?': ký tự không phải mã hợp lệ
    if (!fixed.includes('?')) name = fixed;
  } catch { /* giữ nguyên */ }
  const ext = (path.extname(name).toLowerCase().match(VIDEO_EXT) || ['.mp4'])[0];
  const base = path.basename(name, path.extname(name)).normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video';
  const candidate = `${base}${ext}`;
  if (!SAFE_NAME.test(candidate)) return `${base.replace(/[^\w.-]/g, '-')}${ext}`;
  let out = candidate;
  for (let i = 2; fs.existsSync(path.join(MEDIA_DIR, out)); i += 1) out = `${base}-${i}${ext}`;
  return out;
}

const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB) || 200;
const VIDEO_MIME = ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'];

/** Nhận video từ máy quản trị, ghi thẳng vào MEDIA_DIR. Nạp dần ra đĩa, không giữ trong RAM. */
const uploadVideo = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
        cb(null, MEDIA_DIR);
      } catch (err) { cb(err); }
    },
    filename: (_req, file, cb) => cb(null, safeVideoName(file.originalname)),
  }),
  limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (VIDEO_EXT.test(safeVideoName(file.originalname)) || VIDEO_MIME.includes(file.mimetype)) cb(null, true);
    else cb(badRequest('VIDEO_TYPE_NOT_ALLOWED', 'Chỉ nhận file video .mp4 hoặc .webm'));
  },
});

function listVideos() {
  try {
    return fs.readdirSync(MEDIA_DIR, { withFileTypes: true })
      .filter((d) => d.isFile() && VIDEO_EXT.test(d.name) && SAFE_NAME.test(d.name))
      .map((d) => {
        const st = fs.statSync(path.join(MEDIA_DIR, d.name));
        return { name: d.name, size: st.size, modified_at: st.mtime.toISOString() };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** Nhận dạng link ngoài → cách nhúng: video (thẻ <video>), embed (iframe) hoặc external (mở tab mới). */
export function parseVideoLink(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const id = (v) => (/^[\w-]{6,64}$/.test(v || '') ? v : null);
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = id(u.searchParams.get('v')) || id(u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1]);
    if (v) return { kind: 'embed', url: u.href, embed: `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&rel=0` };
  }
  if (host === 'youtu.be') {
    const v = id(u.pathname.slice(1));
    if (v) return { kind: 'embed', url: u.href, embed: `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&rel=0` };
  }
  if (host === 'drive.google.com') {
    const v = id(u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || u.searchParams.get('id'));
    if (v) return { kind: 'embed', url: u.href, embed: `https://drive.google.com/file/d/${v}/preview` };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const v = u.pathname.match(/(\d{5,})/)?.[1];
    if (v) return { kind: 'embed', url: u.href, embed: `https://player.vimeo.com/video/${v}?autoplay=1` };
  }
  if (VIDEO_EXT.test(u.pathname)) return { kind: 'video', url: u.href };
  return { kind: 'external', url: u.href };
}

/** Chuẩn hóa 1 nguồn cấu hình → định dạng lưu/hiển thị thống nhất (source, file, url, title). */
function normalizeSource(s) {
  return { source: s?.source, file: s?.file || '', url: s?.url || '', title: s?.title || '' };
}

/** Chuỗi nguồn đang lưu (mới: ưu tiên; cũ: 1 lựa chọn → thành chuỗi 1 phần tử). */
function sourcesOf(cfg) {
  if (Array.isArray(cfg.sources) && cfg.sources.length) return cfg.sources.map(normalizeSource);
  if (!cfg.sources && cfg.source !== 'off') return [normalizeSource(cfg)];
  return [];
}

/** Nguồn fallback khi chưa từng lưu cấu hình: file intro.mp4 trên server nếu có. */
function defaultSources() {
  const file = listVideos().some((f) => f.name === DEFAULT_FILE) ? DEFAULT_FILE : '';
  return file ? [{ source: 'server', file, url: '', title: '' }] : [];
}

async function readConfig() {
  const { rows } = await query(`SELECT version, value, activated_at FROM system_config_versions WHERE config_key=$1 AND status='active'`, [CONFIG_KEY]);
  if (!rows[0]) return { sources: defaultSources(), title: '', version: 0 };
  return { ...rows[0].value, version: rows[0].version, activated_at: rows[0].activated_at };
}

/** Duyệt các nguồn theo thứ tự ưu tiên, trả về danh sách video phát được (nguồn lỗi bị bỏ qua). */
async function resolveVideoChain() {
  const cfg = await readConfig();
  const sources = sourcesOf(cfg);
  if (!sources.length || sources[0]?.source === 'off') return [];
  const chain = [];
  for (const s of sources) {
    if (s.source === 'link') {
      const link = parseVideoLink(s.url);
      if (link) chain.push({ source: 'link', ...link });
    } else if (s.source === 'server') {
      const file = SAFE_NAME.test(s.file || '') ? s.file : DEFAULT_FILE;
      if (fs.existsSync(path.join(MEDIA_DIR, file))) {
        const st = fs.statSync(path.join(MEDIA_DIR, file));
        // ?v= đổi khi thay file để trình duyệt không giữ bản cũ
        chain.push({ source: 'server', kind: 'video', url: `/api/media/${encodeURIComponent(file)}?v=${Math.floor(st.mtimeMs / 1000)}` });
      }
    }
  }
  return chain;
}

/**
 * Video đang hiển thị cho người dùng: nguồn ưu tiên cao nhất phát được;
 * nguồn lỗi (file không còn, link không hợp lệ…) tự sang nguồn kế tiếp.
 * Trả null khi tắt, chưa cấu hình, hoặc mọi nguồn đều lỗi.
 * kèm `fallback_from`: đánh dấu đã chuyển từ nguồn ưu tiên cao hơn;
 * kèm `fallbacks`: các nguồn dự phòng còn lại — khi trình duyệt phát lỗi thì tự chuyển tiếp.
 */
export async function resolveIntroVideo() {
  const chain = await resolveVideoChain();
  if (!chain.length) return null;
  const cfg = await readConfig();
  const title = cfg.title || 'Video giới thiệu Teacher Assistant';
  return { title, ...chain[0], ...(chain.length > 1 ? { fallback_from: true, fallbacks: chain.slice(1) } : {}) };
}

/** Công khai (trang chủ, đăng nhập, đăng ký cũng cần): /api/site/intro-video */
const DOWNLOAD_TTL_SEC = 10 * 60;
function signDownload(name, exp) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`video-download:${name}:${exp}`).digest('base64url');
}
export const siteRouter = Router();
/** Tải video bằng link ký số do admin xin (xem POST /api/admin/intro-video/files/:name/link). */
siteRouter.get('/video-download/:name', (req, res) => {
  const name = String(req.params.name || '');
  const exp = Number(req.query.exp);
  const sig = String(req.query.sig || '');
  const good = Number.isFinite(exp) && SAFE_NAME.test(name) ? signDownload(name, exp) : '';
  const ok = good && sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
  if (!ok || exp < Date.now() / 1000) return res.status(403).json({ code: 'DOWNLOAD_LINK_EXPIRED', message: 'Link tải đã hết hạn, hãy bấm tải lại' });
  if (!listVideos().some((f) => f.name === name)) return res.status(404).json({ code: 'VIDEO_FILE_NOT_FOUND', message: 'Không tìm thấy file video trên server' });
  res.set('Cache-Control', 'private, no-store');
  res.download(path.join(MEDIA_DIR, name), name);
});
siteRouter.get('/intro-video', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ video: await resolveIntroVideo() });
});

/** Quản trị: /api/admin/intro-video */
export const introVideoAdminRouter = Router();
introVideoAdminRouter.get('/', async (_req, res) => {
  res.json({ config: await readConfig(), files: listVideos(), media_dir: MEDIA_DIR, current: await resolveIntroVideo(), max_video_mb: MAX_VIDEO_MB });
});
/** Tải video lên thư mục video của server (không cần scp). Trả về danh sách file mới nhất. */
introVideoAdminRouter.post('/upload', uploadVideo.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('VIDEO_EMPTY', 'Chưa nhận được file video');
  await audit(undefined, { userId: req.user.id, action: 'admin.intro_video.upload', entity: 'system_config', data: { file: req.file.filename, size: req.file.size } });
  res.status(201).json({ file: req.file.filename, size: req.file.size, files: listVideos() });
});
function assertVideoFile(name) {
  if (!SAFE_NAME.test(name) || !listVideos().some((f) => f.name === name)) throw badRequest('VIDEO_FILE_NOT_FOUND', 'Không tìm thấy file video trên server');
}
/** Admin tải file video trên server về máy (dùng được khi gọi kèm header Authorization). */
introVideoAdminRouter.get('/files/:name', (req, res) => {
  const name = String(req.params.name || '');
  assertVideoFile(name);
  res.download(path.join(MEDIA_DIR, name), name);
});
/** Cấp link tải ký số, hạn ngắn, để trình duyệt tự tải file lớn (có thanh tiến trình, chạy được trên Safari iPhone),
 * không phải nạp cả video vào bộ nhớ trang bằng fetch. */
introVideoAdminRouter.post('/files/:name/link', (req, res) => {
  const name = String(req.params.name || '');
  assertVideoFile(name);
  const exp = Math.floor(Date.now() / 1000) + DOWNLOAD_TTL_SEC;
  res.json({ url: `/api/site/video-download/${encodeURIComponent(name)}?exp=${exp}&sig=${signDownload(name, exp)}`, expires_at: new Date(exp * 1000).toISOString() });
});
introVideoAdminRouter.put('/', async (req, res) => {
  const d = validate(z.object({
    sources: z.array(z.object({
      source: z.enum(['server', 'link']),
      file: z.string().trim().max(200).optional().default(''),
      url: z.string().trim().max(1000).optional().default(''),
    })).max(MAX_SOURCES),
    title: z.string().trim().max(200).optional().default(''),
  }), req.body);
  if (d.sources.some((s) => !s.source)) throw badRequest('VIDEO_SOURCE_MISSING', 'Còn dòng nguồn chưa chọn loại');
  if (d.sources.some((s) => s.source === 'server' && !s.file)) throw badRequest('VIDEO_FILE_MISSING', 'Có dòng nguồn "video trên server" chưa chọn file');
  if (d.sources.some((s) => s.source === 'server' && !listVideos().some((f) => f.name === s.file))) throw badRequest('VIDEO_FILE_NOT_FOUND', 'Có file video trên server không còn tồn tại');
  if (d.sources.some((s) => s.source === 'link' && !parseVideoLink(s.url))) throw badRequest('VIDEO_LINK_INVALID', 'Link video phải là địa chỉ https hợp lệ');
  const value = { sources: d.sources, title: d.title };
  await tx(async (c) => {
    const cur = await c.query(`SELECT COALESCE(max(version),0) AS v FROM system_config_versions WHERE config_key=$1`, [CONFIG_KEY]);
    await c.query(`UPDATE system_config_versions SET status='superseded' WHERE config_key=$1 AND status='active'`, [CONFIG_KEY]);
    await c.query(
      `INSERT INTO system_config_versions(config_key,version,value,status,created_by,activated_by,activated_at,reason)
       VALUES($1,$2,$3,'active',$4,$4,now(),$5)`,
      [CONFIG_KEY, Number(cur.rows[0].v) + 1, JSON.stringify(value), req.user.id, 'Cập nhật video giới thiệu'],
    );
    await audit(c, { userId: req.user.id, action: 'admin.intro_video.update', entity: 'system_config', data: value });
  });
  res.json({ config: await readConfig(), current: await resolveIntroVideo() });
});