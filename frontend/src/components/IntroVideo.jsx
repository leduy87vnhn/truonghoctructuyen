import { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, PlayCircle, X } from 'lucide-react';
import { api } from '../api.js';
import { trackVideoView } from '../trackVisit.js';

// Video giới thiệu do quản trị cấu hình (file trên server hoặc link ngoài). Tải một lần cho cả phiên.
let cache = null;
let pending = null;
const listeners = new Set();
export function refreshIntroVideo() {
  pending = api.get('/site/intro-video').then((r) => { cache = r.video || null; listeners.forEach((fn) => fn(cache)); return cache; }).catch(() => null);
  return pending;
}
export function useIntroVideo() {
  const [video, setVideo] = useState(cache);
  useEffect(() => {
    listeners.add(setVideo);
    if (cache === null && !pending) refreshIntroVideo();
    return () => { listeners.delete(setVideo); };
  }, []);
  return video;
}

/** URL nhúng được cho iframe; null nếu link không nhúng được (không phải YouTube/Drive/Vimeo). */
function embeddable(url) {
  try {
    const u = new URL(String(url || ''));
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1];
      return v ? `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&rel=0` : null;
    }
    if (host === 'youtu.be') return `https://www.youtube-nocookie.com/embed${u.pathname}?autoplay=1&rel=0`;
    if (host === 'drive.google.com') {
      const v = u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || u.searchParams.get('id');
      return v ? `https://drive.google.com/file/d/${v}/preview` : null;
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const v = u.pathname.match(/(\d{5,})/)?.[1];
      return v ? `https://player.vimeo.com/video/${v}?autoplay=1` : null;
    }
    return null;
  } catch { return null; }
}

/**
 * Cửa sổ phát video.
 * - kind 'video' (file .mp4/.webm trên server hoặc link file trực tiếp) → thẻ <video>, kèm thông báo
 *   khi trình duyệt không tải được (mất mạng, server chặn, file lỗi) để không còn "màn hình đen".
 * - kind 'embed' (YouTube/Drive/Vimeo) → iframe.
 */
export function IntroVideoPlayer({ video, onClose }) {
  const [failed, setFailed] = useState(false);
  // Nguồn ưu tiên cao hơn lỗi (backend đã báo fallback_from) hoặc trình duyệt phát lỗi giữa chừng
  // → tự chuyển sang nguồn ưu tiên thấp hơn kế tiếp trong danh sách dự phòng.
  const [queue, setQueue] = useState(() => {
    const rest = Array.isArray(video.fallbacks) ? video.fallbacks : [];
    return (video.fallback_from || failed) ? [{ ...video, ...rest.shift() }, ...rest] : [];
  });
  const current = queue[0] || video;
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const src = current.kind === 'video' ? current.url : embeddable(current.url);
  const isVideo = current.kind === 'video' || (current.kind === 'link' && /\.(mp4|webm)(\?|$)/i.test(String(current.url || '')));
  const play = isVideo ? String(current.url || '') : null;
  const tryNext = () => setQueue((q) => {
    if (q.length > 1) { setFailed(false); return q.slice(1); }
    setFailed(true);
    return q;
  });
  return (
    <div className="intro-video-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={video.title}>
      <div className="intro-video-box" onClick={(e) => e.stopPropagation()}>
        <div className="intro-video-head">
          <b className="truncate">{video.title}</b>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Đóng"><X size={18} /></button>
        </div>
        <div className="intro-video-frame">
          {play && !failed && <video
            key={play}
            src={play}
            controls
            autoPlay
            playsInline
            preload="metadata"
            onLoadedData={() => setFailed(false)}
            onError={tryNext}
          />}
          {!play && src && <iframe key={src} src={src} title={video.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={tryNext} />}
          {failed && queue.length === 0 && (
            <div className="intro-video-fallback stack-sm">
              <AlertTriangle size={28} />
              <b>Không tải được video</b>
              <span className="xs muted">Có thể do mất kết nối, file video chưa được tải lên hết, hoặc máy chủ/chrome đang chặn phát. Bạn thử lại hoặc mở video ở tab mới.</span>
              <div className="row-wrap">
                <button type="button" className="btn btn-soft btn-sm" onClick={() => { setFailed(false); if (queue.length) setQueue((q) => q.slice(1)); }}>Thử lại</button>
                <a className="btn btn-soft btn-sm" href={video.kind === 'video' ? video.url : video.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Mở tab mới</a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Nút "Xem video giới thiệu". Ẩn khi quản trị chưa cấu hình video.
 * variant: 'hero' (trên nền gradient trang tổng quan), 'card' (khối nổi bật), 'link' (dòng chữ nhỏ).
 */
export default function IntroVideoButton({ variant = 'card', label = 'Xem video giới thiệu', sub = 'Khoảng 2 phút: ra đề, chấm bài bằng AI, sổ điểm, kết nối phụ huynh' }) {
  const video = useIntroVideo();
  const [open, setOpen] = useState(false);
  if (!video) return null;
  const play = () => { trackVideoView(); return video.kind === 'external' ? window.open(video.url, '_blank', 'noopener') : setOpen(true); };
  return (
    <>
      {variant === 'link' ? (
        <button type="button" className="intro-video-link" onClick={play}><PlayCircle size={16} /> {label}</button>
      ) : (
        <button type="button" className={`intro-video-btn ${variant === 'hero' ? 'on-hero' : variant}`} onClick={play} title={label}>
          <span className="intro-video-ic"><PlayCircle size={variant === 'hero' ? 26 : 30} /></span>
          <span className="intro-video-txt">
            <b>{label} {video.kind === 'external' && <ExternalLink size={13} />}</b>
            {sub && <span className="xs">{sub}</span>}
          </span>
        </button>
      )}
      {open && <IntroVideoPlayer video={video} onClose={() => setOpen(false)} />}
    </>
  );
}
