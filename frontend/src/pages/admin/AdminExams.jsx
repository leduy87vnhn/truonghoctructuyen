import { useState } from 'react';
import { Bookmark, Copy, Eye, Search, Send } from 'lucide-react';
import { api } from '../../api.js';
import { Badge, Empty, ErrorBox, ExamStatusBadge, Field, fmtDate, fmtDateTime, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../../ui.jsx';
import { useSubjects, LEVELS } from '../../components/SubjectGradeFields.jsx';
import { ShareCode } from '../Exams.jsx';
import MathText from '../../components/MathText.jsx';
import { QuestionIllustration } from '../QuestionEditor.jsx';

const ACCOUNT = { teacher: 'Giáo viên', parent: 'Phụ huynh', student: 'Học sinh' };
const ORIGIN = { AI: 'AI tạo', USER: 'User tự tạo', WEB: 'Nguồn Internet', ADMIN: 'Admin đưa lên' };
const ORIGIN_TONE = { AI: 'pink', USER: 'primary', WEB: 'orange', ADMIN: 'green' };
const PAGE = 50;

/** Xem nội dung một đề (chỉ đọc). */
function ExamPreview({ id, onClose }) {
  const { data, loading, error } = useApi(id ? `/admin/exams/${id}` : null, [id]);
  return (
    <Modal open={!!id} onClose={onClose} title={data?.exam?.title || 'Đề thi'} size="lg">
      {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : data && (
        <div className="stack-sm">
          <div className="row-wrap small">
            <ShareCode code={data.exam.share_code} />
            <ExamStatusBadge status={data.exam.status} />
            <Badge tone={ORIGIN_TONE[data.exam.content_origin]}>{ORIGIN[data.exam.content_origin] || data.exam.content_origin}</Badge>
            <span className="muted">{[data.exam.subject, data.exam.grade_level && `Lớp ${data.exam.grade_level}`, data.exam.author_name, data.exam.workspace_name !== data.exam.author_name && data.exam.workspace_name].filter(Boolean).join(' · ')}</span>
          </div>
          {data.exam.description && <p className="small pre-wrap">{data.exam.description}</p>}
          <ol className="stack-sm" style={{ margin: 0, paddingLeft: 22 }}>
            {data.questions.map((q) => (
              <li key={q.id} className="small">
                <MathText as="div" className="pre-wrap" text={q.content} />
                {q.illustration && <QuestionIllustration value={q.illustration} />}
                {Array.isArray(q.options) && q.options.length > 0 && (
                  <div className="xs muted row-wrap" style={{ gap: 14 }}>{q.options.map((o) => <span key={o.id}>{o.id}. <MathText text={o.text} /></span>)}</div>
                )}
                <div className="xs muted">{q.points} điểm</div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}

/** Quản trị: danh sách mọi đề thi trong hệ thống, tìm theo mã đề, khối, môn, thời gian xuất bản. */
export default function AdminExams() {
  const subjects = useSubjects();
  const [f, setF] = useState({ q: '', grade: '', subjectId: '', status: '', origin: '', from: '', to: '' });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState(null);
  const qs = new URLSearchParams(Object.fromEntries(Object.entries({ ...applied, limit: PAGE, offset: page * PAGE }).filter(([, v]) => v !== '' && v != null))).toString();
  const { data, loading, error, reload } = useApi(`/admin/exams?${qs}`, [qs]);
  const toast = useToast();
  const errText = useErrorText();
  const changeOrigin = async (exam, origin) => { try { await api.patch(`/admin/exams/${exam.id}/origin`, { origin }); reload(); } catch (e) { toast.error(errText(e)); } };
  const apply = (next = f) => { setApplied(next); setPage(0); };
  const set = (k) => (e) => { const next = { ...f, [k]: e.target.value }; setF(next); if (k !== 'q') apply(next); };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="stack">
      <PageHead title="Kho đề toàn hệ thống" sub="Mọi đề thi của giáo viên và phụ huynh. Bấm vào đề để xem nội dung." />
      <div className="card stack-sm">
        <form className="input-icon" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          <Search size={18} />
          <input className="input" placeholder="Mã đề (DE-XXXXXX) hoặc tên đề — Enter để tìm" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} onBlur={() => apply()} />
        </form>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <Field label="Khối lớp">
            <select className="select" value={f.grade} onChange={set('grade')}>
              <option value="">Tất cả</option>
              {LEVELS.map((l) => <optgroup key={l.level} label={l.label}>{l.grades.map((g) => <option key={g} value={String(g)}>Lớp {g}</option>)}</optgroup>)}
            </select>
          </Field>
          <Field label="Môn học">
            <select className="select" value={f.subjectId} onChange={set('subjectId')}>
              <option value="">Tất cả</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Trạng thái">
            <select className="select" value={f.status} onChange={set('status')}>
              <option value="">Tất cả</option>
              <option value="published">Đã xuất bản</option>
              <option value="draft">Nháp</option>
              <option value="pending_review">Chờ duyệt</option>
            </select>
          </Field>
          <Field label="Nguồn đề"><select className="select" value={f.origin} onChange={set('origin')}><option value="">Tất cả</option>{Object.entries(ORIGIN).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Xuất bản từ ngày"><input className="input" type="date" value={f.from} onChange={set('from')} /></Field>
          <Field label="Đến ngày"><input className="input" type="date" value={f.to} onChange={set('to')} /></Field>
        </div>
      </div>

      {loading && !data ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : !data.items.length ? (
        <Empty title="Không có đề nào khớp bộ lọc" />
      ) : (
        <>
          <div className="small muted">{data.total} đề</div>
          <div className="card table-wrap">
            <table className="table admin-exams-table">
              <thead><tr><th>Mã đề</th><th>Tên đề</th><th>Môn · Khối</th><th>Tác giả</th><th>Nguồn</th><th>Trạng thái</th><th>Xuất bản</th><th style={{ textAlign: 'right' }}>Sử dụng</th><th /></tr></thead>
              <tbody>
                {data.items.map((e) => (
                  <tr key={e.id} className="clickable" onClick={() => setPreview(e.id)}>
                    <td onClick={(ev) => ev.stopPropagation()}><ShareCode code={e.share_code} compact /></td>
                    <td className="admin-exam-title"><b>{e.title}</b><div className="xs muted">{e.question_count} câu</div></td>
                    <td className="small admin-exam-subject">{e.subject || '—'}{e.grade_level ? ` · Lớp ${e.grade_level}` : ''}</td>
                    <td className="small admin-exam-author">{e.author_name || '—'}<div className="xs muted">{ACCOUNT[e.author_type] || ''}{e.workspace_type && e.workspace_type !== 'personal' ? ` · ${e.workspace_name}` : ''}</div></td>
                    <td onClick={(ev) => ev.stopPropagation()}><select className="select" style={{ minWidth: 150, minHeight: 34, padding: '4px 8px' }} value={e.content_origin} onChange={(ev) => changeOrigin(e, ev.target.value)}>{Object.entries(ORIGIN).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
                    <td><ExamStatusBadge status={e.status} /></td>
                    <td className="small" title={e.published_at ? fmtDateTime(e.published_at) : ''}>{e.published_at ? fmtDate(e.published_at) : '—'}</td>
                    <td className="xs" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span title="Số lần giao bài"><Send size={12} /> {e.assignment_count}</span>{' '}
                      <span title="Số người đã lưu"><Bookmark size={12} /> {e.saved_count}</span>{' '}
                      <span title="Số bản sao"><Copy size={12} /> {e.copy_count}</span>
                    </td>
                    <td><Eye size={16} className="muted" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Trước</button>
              <span className="small">Trang {page + 1}/{pages}</span>
              <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Sau ›</button>
            </div>
          )}
        </>
      )}
      <ExamPreview id={preview} onClose={() => setPreview(null)} />
      {data && <Badge tone="gray">Tổng cộng {data.total} đề</Badge>}
    </div>
  );
}
