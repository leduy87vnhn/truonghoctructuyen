import { useEffect, useState } from 'react';
import { ExternalLink, PlayCircle, X } from 'lucide-react';
import { api } from '../api.js';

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

/** Cửa sổ phát video: file .mp4 → thẻ video; YouTube/Drive/Vimeo → iframe. */
export function IntroVideoPlayer({ video, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="intro-video-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={video.title}>
      <div className="intro-video-box" onClick={(e) => e.stopPropagation()}>
        <div className="intro-video-head">
          <b className="truncate">{video.title}</b>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Đóng"><X size={18} /></button>
        </div>
        <div className="intro-video-frame">
          {video.kind === 'video'
            ? <video src={video.url} controls autoPlay playsInline preload="metadata" />
            : <iframe src={video.embed} title={video.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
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
  const play = () => (video.kind === 'external' ? window.open(video.url, '_blank', 'noopener') : setOpen(true));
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
