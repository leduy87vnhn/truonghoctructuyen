import { useMemo, useRef, useState } from 'react';
import { BookOpenCheck, ChevronRight, FileUp, Library, Plus, Send, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { AsyncButton, Badge, Empty, ErrorBox, Field, fmtDateTime, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';
import AssignmentShareQr from '../components/AssignmentShareQr.jsx';

export function AssignmentRow({ a, hideClass }) {
  const nav = useNavigate();
  return <div className="list-item clickable assignment-list-row" onClick={() => nav(`/assignments/${a.id}`)}>
    <div className="grow"><div className="bold">{a.title}</div><div className="small muted">{!hideClass && a.class_name ? `${a.class_name} · ` : ''}{a.subject_name || ''}</div><div className="xs muted">{a.due_at ? `Hạn ${fmtDateTime(a.due_at)}` : 'Chưa đặt hạn'} · {a.submitted || a.submitted_count || 0}/{a.assigned || a.student_count || 0} đã nộp</div></div>
    <div className="assignment-list-meta">
      {a.content_origin === 'AI' && <span title="Nội dung được tạo bằng AI"><Badge tone="pink"><Sparkles size={12} /> AI</Badge></span>}
      {a.status === 'PUBLISHED' && a.public_token && <span title="Mã QR để chia sẻ bài giao"><AssignmentShareQr token={a.public_token} title={a.title} compact /></span>}
      <span title="Trạng thái bài giao"><Badge tone={a.status === 'PUBLISHED' ? 'green' : a.status === 'DRAFT' ? 'yellow' : 'gray'}>{a.status}</Badge></span>
    </div><ChevronRight size={18} />
  </div>;
}

export default function Assignments() {
  const [status, setStatus] = useState(''), [form, setForm] = useState(null);
  const [creating, setCreating] = useState(false);
  const fileInput = useRef(null);
  const data = useApi(`/v1/assignments${status ? `?status=${status}` : ''}`, [status]);
  const context = useApi('/v1/calendar/context');
  const nav = useNavigate(), toast = useToast(), errText = useErrorText();
  const selected = useMemo(() => context.data?.find((x) => x.subject_class_id === form?.subjectClassId), [context.data, form?.subjectClassId]);
  const create = async () => {
    if (creating) return;
    setCreating(true);
    try {
      let questions = [], title = form.title;
      if (form.mode === 'upload') {
        const payload = new FormData();
        form.files.forEach((file) => payload.append('files', file));
        const result = await api.upload('/ai/import-assignment', payload);
        questions = result.questions || [];
        title ||= result.title;
      } else if (form.mode === 'ai') {
        const result = await api.post('/ai/generate-questions', {
          subject: selected?.subject_name, gradeLevel: String(form.gradeLevel), topic: form.topic,
          type: form.questionType, difficultyCounts: { recognition: Number(form.count), comprehension: 0, application_low: 0, application_high: 0 },
          plainText: true,
        });
        questions = Array.isArray(result) ? result : result.questions || [];
      }
      if (form.mode !== 'manual' && !questions.length) throw new Error('AI chưa tạo được câu hỏi. Vui lòng thử lại.');
      const items = questions.map((q) => ({
        text: [typeof q.content === 'string' ? q.content : q.content?.text || '', ...(q.options || []).map((option, index) => `${option.id || option.key || String.fromCharCode(65 + index)}. ${option.text}`)].filter(Boolean).join('\n'),
        maxPoints: Number(q.points) || 1,
        answer: q.correct_answer == null ? '' : Array.isArray(q.correct_answer) ? q.correct_answer.join(' hoặc ') : typeof q.correct_answer === 'boolean' ? (q.correct_answer ? 'Đúng' : 'Sai') : typeof q.correct_answer === 'string' ? q.correct_answer : JSON.stringify(q.correct_answer),
        rubric: q.rubric || q.explanation || '',
      })).filter((q) => q.text);
      const x = await api.post('/v1/assignments', { subjectClassId: form.subjectClassId, termId: form.termId, title: title || form.topic?.slice(0, 150) || 'Bài giao mới', contentOrigin: form.mode === 'ai' ? 'AI' : 'USER', questions: items });
      setForm(null); nav(`/assignments/${x.id}`);
    } catch (e) { toast.error(errText(e)); } finally { setCreating(false); }
  };
  const openCreate = (mode = 'manual') => setForm({ subjectClassId: context.data?.[0]?.subject_class_id || '', termId: context.data?.[0]?.terms?.[0]?.id || '', title: '', mode, files: [], gradeLevel: 8, topic: '', questionType: 'short_answer', count: 5 });
  return <div className="stack">
    <button className="btn btn-soft" title="Làm đề ôn tập theo lớp và môn học" style={{alignSelf:'flex-start'}} onClick={() => nav('/self-study')}><BookOpenCheck size={16} /> Tự Ôn Tập</button>
    <PageHead title="Giao bài" sub="Tạo bài tập hoặc bài kiểm tra và theo dõi kết quả của lớp." actions={<div className="row-wrap"><button title="Tạo bài giao thủ công hoặc bằng AI" className="btn btn-primary" onClick={() => openCreate()}><Plus size={16} /> Tạo Bài Giao</button><button title="Đọc bài giao từ DOCX, PDF hoặc ảnh" className="btn btn-soft" onClick={() => openCreate('upload')}><FileUp size={16} /> Tải Bài Giao</button><button title="Tìm và chọn đề đã có" className="btn btn-soft" onClick={() => nav('/exams')}><Library size={16} /> Thư Viện Đề</button></div>} />
    <div className="tabs" style={{ alignSelf: 'flex-start' }}>{[['', 'Tất cả'], ['DRAFT', 'Bản nháp'], ['PUBLISHED', 'Đã công bố'], ['CLOSED', 'Đã đóng']].map(([value, label]) => <button key={value} title={`Lọc bài giao: ${label}`} className={`tab ${status === value ? 'active' : ''}`} onClick={() => setStatus(value)}>{label}</button>)}</div>
    {data.loading ? <Spinner /> : data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : !data.data?.length ? <Empty icon={Send} title="Chưa có bài giao" /> : <div className="card list">{data.data.map((a) => <AssignmentRow key={a.id} a={a} />)}</div>}
    <Modal open={!!form} onClose={() => setForm(null)} title="Tạo bài giao nháp">{form && <div className="stack">
      <div className="tabs"><button type="button" title="Nhập từng câu hỏi và đáp án bằng tay" className={`tab ${form.mode === 'manual' ? 'active' : ''}`} onClick={() => setForm({ ...form, mode: 'manual' })}>Thủ Công</button><button type="button" title="AI tạo câu hỏi và đáp án theo chủ đề" className={`tab ${form.mode === 'ai' ? 'active' : ''}`} onClick={() => setForm({ ...form, mode: 'ai' })}>AI Tự Động</button><button type="button" title="AI đọc file bài giao và trích xuất câu hỏi" className={`tab ${form.mode === 'upload' ? 'active' : ''}`} onClick={() => setForm({ ...form, mode: 'upload' })}>Tải Bài Giao</button></div>
      <Field label="Lớp bộ môn"><select className="select" value={form.subjectClassId} onChange={(e) => { const sc = context.data.find((x) => x.subject_class_id === e.target.value); setForm({ ...form, subjectClassId: e.target.value, termId: sc?.terms?.[0]?.id || '' }); }}>{(context.data || []).map((x) => <option key={x.subject_class_id} value={x.subject_class_id}>{x.class_name} · {x.subject_name}</option>)}</select></Field>
      <Field label="Học kỳ"><select className="select" value={form.termId} onChange={(e) => setForm({ ...form, termId: e.target.value })}>{(selected?.terms || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Tiêu đề"><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
      {form.mode === 'ai' && <><Field label="Khối lớp"><input className="input" type="number" min="1" max="12" value={form.gradeLevel} onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })} /></Field><Field label="Nội dung kiến thức"><textarea className="textarea" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} /></Field><Field label="Loại câu hỏi"><select className="select" value={form.questionType} onChange={(e) => setForm({ ...form, questionType: e.target.value })}><option value="short_answer">Trả lời ngắn</option><option value="essay">Tự luận</option><option value="single_choice">Trắc nghiệm</option><option value="true_false">Đúng sai</option></select></Field><Field label="Số câu"><input className="input" type="number" min="1" max="20" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></Field></>}
      {form.mode === 'upload' && <Field label="DOCX, PDF hoặc ảnh (có thể chọn nhiều ảnh)"><input ref={fileInput} className="input" type="file" accept=".docx,.pdf,image/jpeg,image/png,image/webp" multiple onChange={(e) => setForm({ ...form, files: [...e.target.files] })} /></Field>}
      <div className="modal-foot"><button title="Đóng biểu mẫu" className="btn" onClick={() => setForm(null)}>Hủy</button><AsyncButton title="Tạo bản nháp để kiểm tra trước khi công bố" className="btn btn-primary" onClick={create} disabled={creating || !form.subjectClassId || !form.termId || (form.mode === 'manual' && !form.title.trim()) || (form.mode === 'ai' && !form.topic.trim()) || (form.mode === 'upload' && !form.files.length)}>{creating ? 'Đang xử lý…' : 'Tạo bản nháp'}</AsyncButton></div>
    </div>}</Modal>
  </div>;
}
