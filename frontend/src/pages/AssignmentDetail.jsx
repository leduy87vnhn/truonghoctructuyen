import { useEffect, useState } from 'react';
import { CheckCheck, ChevronRight, Image as ImageIcon, Plus, Save, Send, Sparkles } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { AsyncButton, Badge, Empty, ErrorBox, Field, fmtDateTime, fmtScore, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../ui.jsx';

export const SUBMISSION_STATUS = {
  in_progress: { tone: 'gray', text: 'Chưa nộp' },
  submitted: { tone: 'yellow', text: 'Chờ chấm' },
  ai_processing: { tone: 'sky', text: 'AI đang chấm' },
  ai_suggested: { tone: 'pink', text: 'AI đã đề xuất — chờ duyệt' },
  graded: { tone: 'green', text: 'Đã chấm' },
};

function DraftEditor({ assignment }) {
  const { id } = useParams();
  const eligible = useApi(`/v1/assignments/${id}/eligible-recipients`);
  const [instructions, setInstructions] = useState('');
  const [questions, setQuestions] = useState([]);
  const [due, setDue] = useState('');
  const toast = useToast();
  const errText = useErrorText();
  const a = assignment.data;
  const current = a.versions[0];
  useEffect(() => {
    setInstructions(current?.content?.instructions || '');
    setQuestions((a.questions || []).filter((q) => q.version_id === current?.id).map((q) => ({ stableKey: q.stable_key, text: q.content?.text || '', maxPoints: q.max_points || 1, answer: q.answer_key?.text || '', rubric: typeof q.rubric === 'string' ? q.rubric : '' })));
  }, [a]);
  const save = async () => {
    try {
      await api.put(`/v1/assignments/${id}/draft`, {
        baseVersion: Number(current.version),
        content: { blocks: questions.map((q) => ({ type: 'question', data: { text: q.text } })), instructions },
        questions: questions.map((q) => ({ stableKey: q.stableKey, content: { text: q.text }, maxPoints: Number(q.maxPoints), answerKey: q.answer ? { text: q.answer } : null, rubric: q.rubric || null })),
      });
      toast.success('Đã lưu phiên bản mới.');
      assignment.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const publish = async () => {
    try {
      await api.post(`/v1/assignments/${id}/publish`, { versionId: current.id, recipientEnrollmentIds: (eligible.data || []).map((x) => x.enrollment_id), dueAt: due ? new Date(due).toISOString() : null, latePolicy: 'ALLOW_MARK_LATE' });
      toast.success('Đã công bố bài giao. Học sinh và phụ huynh đã nhận thông báo.');
      assignment.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const setQ = (i, k, v) => setQuestions((list) => list.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  return <>
    <div className="card stack">
      <Field label="Hướng dẫn"><textarea className="textarea" value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
      <div className="row between"><b>Câu hỏi</b><button className="btn btn-sm" onClick={() => setQuestions((v) => [...v, { text: '', maxPoints: 1, answer: '', rubric: '' }])}><Plus size={15} /> Thêm câu</button></div>
      {questions.length === 0 ? <Empty title="Chưa có câu hỏi" /> : questions.map((q, i) => (
        <div className="card-flat stack-sm" key={q.stableKey || i}>
          <Field label={`Câu ${i + 1}`} required><textarea className="textarea" value={q.text} onChange={(e) => setQ(i, 'text', e.target.value)} /></Field>
          <div className="grid-2">
            <Field label="Điểm tối đa" required><input className="input" type="number" min="0" value={q.maxPoints} onChange={(e) => setQ(i, 'maxPoints', e.target.value)} /></Field>
            <Field label="Đáp án (riêng tư)"><input className="input" value={q.answer} onChange={(e) => setQ(i, 'answer', e.target.value)} /></Field>
          </div>
          <Field label="Hướng dẫn chấm (riêng tư, dùng cho AI)"><input className="input" value={q.rubric} onChange={(e) => setQ(i, 'rubric', e.target.value)} /></Field>
        </div>
      ))}
      <AsyncButton className="btn btn-primary" onClick={save}><Save size={16} /> Lưu phiên bản mới</AsyncButton>
    </div>
    <div className="card stack-sm">
      <b>Công bố cho {(eligible.data || []).length} học sinh</b>
      <Field label="Hạn nộp"><input className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <AsyncButton className="btn btn-primary" onClick={publish} disabled={!eligible.data?.length || !questions.length}><Send size={16} /> Xác nhận và công bố</AsyncButton>
    </div>
  </>;
}

export function AssignmentSubmissions({ assignmentId }) {
  const list = useApi(`/v1/assignments/${assignmentId}/submissions`);
  const [filter, setFilter] = useState('todo');
  const nav = useNavigate();
  const toast = useToast();
  const errText = useErrorText();
  const confirm = useConfirm();
  const rows = list.data?.submissions || [];
  const count = (s) => rows.filter((x) => x.status === s).length;
  const processing = count('ai_processing');
  useEffect(() => {
    if (!processing) return undefined;
    const t = setInterval(list.reload, 4000);
    return () => clearInterval(t);
  }, [processing]);
  if (list.loading && !list.data) return <Spinner />;
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  const submitted = rows.filter((x) => Number(x.current_revision) > 0).length;
  const shown = rows.filter((x) => (filter === 'todo' ? ['submitted', 'ai_suggested', 'ai_processing'].includes(x.status) : filter === 'graded' ? x.status === 'graded' : filter === 'missing' ? !Number(x.current_revision) : true));
  const aiAll = async () => {
    if (!(await confirm({ title: 'AI chấm tất cả', message: `AI sẽ đọc câu trả lời và ảnh bài làm của ${count('submitted')} bài đang chờ chấm, rồi đề xuất điểm. Bạn duyệt lại trước khi điểm thành chính thức.` }))) return;
    try { const r = await api.post(`/v1/assignments/${assignmentId}/ai-grade-all`); toast.success(`AI đang chấm ${r.queued} bài…`); list.reload(); } catch (e) { toast.error(errText(e)); }
  };
  const approveAll = async () => {
    if (!(await confirm({ title: 'Duyệt điểm AI', message: `Chốt điểm AI đề xuất cho ${count('ai_suggested')} bài. Điểm sẽ lên bảng điểm và học sinh, phụ huynh nhận thông báo.` }))) return;
    try { const r = await api.post(`/v1/assignments/${assignmentId}/approve-ai`, {}); toast.success(`Đã duyệt ${r.approved} bài.`); list.reload(); } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div className="stack">
      <div className="grid-4">
        {[['Đã nộp', `${submitted}/${rows.length}`], ['Chờ chấm', count('submitted')], ['AI đề xuất', count('ai_suggested') + processing], ['Đã chấm', count('graded')]].map(([l, v]) => (
          <div className="card center" key={l}><div className="stat-val">{v}</div><div className="xs muted">{l}</div></div>
        ))}
      </div>
      <div className="row-wrap">
        <AsyncButton className="btn btn-gradient" onClick={aiAll} disabled={!count('submitted')}><Sparkles size={16} /> AI chấm tất cả ({count('submitted')})</AsyncButton>
        <AsyncButton className="btn btn-primary" onClick={approveAll} disabled={!count('ai_suggested')}><CheckCheck size={16} /> Duyệt tất cả điểm AI ({count('ai_suggested')})</AsyncButton>
        {processing > 0 && <span className="small muted row"><Spinner small /> AI đang chấm {processing} bài…</span>}
      </div>
      <div className="tabs" style={{ alignSelf: 'flex-start' }}>
        {[['todo', 'Cần chấm'], ['graded', 'Đã chấm'], ['missing', 'Chưa nộp'], ['all', 'Tất cả']].map(([k, l]) => <button key={k} className={`tab ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {!shown.length ? <Empty title="Không có bài nào" /> : (
        <div className="card list">
          {shown.map((x) => {
            const st = SUBMISSION_STATUS[x.status] || SUBMISSION_STATUS.in_progress;
            const has = Number(x.current_revision) > 0;
            return (
              <div className={`list-item ${has ? 'clickable' : ''}`} key={x.student_id} onClick={() => has && nav(`/grading/submissions/${x.id}`)}>
                <div className="grow">
                  <div className="bold">{x.full_name} <span className="xs muted">{x.student_code}</span></div>
                  <div className="xs muted">
                    {has ? `Nộp ${fmtDateTime(x.submitted_at)}${x.is_late ? ' · muộn' : ''}${x.submitted_by_type === 'parent' ? ' · phụ huynh nộp' : ''}` : 'Chưa nộp'}
                    {x.photo_count > 0 && <> · <ImageIcon size={12} /> {x.photo_count} ảnh</>}
                    {x.ai_error && <span style={{ color: 'var(--red)' }}> · Lỗi AI: {x.ai_error}</span>}
                  </div>
                </div>
                {x.status === 'graded' ? <b>{fmtScore(x.final_score)}/{fmtScore(x.max_score)}</b> : <Badge tone={st.tone}>{st.text}</Badge>}
                {has && <ChevronRight size={18} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AssignmentDetail() {
  const { id } = useParams();
  const assignment = useApi(`/v1/assignments/${id}`, [id]);
  if (assignment.loading) return <Spinner />;
  if (assignment.error) return <ErrorBox error={assignment.error} onRetry={assignment.reload} />;
  const a = assignment.data;
  const current = a.versions[0];
  return (
    <div className="stack">
      <PageHead back title={a.title} sub={`Phiên bản ${current?.version || 1} · ${a.due_at ? `hạn ${fmtDateTime(a.due_at)}` : 'chưa đặt hạn'}`} actions={<Badge tone={a.status === 'PUBLISHED' ? 'green' : 'yellow'}>{a.status === 'PUBLISHED' ? 'Đã công bố' : a.status === 'DRAFT' ? 'Bản nháp' : a.status}</Badge>} />
      {a.status === 'DRAFT' ? <DraftEditor assignment={assignment} /> : <AssignmentSubmissions assignmentId={id} />}
    </div>
  );
}
