import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clapperboard, FileText, Maximize, Pencil, PlayCircle, Plus } from 'lucide-react';
import { Empty, ErrorBox, PageHead, Spinner, Tabs, useApi } from '../ui.jsx';
import { useAuth } from '../auth.jsx';
import CartoonEpisodeEditor, { blankEpisode } from '../components/CartoonEpisodeEditor.jsx';
import CartoonScriptEditor, { SCRIPT_STATUS } from '../components/CartoonScriptEditor.jsx';

// Bài Giảng Qua Phim (mục con của Giảng dạy): Khối lớp → Bộ môn → danh sách tập phim (ảnh bìa + chú thích).
// Web: 4 tập một hàng, mobile: 2 tập một hàng (grid-2 grid-4). Xếp theo số tập tăng dần, có phân trang.
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
const PAGE = 12;

export const fmtDuration = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

const STATUS_LABEL = { DRAFT: 'Bản nháp', HIDDEN: 'Đang ẩn' };

function EpisodeCard({ ep, onEdit, onScript }) {
  return (
    <Link to={`/cartoons/${ep.id}`} className="card clickable cartoon-card" style={{ color: 'var(--text)' }}>
      <div className="cartoon-thumb">
        {ep.thumbnail_url ? <img src={ep.thumbnail_url} alt={`Tập ${ep.episode_no}: ${ep.title}`} loading="lazy" /> : <div className="cartoon-thumb-empty"><Clapperboard size={36} /></div>}
        <span className="cartoon-ep">Tập {ep.episode_no}</span>
        {ep.duration_sec ? <span className="cartoon-dur">{fmtDuration(ep.duration_sec)}</span> : null}
        <PlayCircle className="cartoon-play" size={44} />
        <div className="cartoon-badges">
          {STATUS_LABEL[ep.status] && <span className="cartoon-status">{STATUS_LABEL[ep.status]}</span>}
          {onEdit && ep.playable === false && <span className="cartoon-status warn">Chưa có video</span>}
          {onEdit && ep.script_status && <span className={`cartoon-status ${SCRIPT_STATUS[ep.script_status]?.cls || ''}`}>{SCRIPT_STATUS[ep.script_status]?.label}</span>}
        </div>
        {onEdit && (
          <div className="cartoon-admin-btns">
            <button type="button" className="cartoon-edit-btn" title="Kịch bản / lời thoại: đọc, sửa, duyệt" aria-label="Kịch bản"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onScript(ep); }}>
              <FileText size={15} />
            </button>
            <button type="button" className="cartoon-edit-btn" title="Sửa tập phim / link video" aria-label="Sửa tập phim"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit(ep); }}>
              <Pencil size={15} />
            </button>
          </div>
        )}
      </div>
      <div className="stack-sm cartoon-body">
        <b className="cartoon-title">{ep.title}</b>
        {ep.summary && <span className="small muted cartoon-summary">{ep.summary}</span>}
      </div>
    </Link>
  );
}

export default function CartoonLessons() {
  const [sp, setSp] = useSearchParams();
  const grade = Number(sp.get('lop')) || 1;
  const subjectId = sp.get('mon') || '';
  const page = Math.max(0, (Number(sp.get('trang')) || 1) - 1);
  const set = (patch) => setSp((prev) => {
    const n = new URLSearchParams(prev);
    Object.entries(patch).forEach(([k, v]) => (v === null || v === '' ? n.delete(k) : n.set(k, String(v))));
    return n;
  }, { replace: true });

  const catalog = useApi(`/cartoons/catalog?grade=${grade}`, [grade]);
  const subjects = catalog.data?.subjects || [];
  useEffect(() => {
    if (!catalog.data) return;
    if (!subjects.length) { if (subjectId) set({ mon: null }); return; }
    if (!subjects.some((s) => s.id === subjectId)) {
      const first = subjects.find((s) => s.episodes > 0) || subjects[0];
      set({ mon: first.id, trang: null });
    }
  }, [catalog.data, subjectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const { isAdmin } = useAuth();
  const [editor, setEditor] = useState(null); // { id } sửa | { initial } thêm mới
  const [script, setScript] = useState(null); // tập đang mở kịch bản
  // Admin thấy cả tập nháp / đang ẩn (có nhãn) để sửa ngay tại đây.
  const list = useApi(subjectId ? `/cartoons?grade=${grade}&subjectId=${subjectId}&limit=${PAGE}&offset=${page * PAGE}${isAdmin ? '&all=1' : ''}` : null, [grade, subjectId, page, isAdmin]);
  const total = list.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const gradeCount = Object.fromEntries((catalog.data?.grades || []).map((g) => [g.grade, g.episodes]));
  const subject = subjects.find((s) => s.id === subjectId);

  return (
    <div className="stack">
      <PageHead title="Bài Giảng Qua Phim" sub="Học qua những tập phim hoạt hình ngắn, sinh động theo chương trình GDPT 2018."
        actions={isAdmin && subjectId ? (
          <button className="btn btn-primary" onClick={() => setEditor({ initial: blankEpisode(grade, subjectId, { status: 'PUBLISHED' }) })}>
            <Plus size={16} /> Thêm tập
          </button>
        ) : null} />
      <div className="card stack-sm">
        <b>Khối lớp</b>
        <Tabs tabs={GRADES.map((x) => ({ key: x, label: `Lớp ${x}`, badge: gradeCount[x] || undefined }))} value={grade} onChange={(g) => set({ lop: g, mon: null, trang: null })} />
        <b>Bộ môn</b>
        {catalog.loading ? <Spinner small /> : catalog.error ? <ErrorBox error={catalog.error} onRetry={catalog.reload} />
          : <Tabs tabs={subjects.map((x) => ({ key: x.id, label: x.name, badge: x.episodes || undefined }))} value={subjectId} onChange={(id) => set({ mon: id, trang: null })} />}
      </div>
      {!subjectId ? <Empty title="Khối lớp này chưa có môn học phù hợp" />
        : list.loading ? <div className="center"><Spinner /></div>
        : list.error ? <ErrorBox error={list.error} onRetry={list.reload} />
        : !total ? <Empty icon={Clapperboard} title={`${subject?.name || 'Bộ môn này'} lớp ${grade} chưa có tập phim nào`} desc="Các tập phim mới sẽ được cập nhật dần." />
        : (
          <>
            <div className="grid-2 grid-4">
              {list.data.items.map((ep) => <EpisodeCard key={ep.id} ep={ep} onEdit={isAdmin ? (x) => setEditor({ id: x.id }) : null}
                onScript={(x) => setScript(x)} />)}
            </div>
            {pages > 1 && (
              <div className="row" style={{ justifyContent: 'center' }}>
                <button className="btn btn-sm" disabled={page === 0} onClick={() => set({ trang: page })}>‹ Trước</button>
                <span className="small">Trang {page + 1}/{pages}</span>
                <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => set({ trang: page + 2 })}>Sau ›</button>
              </div>
            )}
          </>
        )}
      {editor && (
        <CartoonEpisodeEditor episodeId={editor.id} initial={editor.initial} suggestNo={!editor.id}
          onClose={() => setEditor(null)}
          onSaved={() => { setEditor(null); list.reload(); catalog.reload(); }} />
      )}
      {script && (
        <CartoonScriptEditor episodeId={script.id} title={`Tập ${script.episode_no}: ${script.title}`}
          onClose={() => setScript(null)} onChanged={() => list.reload()} />
      )}
    </div>
  );
}

/** Đưa vùng xem video ra toàn màn hình (Fullscreen API; iOS Safari không hỗ trợ <video> nên dùng iframe wrapper). */
function useFullscreen(containerRef, videoRef) {
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFs(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);
  const toggle = () => {
    const el = containerRef.current;
    if (!el) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
      return;
    }
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) {
      // Không hỗ trợ fullscreen: xoay ngang video như một cách xem to trên mobile.
      videoRef?.current?.play?.();
      return;
    }
    req.call(el).catch(() => {});
  };
  return { isFs, toggle };
}

/** Phát HLS mã hóa (hls.js; Safari dùng HLS gốc). Ẩn nút tải, chặn menu chuột phải. */
function HlsVideo({ src, poster, subtitle }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return undefined;
    let hls;
    let alive = true;
    setFailed(false);
    import('hls.js').then(({ default: Hls }) => {
      if (!alive) return;
      if (Hls.isSupported()) {
        hls = new Hls({ maxBufferLength: 30 });
        hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) setFailed(true); });
        hls.loadSource(src);
        hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = src;
      } else setFailed(true);
    });
    return () => { alive = false; hls?.destroy(); };
  }, [src]);
  return (
    <>
      <video ref={ref} controls playsInline preload="metadata" poster={poster || undefined}
        controlsList="nodownload noremoteplayback" disableRemotePlayback onContextMenu={(e) => e.preventDefault()}>
        {subtitle && <track kind="subtitles" srcLang="vi" label="Tiếng Việt" src={subtitle} />}
      </video>
      {failed && <div className="cartoon-player-empty"><Clapperboard size={40} /><b>Không phát được video. Hãy tải lại trang.</b></div>}
    </>
  );
}

/** Trang xem một tập phim. */
export function CartoonPlayer() {
  const { id } = useParams();
  const nav = useNavigate();
  const ep = useApi(`/cartoons/${id}`, [id]);
  const d = ep.data;
  const playerRef = useRef(null);
  const { isFs, toggle } = useFullscreen(playerRef, null);
  const back = d ? `/cartoons?lop=${d.grade_level}&mon=${d.subject_id}&trang=${Math.floor((d.episode_no - 1) / PAGE) + 1}` : '/cartoons';
  if (ep.loading) return <div className="center"><Spinner /></div>;
  if (ep.error) return <ErrorBox error={ep.error} onRetry={ep.reload} />;
  const p = d.playback;
  return (
    <div className="stack">
      <PageHead back={back} title={`Tập ${d.episode_no}: ${d.title}`} sub={[d.series_title, `${d.subject_name} · Lớp ${d.grade_level}`].filter(Boolean).join(' · ')} />
      <div className="cartoon-player" ref={playerRef}>
        {!p ? (
          <div className="cartoon-player-empty"><Clapperboard size={40} /><b>Tập phim đang được cập nhật</b></div>
        ) : p.kind === 'hls' ? (
          <HlsVideo key={d.id} src={p.url} poster={p.poster_url} subtitle={p.subtitle_url} />
        ) : (
          <iframe key={p.url} src={p.url} title={d.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
        )}
        {p && <button type="button" className="cartoon-fs-btn" onClick={toggle} aria-label={isFs ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'} title={isFs ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'}>
          <Maximize size={20} />
        </button>}
      </div>
      {d.summary && <div className="card stack-sm"><b>Nội dung tập phim</b><p style={{ margin: 0 }}>{d.summary}</p></div>}
      <div className="row between">
        {d.prev ? <button className="btn" onClick={() => nav(`/cartoons/${d.prev.id}`)}><ChevronLeft size={16} /> Tập {d.prev.episode_no}</button> : <span />}
        {d.next ? <button className="btn btn-primary" onClick={() => nav(`/cartoons/${d.next.id}`)}>Tập {d.next.episode_no} <ChevronRight size={16} /></button> : <span />}
      </div>
    </div>
  );
}
