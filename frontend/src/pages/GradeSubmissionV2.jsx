// Giáo viên chấm một bài nộp: câu trả lời / ảnh bài làm, đáp án, đề xuất AI, nhập điểm từng câu.
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Save, Sparkles } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { AsyncButton, Badge, ErrorBox, Field, fmtDateTime, fmtScore, Lightbox, PageHead, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';
import { SUBMISSION_STATUS } from './AssignmentDetail.jsx';
import AiScanning from '../components/AiScanning.jsx';
import MathText from '../components/MathText.jsx';
import { QuestionIllustration } from './QuestionEditor.jsx';

const keyText = (k) => {
  if (k == null) return null;
  if (typeof k === 'object' && !Array.isArray(k)) return k.text ?? JSON.stringify(k);
  if (Array.isArray(k)) return k.join(', ');
  if (typeof k === 'boolean') return k ? 'Đúng' : 'Sai';
  return String(k);
};
const answerText = (q) => {
  const a = q.answer;
  if (a == null) return null;
  if (typeof a !== 'object') return String(a);
  if (a.choice != null) return `${a.choice}${(q.content.options || []).find((o) => o.id === a.choice) ? `. ${(q.content.options || []).find((o) => o.id === a.choice).text}` : ''}`;
  if (Array.isArray(a.choices)) return a.choices.join(', ');
  if (typeof a.value === 'boolean') return a.value ? 'Đúng' : 'Sai';
  return a.text ?? JSON.stringify(a);
};

export default function GradeSubmissionV2() {
  const { id } = useParams();
  const nav = useNavigate();
  const data = useApi(`/v1/submissions/${id}`, [id]);
  const [scores, setScores] = useState({});
  const [comment, setComment] = useState('');
  const [zoom, setZoom] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const toast = useToast();
  const errText = useErrorText();
  const d = data.data;

  useEffect(() => {
    if (!d) return;
    const init = {};
    for (const q of d.questions) {
      const best = q.scores.teacher || q.scores.ai || q.scores.auto;
      init[q.id] = { score: best ? String(best.score) : '', feedback: best?.feedback || '' };
    }
    setScores(init);
    setComment(d.submission.teacher_comment || '');
  }, [d]);

  if (data.loading) return <Spinner />;
  if (data.error) return <ErrorBox error={data.error} onRetry={data.reload} />;
  const s = d.submission;
  const st = SUBMISSION_STATUS[s.status] || SUBMISSION_STATUS.in_progress;
  const max = d.questions.reduce((n, q) => n + Number(q.max_points || 0), 0);
  const total = d.questions.reduce((n, q) => n + (Number(scores[q.id]?.score) || 0), 0);
  const missing = d.questions.filter((q) => scores[q.id]?.score === '' || scores[q.id]?.score == null).length;
  const over = d.questions.find((q) => Number(scores[q.id]?.score) > Number(q.max_points));

  const aiGrade = async () => {
    setAiBusy(true);
    try { const r = await api.post(`/v1/submissions/${id}/ai-grade`); toast.success(r.photos ? `AI đã đọc ${r.photos} ảnh và đề xuất điểm.` : 'AI đã đề xuất điểm.'); data.reload(); }
    catch (e) { toast.error(errText(e)); } finally { setAiBusy(false); }
  };
  const save = async () => {
    try {
      const r = await api.put(`/v1/submissions/${id}/grade`, {
        scores: d.questions.map((q) => ({ questionId: q.id, score: Number(scores[q.id].score), feedback: scores[q.id].feedback || null })),
        comment: comment || null,
        expectedRevision: Number(s.current_revision),
      });
      toast.success(`Đã chốt điểm ${fmtScore(r.final_score)}/${fmtScore(r.max_score)}. Học sinh và phụ huynh đã nhận thông báo.`);
      if (d.next_id) nav(`/grading/submissions/${d.next_id}`); else data.reload();
    } catch (e) { toast.error(errText(e)); }
  };

  // Lưu điểm đã nhập nhưng CHƯA chốt: giáo viên chốt sau bằng nút "Chấm điểm" ở danh sách bài nộp.
  const saveDraft = async () => {
    try {
      const r = await api.put(`/v1/submissions/${id}/scores`, {
        scores: d.questions.filter((q) => scores[q.id]?.score !== '' && scores[q.id]?.score != null && !(q.scores.auto && !q.scores.teacher && Number(scores[q.id].score) === q.scores.auto.score && (scores[q.id].feedback || '') === (q.scores.auto.feedback || '')))
          .map((q) => ({ questionId: q.id, score: Number(scores[q.id].score), feedback: scores[q.id].feedback || null })),
        comment: comment || null,
        expectedRevision: Number(s.current_revision),
      });
      toast.success(`Đã lưu điểm${r.saved ? ` ${r.saved} câu` : ''} (chưa chốt). Chọn bài ở danh sách và bấm "Chấm điểm" để ghi nhận.`);
      if (d.next_id) nav(`/grading/submissions/${d.next_id}`); else data.reload();
    } catch (e) { toast.error(errText(e)); }
  };

  return (
    <div className="stack" style={{ maxWidth: 960 }}>
      <PageHead
        back={`/assignments/${d.assignment.id}`}
        title={`${d.student.full_name} · ${d.assignment.title}`}
        sub={`${d.student.student_code} · lần nộp ${s.current_revision} · ${fmtDateTime(s.submitted_at)}${s.is_late ? ' · nộp muộn' : ''}${d.version?.submitted_by_type === 'parent' ? ` · phụ huynh ${d.version.submitted_by_name} nộp thay` : ''}`}
        actions={<div className="row">
          <button className="btn btn-ghost btn-icon" disabled={!d.prev_id} onClick={() => nav(`/grading/submissions/${d.prev_id}`)}><ChevronLeft size={18} /></button>
          <Badge tone={st.tone}>{st.text}</Badge>
          <button className="btn btn-ghost btn-icon" disabled={!d.next_id} onClick={() => nav(`/grading/submissions/${d.next_id}`)}><ChevronRight size={18} /></button>
        </div>}
      />
      <AiScanning open={aiBusy} images={(d.version?.files || []).map((f) => f.url)} />
      {s.ai_error && <div className="form-error">Lần chấm AI trước bị lỗi: {s.ai_error}</div>}
      {d.version?.files?.length > 0 && (
        <div className="card stack-sm">
          <b>Ảnh bài làm ({d.version.files.length})</b>
          <div className="grid-2 grade-photos">{d.version.files.map((f) => <img key={f.id} src={f.url} alt={f.name} onClick={() => setZoom(f.url)} />)}</div>
        </div>
      )}
      <div className="row-wrap">
        <AsyncButton className="btn btn-gradient" onClick={aiGrade} disabled={s.status === 'ai_processing'}><Sparkles size={16} /> {d.questions.some((q) => q.scores.ai) ? 'AI chấm lại' : 'AI chấm bài này'}</AsyncButton>
        <span className="xs muted">AI đọc câu trả lời và ảnh bài làm, đề xuất điểm từng câu. Bạn kiểm tra, sửa nếu cần rồi chốt điểm.</span>
      </div>
      {d.questions.map((q, i) => {
        const ai = q.scores.ai;
        const auto = q.scores.auto;
        return (
          <div className="card stack-sm" key={q.id}>
            <div className="row between"><b>Câu {i + 1} <span className="xs muted">· tối đa {fmtScore(q.max_points)} điểm</span></b>{auto && <Badge tone={auto.score > 0 ? 'green' : 'red'}>Tự chấm {fmtScore(auto.score)}</Badge>}</div>
            <MathText as="div" className="pre-wrap small" text={q.content.text} />
            {q.content.illustration && <QuestionIllustration value={q.content.illustration} />}
            {(q.content.options || []).length > 0 && <div className="xs muted row-wrap" style={{ gap: 14 }}>{q.content.options.map((o) => <span key={o.id}>{o.id}. <MathText text={o.text} /></span>)}</div>}
            <div className="grid-2">
              <div className="card-flat small" style={{ padding: 10 }}><div className="xs muted">Bài làm</div><div className="pre-wrap">{answerText(q) ?? <i className="muted">{d.version?.files?.length ? 'Xem ảnh bài làm' : 'Không trả lời'}</i>}</div></div>
              <div className="card-flat small" style={{ padding: 10 }}><div className="xs muted">Đáp án / hướng dẫn chấm</div><MathText as="div" className="pre-wrap" text={`${keyText(q.answer_key) || '—'}${q.rubric ? `\n${typeof q.rubric === 'string' ? q.rubric : JSON.stringify(q.rubric)}` : ''}`} /></div>
            </div>
            {ai && (
              <div className="ai-box small">
                <b className="row"><Sparkles size={14} /> AI đề xuất {fmtScore(ai.score)}/{fmtScore(q.max_points)}</b>
                {ai.details?.extracted_answer && <div className="xs">Đọc được: {ai.details.extracted_answer}</div>}
                {ai.feedback && <MathText as="div" className="xs pre-wrap" text={ai.feedback} />}
              </div>
            )}
            <div className="grid-2">
              <Field label="Điểm" required><input className="input" type="number" step="0.25" min="0" max={q.max_points} value={scores[q.id]?.score ?? ''} onChange={(e) => setScores((v) => ({ ...v, [q.id]: { ...v[q.id], score: e.target.value } }))} /></Field>
              <Field label="Nhận xét cho học sinh"><input className="input" value={scores[q.id]?.feedback ?? ''} onChange={(e) => setScores((v) => ({ ...v, [q.id]: { ...v[q.id], feedback: e.target.value } }))} /></Field>
            </div>
          </div>
        );
      })}
      <div className="card stack-sm">
        <Field label="Nhận xét chung"><textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        {over && <div className="form-error">Câu {d.questions.indexOf(over) + 1}: điểm vượt quá {fmtScore(over.max_points)}.</div>}
      </div>
      <div className="sticky-bottom stack-sm">
        {s.status !== 'graded' && (
          <AsyncButton className="btn btn-soft btn-block" onClick={saveDraft} disabled={!!over || s.status === 'ai_processing'}>
            Lưu điểm, chưa chốt{d.next_id ? ' và sang bài tiếp' : ''}
          </AsyncButton>
        )}
        <AsyncButton className="btn btn-primary btn-lg btn-block" onClick={save} disabled={missing > 0 || !!over || s.status === 'ai_processing'}>
          <Save size={18} /> {missing > 0 ? `Còn ${missing} câu chưa có điểm` : `Chốt điểm ${fmtScore(total)}/${fmtScore(max)}${d.next_id ? ' và sang bài tiếp' : ''}`}
        </AsyncButton>
      </div>
      {zoom && <Lightbox src={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}
