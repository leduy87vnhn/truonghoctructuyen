import { useEffect, useState } from 'react';
import { Film, Youtube } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Field, Modal, Progress, Spinner, useErrorText, useToast } from '../ui.jsx';
import { useSubjects } from './SubjectGradeFields.jsx';

// Thêm / sửa một tập Bài Giảng Qua Phim (chỉ admin). Dùng ở trang /cartoons và trang quản trị.
// Nguồn phát: tải video lên server (lưu vào cartoons/lop-<khối>/<bộ-môn>/, đóng gói HLS mã hóa)
// hoặc link YouTube. Mỗi tập giữ cả 2 nguồn; nguồn không được chọn dùng làm dự phòng.
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
const STATUS = { PUBLISHED: 'Đã đăng', DRAFT: 'Bản nháp', HIDDEN: 'Đang ẩn' };
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export const blankEpisode = (grade = 1, subjectId = '', extra = {}) => ({
  grade_level: grade, subject_id: subjectId, episode_no: 1, title: '', summary: '', series_title: '', duration_sec: '',
  video_source: 'server', video_url: '', status: 'DRAFT', ...extra,
});
const toForm = (ep) => ({ ...ep, video_url: ep.video_url || '', duration_sec: ep.duration_sec ?? '', summary: ep.summary || '', series_title: ep.series_title || '' });

/**
 * Props: episodeId (sửa tập đã có, tự tải dữ liệu đầy đủ) hoặc initial (tập mới);
 * suggestNo: tự gợi ý số tập kế tiếp cho tập mới. onSaved(row) sau khi lưu xong (kể cả tải file).
 */
export default function CartoonEpisodeEditor({ episodeId, initial, suggestNo, onClose, onSaved }) {
  const toast = useToast();
  const errText = useErrorText();
  const subjects = useSubjects();
  const [f, setF] = useState(initial ? toForm(initial) : null);
  const [loadErr, setLoadErr] = useState(null);
  const [maxMb, setMaxMb] = useState(200);
  const [video, setVideo] = useState(null);
  const [thumb, setThumb] = useState(null);
  const [phase, setPhase] = useState(null); // { label, pct }

  useEffect(() => { // sửa: tải bản đầy đủ (link YouTube, file trên server)
    if (!episodeId) return;
    api.get(`/admin/cartoons/${episodeId}`).then((r) => { setF(toForm(r)); setMaxMb(r.max_video_mb || 200); }).catch(setLoadErr);
  }, [episodeId]);
  const newGrade = !episodeId && !f?.id ? f?.grade_level : null;
  const newSubject = !episodeId && !f?.id ? f?.subject_id : null;
  useEffect(() => { // tập mới: gợi ý số tập = lớn nhất + 1 trong bộ môn; lấy giới hạn dung lượng
    if (!newGrade) return;
    api.get(`/admin/cartoons?grade=${newGrade}${newSubject ? `&subjectId=${newSubject}` : ''}`).then((r) => {
      setMaxMb(r.max_video_mb || 200);
      if (suggestNo && newSubject) setF((cur) => ({ ...cur, episode_no: Math.max(0, ...r.items.map((x) => x.episode_no)) + 1 }));
    }).catch(() => {});
  }, [newGrade, newSubject, suggestNo]);

  if (loadErr) return <Modal open onClose={onClose} title="Sửa tập phim"><p className="small">{errText(loadErr)}</p></Modal>;
  if (!f) return <Modal open onClose={onClose} title="Sửa tập phim"><div className="center"><Spinner /></div></Modal>;

  const level = f.grade_level <= 5 ? 1 : f.grade_level <= 9 ? 2 : 3;
  const options = subjects.filter((s) => s.levels.includes(level));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const server = f.video_source === 'server';
  const hasServerVideo = !!f.files?.video;
  const busy = !!phase;

  const pickVideo = (file) => {
    if (file && file.size > maxMb * 1048576) { toast.error(`File vượt quá ${maxMb} MB. Hãy nén lại hoặc dùng YouTube.`); return; }
    setVideo(file || null);
  };

  const save = async () => {
    // Chỉ tập "Đã đăng" bắt buộc có video; tập nháp / đang ẩn được lưu khi chưa có video (vd. mới có kịch bản).
    const hasSource = video || hasServerVideo || f.video_url.trim();
    if (f.status === 'PUBLISHED' && !hasSource) { toast.error('Tập "Đã đăng" cần có video: tải file lên server hoặc dán link YouTube (hoặc để trạng thái Bản nháp).'); return; }
    if (f.status === 'PUBLISHED' && server && !video && !hasServerVideo && !f.video_url.trim()) { toast.error('Hãy chọn file video để tải lên server.'); return; }
    if (f.status === 'PUBLISHED' && !server && !f.video_url.trim()) { toast.error('Hãy dán link YouTube.'); return; }
    const body = {
      grade_level: Number(f.grade_level), subject_id: f.subject_id, episode_no: Number(f.episode_no), title: f.title,
      summary: f.summary, series_title: f.series_title, duration_sec: f.duration_sec === '' ? null : Number(f.duration_sec),
      video_source: f.video_source, video_url: f.video_url.trim() || null, status: f.status,
    };
    let row;
    try {
      setPhase({ label: 'Đang lưu thông tin…' });
      row = f.id ? await api.patch(`/admin/cartoons/${f.id}`, body) : await api.post('/admin/cartoons', body);
      setF(toForm(row)); // đã có id: nếu tải file lỗi, bấm Lưu lần nữa sẽ không tạo trùng
      if (thumb) {
        setPhase({ label: 'Đang tải ảnh bìa…', pct: 0 });
        row = await api.uploadWithProgress(`/admin/cartoons/${row.id}/upload?kind=thumbnail`, Object.assign(new FormData(), { file: thumb }), (pct) => setPhase({ label: 'Đang tải ảnh bìa…', pct }));
        setThumb(null);
      }
      if (video) {
        const fd = new FormData();
        fd.append('file', video);
        row = await api.uploadWithProgress(`/admin/cartoons/${row.id}/upload?kind=video`, fd, (pct) => setPhase(pct < 100
          ? { label: `Đang tải video lên (${fmtSize(video.size)})…`, pct }
          : { label: 'Đang xử lý video trên server (đóng gói HLS mã hóa chống tải)…' }));
        setVideo(null);
      }
      toast.success('Đã lưu tập phim.');
      onSaved(row);
    } catch (e) {
      toast.error(errText(e));
      if (row) setF(toForm(row));
    } finally { setPhase(null); }
  };

  return (
    <Modal open onClose={busy ? undefined : onClose} title={f.id ? `Sửa tập ${f.episode_no}` : 'Thêm tập phim'}>
      <div className="stack-sm">
        <div className="grid-2">
          <Field label="Khối lớp" required>
            <select className="input" value={f.grade_level} disabled={busy} onChange={(e) => setF({ ...f, grade_level: Number(e.target.value), subject_id: '' })}>
              {GRADES.map((g) => <option key={g} value={g}>Lớp {g}</option>)}
            </select>
          </Field>
          <Field label="Bộ môn" required>
            <select className="input" value={f.subject_id} disabled={busy} onChange={set('subject_id')}>
              <option value="">Chọn bộ môn</option>
              {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Số tập" required><input className="input" type="number" min={1} value={f.episode_no} disabled={busy} onChange={set('episode_no')} /></Field>
          <Field label="Thời lượng (giây)" hint="Để trống: tự lấy theo video tải lên"><input className="input" type="number" min={0} value={f.duration_sec ?? ''} disabled={busy} onChange={set('duration_sec')} /></Field>
        </div>
        <Field label="Tên tập" required><input className="input" value={f.title} disabled={busy} onChange={set('title')} placeholder="Tấm ảnh gia đình" /></Field>
        <Field label="Tên bộ phim"><input className="input" value={f.series_title} disabled={busy} onChange={set('series_title')} placeholder="Thế giới quanh em" /></Field>
        <Field label="Chú thích nội dung (hiện dưới ảnh bìa)"><textarea className="input" rows={3} value={f.summary} disabled={busy} onChange={set('summary')} /></Field>

        <Field label="Nguồn video" required>
          <div className="row-wrap" style={{ gap: 16 }}>
            <label className="check"><input type="radio" name="cartoon-src" checked={server} disabled={busy} onChange={() => setF({ ...f, video_source: 'server' })} /> <Film size={15} /> Tải video lên server</label>
            <label className="check"><input type="radio" name="cartoon-src" checked={!server} disabled={busy} onChange={() => setF({ ...f, video_source: 'youtube' })} /> <Youtube size={15} /> Link YouTube</label>
          </div>
        </Field>
        {server ? (
          <Field label="File video (.mp4 / .webm)" hint={`Tối đa ${maxMb} MB. Lưu vào thư mục ${f.folder || 'cartoons/lop-<khối>/<bộ-môn>/'} và đóng gói HLS mã hóa (người xem không tải được file).`}>
            {hasServerVideo && <span className="xs muted">Đang có: {f.files.video.rel} ({fmtSize(f.files.video.size)}){f.hls_ready ? ' · đã đóng gói HLS' : ' · CHƯA đóng gói HLS'}. Chọn file mới để thay.</span>}
            <input className="input" type="file" accept="video/mp4,video/webm,.mp4,.webm" disabled={busy} onChange={(e) => pickVideo(e.target.files?.[0])} />
          </Field>
        ) : (
          <Field label="Link YouTube" hint="Dạng https://www.youtube.com/watch?v=... hoặc https://youtu.be/...">
            <input className="input" value={f.video_url} disabled={busy} placeholder="https://www.youtube.com/watch?v=..."
              onChange={(e) => {
                const url = e.target.value;
                // Tập nháp vừa có link YouTube: chuyển sang "Đã đăng" để người dùng xem được (admin đổi lại được).
                const publish = f.status === 'DRAFT' && !f.video_url && /youtu\.?be/.test(url);
                setF({ ...f, video_url: url, ...(publish ? { status: 'PUBLISHED' } : {}) });
              }} />
            {f.status === 'DRAFT' && <span className="xs muted">Tập đang là Bản nháp: người dùng thường chưa thấy. Dán link xong, trạng thái tự chuyển sang "Đã đăng".</span>}
          </Field>
        )}
        {server && f.video_url && <span className="xs muted">Link YouTube đã lưu ({f.video_url}) vẫn được giữ làm dự phòng.</span>}
        {!server && hasServerVideo && <span className="xs muted">Video trên server vẫn được giữ làm dự phòng.</span>}

        <div className="grid-2">
          <Field label="Ảnh bìa (tùy chọn)" hint={server ? 'Bỏ trống: tự chụp từ video' : 'Bỏ trống: dùng ảnh của YouTube'}>
            <input className="input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => setThumb(e.target.files?.[0] || null)} />
          </Field>
          <Field label="Trạng thái">
            <select className="input" value={f.status} disabled={busy} onChange={set('status')}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>

        {phase && (
          <div className="stack-sm">
            <span className="small">{phase.label}{phase.pct !== undefined ? ` ${phase.pct}%` : ''}</span>
            {phase.pct !== undefined ? <Progress value={phase.pct} /> : <Spinner small />}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" disabled={busy} onClick={onClose}>Hủy</button>
          <AsyncButton className="btn btn-primary" disabled={busy || !f.title.trim() || !f.subject_id} onClick={save}>Lưu</AsyncButton>
        </div>
      </div>
    </Modal>
  );
}
