import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, Eye, FileText, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '../../api.js';
import { AsyncButton, Empty, ErrorBox, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../../ui.jsx';
import CartoonEpisodeEditor, { blankEpisode } from '../../components/CartoonEpisodeEditor.jsx';
import CartoonScriptEditor, { SCRIPT_STATUS } from '../../components/CartoonScriptEditor.jsx';
import { fmtDuration } from '../CartoonLessons.jsx';

// Quản trị Bài Giảng Qua Phim: mỗi tập lưu cả file trên server lẫn link YouTube;
// admin chọn nguồn phát cho từng tập. File tải lên được xếp theo cartoons/lop-<khối>/<bộ-môn>/tap-<số>.*
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
const STATUS = { PUBLISHED: 'Đã đăng', DRAFT: 'Bản nháp', HIDDEN: 'Đang ẩn' };
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

function UploadButton({ ep, kind, label, accept, maxMb, onDone }) {
  const ref = useRef(null);
  const toast = useToast();
  const errText = useErrorText();
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    if (!file) return;
    if (kind === 'video' && file.size > maxMb * 1048576) { toast.error(`File vượt quá ${maxMb} MB. Hãy nén lại hoặc dùng YouTube.`); return; }
    setBusy(true);
    try {
      const r = await api.upload(`/admin/cartoons/${ep.id}/upload?kind=${kind}`, Object.assign(new FormData(), { file }));
      toast.success(`Đã tải lên ${label.toLowerCase()} (${fmtSize(file.size)}).`);
      onDone(r);
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <input ref={ref} hidden type="file" accept={accept} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; pick(f); }} />
      <button className="btn btn-sm" disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Spinner small /> : <Upload size={14} />} {label}</button>
    </>
  );
}

export default function AdminCartoons() {
  const toast = useToast();
  const confirm = useConfirm();
  const errText = useErrorText();
  const [grade, setGrade] = useState(0);
  const data = useApi(`/admin/cartoons${grade ? `?grade=${grade}` : ''}`, [grade]);
  const [items, setItems] = useState([]);
  const [edit, setEdit] = useState(null);
  const [scriptEp, setScriptEp] = useState(null);
  useEffect(() => { if (data.data) setItems(data.data.items); }, [data.data]);
  const replace = (row) => setItems((list) => (list.some((x) => x.id === row.id) ? list.map((x) => (x.id === row.id ? row : x)) : [...list, row]));
  const remove = async (ep) => {
    if (!await confirm({ title: 'Xóa tập phim', message: `Xóa "Tập ${ep.episode_no}: ${ep.title}" khỏi danh sách? File trên server vẫn được giữ lại.`, danger: true })) return;
    try { await api.del(`/admin/cartoons/${ep.id}`); setItems((l) => l.filter((x) => x.id !== ep.id)); toast.success('Đã xóa.'); }
    catch (e) { toast.error(errText(e)); }
  };
  const maxMb = data.data?.max_video_mb || 200;
  return (
    <div className="stack">
      <PageHead title="Quản lý Bài Giảng Qua Phim" sub="Quản lý các tập Bài Giảng Qua Phim: thông tin, file trên server, link YouTube và nguồn phát của từng tập."
        actions={<button className="btn btn-primary" onClick={() => setEdit(blankEpisode(grade || 1))}><Plus size={16} /> Thêm tập</button>} />
      <div className="row-wrap">
        <select className="input" style={{ width: 'auto' }} value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
          <option value={0}>Tất cả khối lớp</option>
          {GRADES.map((g) => <option key={g} value={g}>Lớp {g}</option>)}
        </select>
        {data.data && <span className="xs muted">Thư mục trên server: {data.data.media_dir}/cartoons/lop-&lt;khối&gt;/&lt;bộ-môn&gt;/</span>}
      </div>
      {data.loading ? <div className="center"><Spinner /></div> : data.error ? <ErrorBox error={data.error} onRetry={data.reload} />
        : !items.length ? <Empty icon={Clapperboard} title="Chưa có tập phim nào" />
        : (
          <div className="stack-sm">
            {items.map((ep) => (
              <div key={ep.id} className="card stack-sm">
                <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
                  <div className="cartoon-thumb" style={{ width: 160, flex: 'none', borderRadius: 10 }}>
                    {ep.files.thumbnail ? <img src={ep.files.thumbnail.url} alt="" /> : <div className="cartoon-thumb-empty"><Clapperboard size={28} /></div>}
                  </div>
                  <div className="grow stack-sm" style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <b>Lớp {ep.grade_level} · {ep.subject_name} · Tập {ep.episode_no}: {ep.title}</b>
                      <span className={`badge ${ep.status === 'PUBLISHED' ? 'tone-green' : 'tone-gray'}`}>{STATUS[ep.status]}</span>
                      <span className={`badge ${ep.script_status === 'APPROVED' ? 'tone-green' : ep.script_status === 'PENDING' ? 'tone-orange' : 'tone-gray'}`}>{SCRIPT_STATUS[ep.script_status || 'NONE'].label}</span>
                      {!ep.playable && <span className="badge tone-red">Chưa có nguồn phát (cần video server hoặc link YouTube)</span>}
                    </div>
                    {ep.summary && <span className="small muted">{ep.summary}</span>}
                    <div className="xs muted">
                      Server: {ep.files.video ? `${ep.files.video.rel} (${fmtSize(ep.files.video.size)})` : 'chưa có video'}
                      {ep.files.video ? (ep.hls_ready ? ' · Đã đóng gói HLS mã hóa (chống tải)' : ' · CHƯA đóng gói HLS') : ''}
                      {' · '}Ảnh bìa: {ep.files.thumbnail ? 'có' : 'chưa có'} · Phụ đề: {ep.files.subtitle ? 'có' : 'chưa có'}
                      {ep.duration_sec ? ` · ${fmtDuration(ep.duration_sec)}` : ''}
                    </div>
                    <div className="xs muted">YouTube: {ep.video_url ? (ep.youtube_ok ? ep.video_url : `${ep.video_url} (link không hợp lệ)`) : 'chưa có link'}</div>
                    <div className="xs bold" style={{ color: ep.active_source ? 'var(--green)' : 'var(--red)' }}>
                      Nguồn đang phát: {ep.active_source === 'youtube' ? 'YouTube' : ep.active_source === 'server' ? 'file trên server (HLS)' : 'chưa có nguồn nào phát được'}
                      {ep.active_source && ep.active_source !== ep.video_source ? ` (dự phòng: nguồn đã chọn là ${ep.video_source === 'youtube' ? 'YouTube' : 'server'} nhưng chưa sẵn sàng)` : ''}
                    </div>
                  </div>
                </div>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <UploadButton ep={ep} kind="video" label="Video" accept="video/mp4,video/webm,.mp4,.webm" maxMb={maxMb} onDone={replace} />
                  <UploadButton ep={ep} kind="thumbnail" label="Ảnh bìa" accept="image/jpeg,image/png,image/webp" maxMb={maxMb} onDone={replace} />
                  <UploadButton ep={ep} kind="subtitle" label="Phụ đề" accept=".vtt,.srt" maxMb={maxMb} onDone={replace} />
                  {ep.files.video && !ep.hls_ready && <AsyncButton className="btn btn-sm" onClick={async () => { try { replace(await api.post(`/admin/cartoons/${ep.id}/hls`)); toast.success('Đã đóng gói HLS.'); } catch (e) { toast.error(errText(e)); } }}>Đóng gói HLS</AsyncButton>}
                  {ep.status === 'PUBLISHED' && <Link className="btn btn-sm" to={`/cartoons/${ep.id}`}><Eye size={14} /> Xem</Link>}
                  <button className="btn btn-sm" onClick={() => setScriptEp(ep)}><FileText size={14} /> Kịch bản</button>
                  <button className="btn btn-sm" onClick={() => setEdit(ep)}><Pencil size={14} /> Sửa</button>
                  <button className="btn btn-sm" onClick={() => remove(ep)}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      {scriptEp && <CartoonScriptEditor episodeId={scriptEp.id} title={`Lớp ${scriptEp.grade_level} · Tập ${scriptEp.episode_no}: ${scriptEp.title}`}
        onClose={() => setScriptEp(null)} onChanged={(r) => replace({ ...scriptEp, script_status: r.script_status })} />}
      {edit && <CartoonEpisodeEditor episodeId={edit.id} initial={edit.id ? undefined : edit} suggestNo={!edit.id} onClose={() => setEdit(null)} onSaved={(r) => { replace(r); setEdit(null); }} />}
    </div>
  );
}
