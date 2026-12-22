import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clapperboard, Eye, Pencil, Plus, Trash2, Upload, Youtube, Server } from 'lucide-react';
import { api } from '../../api.js';
import { AsyncButton, Empty, ErrorBox, Field, Modal, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../../ui.jsx';
import { useSubjects } from '../../components/SubjectGradeFields.jsx';
import { fmtDuration } from '../CartoonLessons.jsx';

// Quản trị Bài Giảng Qua Phim: mỗi tập lưu cả file trên server lẫn link YouTube;
// admin chọn nguồn phát cho từng tập. File tải lên được xếp theo cartoons/lop-<khối>/<bộ-môn>/tap-<số>.*
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
const STATUS = { PUBLISHED: 'Đã đăng', DRAFT: 'Bản nháp', HIDDEN: 'Đang ẩn' };
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
const blank = (grade = 1, subjectId = '') => ({
  grade_level: grade, subject_id: subjectId, episode_no: 1, title: '', summary: '', series_title: '', duration_sec: '',
  video_source: 'server', video_url: '', status: 'DRAFT',
});

function EpisodeForm({ initial, onClose, onSaved }) {
  const toast = useToast();
  const errText = useErrorText();
  const subjects = useSubjects();
  const [f, setF] = useState(initial);
  const level = f.grade_level <= 5 ? 1 : f.grade_level <= 9 ? 2 : 3;
  const options = subjects.filter((s) => s.levels.includes(level));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const body = { ...f, grade_level: Number(f.grade_level), episode_no: Number(f.episode_no), duration_sec: f.duration_sec === '' ? null : Number(f.duration_sec) };
    delete body.id;
    try {
      const r = initial.id ? await api.patch(`/admin/cartoons/${initial.id}`, body) : await api.post('/admin/cartoons', body);
      toast.success('Đã lưu tập phim.');
      onSaved(r);
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <Modal open onClose={onClose} title={initial.id ? `Sửa tập ${initial.episode_no}` : 'Thêm tập phim'}>
      <div className="stack-sm">
        <div className="grid-2">
          <Field label="Khối lớp" required>
            <select className="input" value={f.grade_level} onChange={(e) => setF({ ...f, grade_level: Number(e.target.value), subject_id: '' })}>
              {GRADES.map((g) => <option key={g} value={g}>Lớp {g}</option>)}
            </select>
          </Field>
          <Field label="Bộ môn" required>
            <select className="input" value={f.subject_id} onChange={set('subject_id')}>
              <option value="">Chọn bộ môn</option>
              {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Số tập" required><input className="input" type="number" min={1} value={f.episode_no} onChange={set('episode_no')} /></Field>
          <Field label="Thời lượng (giây)"><input className="input" type="number" min={0} value={f.duration_sec ?? ''} onChange={set('duration_sec')} /></Field>
        </div>
        <Field label="Tên tập" required><input className="input" value={f.title} onChange={set('title')} placeholder="Tấm ảnh gia đình" /></Field>
        <Field label="Tên bộ phim"><input className="input" value={f.series_title} onChange={set('series_title')} placeholder="Thế giới quanh em" /></Field>
        <Field label="Chú thích nội dung (hiện dưới ảnh bìa)"><textarea className="input" rows={3} value={f.summary} onChange={set('summary')} /></Field>
        <Field label="Link YouTube" hint="Dạng https://www.youtube.com/watch?v=... hoặc https://youtu.be/..."><input className="input" value={f.video_url || ''} onChange={set('video_url')} /></Field>
        <div className="grid-2">
          <Field label="Nguồn phát">
            <select className="input" value={f.video_source} onChange={set('video_source')}>
              <option value="server">File trên server</option>
              <option value="youtube">YouTube</option>
            </select>
          </Field>
          <Field label="Trạng thái">
            <select className="input" value={f.status} onChange={set('status')}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>Hủy</button>
          <AsyncButton className="btn btn-primary" disabled={!f.title.trim() || !f.subject_id} onClick={save}>Lưu</AsyncButton>
        </div>
      </div>
    </Modal>
  );
}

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
  useEffect(() => { if (data.data) setItems(data.data.items); }, [data.data]);
  const replace = (row) => setItems((list) => (list.some((x) => x.id === row.id) ? list.map((x) => (x.id === row.id ? row : x)) : [...list, row]));
  const setSource = async (ep, video_source) => {
    try { replace(await api.patch(`/admin/cartoons/${ep.id}`, { video_source })); toast.success(video_source === 'youtube' ? 'Tập này sẽ phát từ YouTube.' : 'Tập này sẽ phát từ file trên server.'); }
    catch (e) { toast.error(errText(e)); }
  };
  const remove = async (ep) => {
    if (!await confirm({ title: 'Xóa tập phim', message: `Xóa "Tập ${ep.episode_no}: ${ep.title}" khỏi danh sách? File trên server vẫn được giữ lại.`, danger: true })) return;
    try { await api.del(`/admin/cartoons/${ep.id}`); setItems((l) => l.filter((x) => x.id !== ep.id)); toast.success('Đã xóa.'); }
    catch (e) { toast.error(errText(e)); }
  };
  const maxMb = data.data?.max_video_mb || 200;
  return (
    <div className="stack">
      <PageHead title="Quản lý Bài Giảng Qua Phim" sub="Quản lý các tập Bài Giảng Qua Phim: thông tin, file trên server, link YouTube và nguồn phát của từng tập."
        actions={<button className="btn btn-primary" onClick={() => setEdit(blank(grade || 1))}><Plus size={16} /> Thêm tập</button>} />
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
                      {!ep.playable && <span className="badge tone-red">Nguồn đang chọn chưa phát được</span>}
                    </div>
                    {ep.summary && <span className="small muted">{ep.summary}</span>}
                    <div className="xs muted">
                      Server: {ep.files.video ? `${ep.files.video.rel} (${fmtSize(ep.files.video.size)})` : 'chưa có video'}
                      {ep.files.video ? (ep.hls_ready ? ' · Đã đóng gói HLS mã hóa (chống tải)' : ' · CHƯA đóng gói HLS') : ''}
                      {' · '}Ảnh bìa: {ep.files.thumbnail ? 'có' : 'chưa có'} · Phụ đề: {ep.files.subtitle ? 'có' : 'chưa có'}
                      {ep.duration_sec ? ` · ${fmtDuration(ep.duration_sec)}` : ''}
                    </div>
                    <div className="xs muted">YouTube: {ep.video_url ? (ep.youtube_ok ? ep.video_url : `${ep.video_url} (link không hợp lệ)`) : 'chưa có link'}</div>
                  </div>
                </div>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <span className="small bold">Nguồn phát:</span>
                  <button className={`btn btn-sm ${ep.video_source === 'server' ? 'btn-primary' : ''}`} disabled={!ep.files.video} onClick={() => setSource(ep, 'server')}><Server size={14} /> Server</button>
                  <button className={`btn btn-sm ${ep.video_source === 'youtube' ? 'btn-primary' : ''}`} disabled={!ep.youtube_ok} onClick={() => setSource(ep, 'youtube')}><Youtube size={14} /> YouTube</button>
                  <span className="grow" />
                  <UploadButton ep={ep} kind="video" label="Video" accept="video/mp4,video/webm,.mp4,.webm" maxMb={maxMb} onDone={replace} />
                  <UploadButton ep={ep} kind="thumbnail" label="Ảnh bìa" accept="image/jpeg,image/png,image/webp" maxMb={maxMb} onDone={replace} />
                  <UploadButton ep={ep} kind="subtitle" label="Phụ đề" accept=".vtt,.srt" maxMb={maxMb} onDone={replace} />
                  {ep.files.video && !ep.hls_ready && <AsyncButton className="btn btn-sm" onClick={async () => { try { replace(await api.post(`/admin/cartoons/${ep.id}/hls`)); toast.success('Đã đóng gói HLS.'); } catch (e) { toast.error(errText(e)); } }}>Đóng gói HLS</AsyncButton>}
                  {ep.status === 'PUBLISHED' && <Link className="btn btn-sm" to={`/cartoons/${ep.id}`}><Eye size={14} /> Xem</Link>}
                  <button className="btn btn-sm" onClick={() => setEdit({ ...ep, video_url: ep.video_url || '', duration_sec: ep.duration_sec ?? '' })}><Pencil size={14} /> Sửa</button>
                  <button className="btn btn-sm" onClick={() => remove(ep)}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      {edit && <EpisodeForm initial={edit} onClose={() => setEdit(null)} onSaved={(r) => { replace(r); setEdit(null); }} />}
    </div>
  );
}
