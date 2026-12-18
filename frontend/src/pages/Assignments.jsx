import { useMemo, useState } from 'react';
import { BookOpenCheck, ChevronRight, Library, Plus, Send, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { AsyncButton, Badge, Empty, ErrorBox, Field, fmtDateTime, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';
import AssignmentShareQr from '../components/AssignmentShareQr.jsx';

export function AssignmentRow({ a, hideClass }) {
  const nav = useNavigate();
  return <div className="list-item clickable" onClick={() => nav(`/assignments/${a.id}`)}>
    <div className="grow"><div className="bold">{a.title}</div><div className="small muted">{!hideClass && a.class_name ? `${a.class_name} · ` : ''}{a.subject_name || ''}</div><div className="xs muted">{a.due_at ? `Hạn ${fmtDateTime(a.due_at)}` : 'Chưa đặt hạn'} · {a.submitted || a.submitted_count || 0}/{a.assigned || a.student_count || 0} đã nộp</div></div>
    {a.content_origin === 'AI' && <Badge tone="pink"><Sparkles size={12} /> AI</Badge>}
    {a.status === 'PUBLISHED' && a.public_token && <AssignmentShareQr token={a.public_token} title={a.title} compact />}
    <Badge tone={a.status === 'PUBLISHED' ? 'green' : a.status === 'DRAFT' ? 'yellow' : 'gray'}>{a.status}</Badge><ChevronRight size={18} />
  </div>;
}

export default function Assignments() {
  const [status, setStatus] = useState(''), [form, setForm] = useState(null);
  const data = useApi(`/v1/assignments${status ? `?status=${status}` : ''}`, [status]);
  const context = useApi('/v1/calendar/context');
  const nav = useNavigate(), toast = useToast(), errText = useErrorText();
  const selected = useMemo(() => context.data?.find((x) => x.subject_class_id === form?.subjectClassId), [context.data, form?.subjectClassId]);
  const create = async () => { try { const x = await api.post('/v1/assignments', { subjectClassId: form.subjectClassId, termId: form.termId, title: form.title }); setForm(null); nav(`/assignments/${x.id}`); } catch (e) { toast.error(errText(e)); } };
  const openCreate = () => setForm({ subjectClassId: context.data?.[0]?.subject_class_id || '', termId: context.data?.[0]?.terms?.[0]?.id || '', title: '' });
  return <div className="stack">
    <button className="btn btn-soft" style={{alignSelf:'flex-start'}} onClick={() => nav('/self-study')}><BookOpenCheck size={16} /> Tự Ôn Tập</button>
    <PageHead title="Bài giao" sub="Bản nháp có phiên bản bất biến; người nhận giữ nguyên phiên bản tại thời điểm công bố." actions={<div className="stack-sm"><button className="btn btn-primary" onClick={openCreate}><Plus size={16} /> Tạo Bài Giao</button><button className="btn btn-soft" onClick={() => nav('/exams')}><Library size={16} /> Thư Viện Đề</button></div>} />
    <div className="tabs" style={{ alignSelf: 'flex-start' }}>{[['', 'Tất cả'], ['DRAFT', 'Bản nháp'], ['PUBLISHED', 'Đã công bố'], ['CLOSED', 'Đã đóng']].map(([value, label]) => <button key={value} className={`tab ${status === value ? 'active' : ''}`} onClick={() => setStatus(value)}>{label}</button>)}</div>
    {data.loading ? <Spinner /> : data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : !data.data?.length ? <Empty icon={Send} title="Chưa có bài giao" /> : <div className="card list">{data.data.map((a) => <AssignmentRow key={a.id} a={a} />)}</div>}
    <Modal open={!!form} onClose={() => setForm(null)} title="Tạo bài giao nháp">{form && <div className="stack">
      <Field label="Lớp bộ môn"><select className="select" value={form.subjectClassId} onChange={(e) => { const sc = context.data.find((x) => x.subject_class_id === e.target.value); setForm({ ...form, subjectClassId: e.target.value, termId: sc?.terms?.[0]?.id || '' }); }}>{(context.data || []).map((x) => <option key={x.subject_class_id} value={x.subject_class_id}>{x.class_name} · {x.subject_name}</option>)}</select></Field>
      <Field label="Học kỳ"><select className="select" value={form.termId} onChange={(e) => setForm({ ...form, termId: e.target.value })}>{(selected?.terms || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Tiêu đề"><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
      <div className="modal-foot"><button className="btn" onClick={() => setForm(null)}>Hủy</button><AsyncButton className="btn btn-primary" onClick={create} disabled={!form.subjectClassId || !form.termId || !form.title.trim()}>Tạo bản nháp</AsyncButton></div>
    </div>}</Modal>
  </div>;
}
