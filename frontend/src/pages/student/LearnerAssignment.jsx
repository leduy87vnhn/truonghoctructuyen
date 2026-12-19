// Màn hình làm bài / nộp bài dùng chung cho học sinh và phụ huynh (nộp thay con).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus, Send, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import { QuestionIllustration } from '../QuestionEditor.jsx';
import { AsyncButton, Badge, ErrorBox, fmtDateTime, fmtScore, Lightbox, PageHead, Spinner, useConfirm, useErrorText, useToast } from '../../ui.jsx';
import MathText from '../../components/MathText.jsx';

const TYPE_LABEL = { single_choice: 'Trắc nghiệm', multiple_choice: 'Nhiều đáp án', true_false: 'Đúng / Sai', short_answer: 'Trả lời ngắn', essay: 'Tự luận' };

export const statusOf = (a) => {
  if (a.result || a.submission_status === 'graded') return { tone: 'green', text: 'Đã chấm' };
  if (Number(a.current_revision) > 0) return { tone: 'sky', text: `Đã nộp${Number(a.current_revision) > 1 ? ` (lần ${a.current_revision})` : ''}` };
  if (a.due_at && new Date(a.due_at) < new Date()) return { tone: 'red', text: 'Quá hạn' };
  return { tone: 'yellow', text: 'Chưa nộp' };
};

const fromSaved = (content) => (content && typeof content === 'object' ? content : content == null ? undefined : { text: String(content) });
const isAnswered = (v) => v && (v.choice != null || (Array.isArray(v.choices) && v.choices.length) || typeof v.value === 'boolean' || (typeof v.text === 'string' && v.text.trim()));

function AnswerInput({ q, value, onChange, disabled }) {
  const type = q.content.type;
  const options = q.content.options || [];
  if (type === 'single_choice') {
    return <div className="stack-sm">{options.map((o) => (
      <label key={o.id} className={`choice ${value?.choice === o.id ? 'active' : ''}`}>
        <input type="radio" name={q.id} disabled={disabled} checked={value?.choice === o.id} onChange={() => onChange({ choice: o.id })} />
        <b>{o.id}.</b> <MathText className="pre-wrap" text={o.text} />
      </label>
    ))}</div>;
  }
  if (type === 'multiple_choice') {
    const picked = new Set(value?.choices || []);
    return <div className="stack-sm">{options.map((o) => (
      <label key={o.id} className={`choice ${picked.has(o.id) ? 'active' : ''}`}>
        <input type="checkbox" disabled={disabled} checked={picked.has(o.id)} onChange={(e) => {
          const next = new Set(picked);
          if (e.target.checked) next.add(o.id); else next.delete(o.id);
          onChange({ choices: [...next].sort() });
        }} />
        <b>{o.id}.</b> <MathText className="pre-wrap" text={o.text} />
      </label>
    ))}</div>;
  }
  if (type === 'true_false') {
    return <div className="row">{[[true, 'Đúng'], [false, 'Sai']].map(([v, l]) => (
      <label key={l} className={`choice ${value?.value === v ? 'active' : ''}`}>
        <input type="radio" name={q.id} disabled={disabled} checked={value?.value === v} onChange={() => onChange({ value: v })} /> {l}
      </label>
    ))}</div>;
  }
  if (type === 'short_answer') {
    return <input className="input" disabled={disabled} value={value?.text || ''} onChange={(e) => onChange({ text: e.target.value })} placeholder="Nhập câu trả lời" />;
  }
  return <textarea className="textarea" disabled={disabled} value={value?.text || ''} onChange={(e) => onChange({ text: e.target.value })} placeholder="Trình bày bài làm (hoặc chụp ảnh bài làm trên giấy ở cuối trang)" />;
}

/**
 * @param data      chi tiết bài giao (API cổng học sinh / phụ huynh)
 * @param submitUrl đường dẫn API nộp bài
 * @param canSubmit có được nộp không (phụ huynh cần quyền nộp bài)
 */
export default function LearnerAssignment({ item, submitUrl, uploadUrl, submitExtra = {}, canSubmit = true, allowResubmit = false, back = '/s', who }) {
  const [answers, setAnswers] = useState({});
  const [photos, setPhotos] = useState([]); // [{id,url,name}]
  const [uploading, setUploading] = useState(false);
  const [zoom, setZoom] = useState(null);
  const fileRef = useRef(null);
  const toast = useToast();
  const errText = useErrorText();
  const confirm = useConfirm();
  const a = item.data;

  useEffect(() => {
    const saved = a?.latestSubmission?.answers || [];
    setAnswers(Object.fromEntries(saved.map((x) => [x.questionId, fromSaved(x.content)])));
    setPhotos([]);
  }, [a?.id, a?.current_revision]);

  const answeredCount = useMemo(() => (a?.questions || []).filter((q) => isAnswered(answers[q.id])).length, [a, answers]);
  if (item.loading) return <Spinner />;
  if (item.error) return <ErrorBox error={item.error} onRetry={item.reload} />;

  const graded = Boolean(a.result) || a.submission_status === 'graded';
  const blocked = a.due_at && new Date() > new Date(a.due_at) && a.late_policy === 'BLOCK';
  const locked = (graded && !allowResubmit) || blocked || !canSubmit || a.status === 'CLOSED';
  const st = statusOf(a);
  const total = a.questions.reduce((n, q) => n + Number(q.max_points || 0), 0);

  const upload = async (files) => {
    if (!files?.length) return;
    const fd = new FormData();
    for (const f of files) fd.append('images', f);
    setUploading(true);
    try {
      if (submitExtra.accessToken) fd.append('accessToken', submitExtra.accessToken);
      const out = await api.upload(uploadUrl || `/v1/portal/submissions/${a.submission_id}/files`, fd);
      setPhotos((p) => [...p, ...out]);
    } catch (e) { toast.error(errText(e)); }
    finally { setUploading(false); }
  };

  const submit = async () => {
    const list = a.questions.filter((q) => isAnswered(answers[q.id])).map((q) => ({ questionId: q.id, content: answers[q.id] }));
    if (!list.length && !photos.length) return toast.error('Hãy trả lời ít nhất một câu hoặc chụp ảnh bài làm.');
    const missing = a.questions.length - list.length;
    const message = [
      photos.length ? `Nộp kèm ${photos.length} ảnh bài làm.` : null,
      missing > 0 && !photos.length ? `Còn ${missing} câu chưa trả lời.` : null,
      'Sau khi nộp, giáo viên sẽ chấm và bạn sẽ nhận thông báo điểm.',
    ].filter(Boolean).join(' ');
    if (!(await confirm({ title: 'Nộp bài', message }))) return;
    try {
      await api.post(submitUrl, { answers: list, fileIds: photos.map((p) => p.id), ...submitExtra });
      toast.success('Đã nộp bài. Điểm sẽ có sau khi giáo viên chấm.');
      item.reload();
    } catch (e) { toast.error(errText(e)); }
  };

  return (
    <div className="stack">
      <PageHead back={back} title={a.title} sub={[who, a.class_name, a.due_at ? `Hạn ${fmtDateTime(a.due_at)}` : 'Không có hạn', `${a.questions.length} câu · ${fmtScore(total)} điểm`].filter(Boolean).join(' · ')} actions={<Badge tone={st.tone}>{st.text}</Badge>} />

      {a.result && (
        <div className="card stack-sm" style={{ borderLeft: '4px solid var(--green)' }}>
          <div className="row between"><b className="row"><CheckCircle2 size={18} color="var(--green)" /> Kết quả</b><span className="bold" style={{ fontSize: '1.4rem' }}>{fmtScore(a.result.final_score)}/{fmtScore(a.result.max_score)}</span></div>
          {a.result.comment && <div className="small pre-wrap">Nhận xét của giáo viên: {a.result.comment}</div>}
        </div>
      )}
      {a.content?.instructions && <div className="card small pre-wrap">{a.content.instructions}</div>}

      {a.questions.map((q, i) => {
        const r = a.result?.questions?.[q.id];
        return (
          <div className="card stack-sm" key={q.id}>
            <div className="row between">
              <b>Câu {i + 1} <span className="xs muted">· {TYPE_LABEL[q.content.type] || 'Câu hỏi'} · {fmtScore(q.max_points)} điểm</span></b>
              {r && <Badge tone={Number(r.score) >= Number(q.max_points) ? 'green' : Number(r.score) > 0 ? 'yellow' : 'red'}>{fmtScore(r.score)}/{fmtScore(q.max_points)}</Badge>}
            </div>
            <MathText as="div" className="pre-wrap" text={q.content.text} />
            {q.content.illustration && <QuestionIllustration value={q.content.illustration} />}
            <AnswerInput q={q} value={answers[q.id]} disabled={locked} onChange={(v) => setAnswers((s) => ({ ...s, [q.id]: v }))} />
            {r?.feedback && <div className="xs muted pre-wrap">💬 {r.feedback}</div>}
          </div>
        );
      })}

      {(a.latestSubmission?.files?.length > 0) && (
        <div className="card stack-sm">
          <b>Ảnh bài làm đã nộp (lần {a.latestSubmission.revision})</b>
          <div className="row-wrap">{a.latestSubmission.files.map((f) => <img key={f.id} src={f.url} alt={f.name} className="thumb" onClick={() => setZoom(f.url)} />)}</div>
        </div>
      )}

      {!locked && (
        <div className="card stack-sm">
          <b className="row"><Camera size={18} /> Chụp / tải ảnh bài làm trên giấy (không bắt buộc)</b>
          <p className="xs muted">Có thể làm bài vào vở rồi chụp ảnh nộp thay cho việc gõ câu trả lời. Tối đa 10 ảnh mỗi lần.</p>
          <div className="row-wrap">
            {photos.map((p) => (
              <div key={p.id} className="thumb-wrap">
                <img src={p.url} alt={p.name} className="thumb" onClick={() => setZoom(p.url)} />
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setPhotos((x) => x.filter((y) => y.id !== p.id))} aria-label="Xóa ảnh"><Trash2 size={14} /></button>
              </div>
            ))}
            <button className="btn btn-soft" onClick={() => fileRef.current.click()} disabled={uploading}>{uploading ? <Spinner small /> : <ImagePlus size={18} />} Thêm ảnh</button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { upload([...e.target.files]); e.target.value = ''; }} />
        </div>
      )}

      {a.status === 'CLOSED' ? <div className="form-error">Giáo viên đã chốt điểm bài này nên không thể nộp bài nữa.</div> : graded && !allowResubmit ? null : blocked ? <div className="form-error">Đã quá hạn và bài không cho phép nộp muộn.</div> : !canSubmit ? (
        <div className="form-error">Bạn chưa được giáo viên cấp quyền nộp bài thay con.</div>
      ) : (
        <div className="sticky-bottom stack-sm">
          <div className="xs muted center">Đã trả lời {answeredCount}/{a.questions.length} câu{photos.length ? ` · ${photos.length} ảnh` : ''}</div>
          <AsyncButton className="btn btn-primary btn-lg btn-block" onClick={submit} disabled={!a.submission_id || uploading}><Send size={18} /> {Number(a.current_revision) > 0 ? 'Nộp lại' : 'Nộp bài'}</AsyncButton>
        </div>
      )}
      {zoom && <Lightbox src={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

/** Một dòng trong danh sách bài (học sinh / phụ huynh). */
export function AssignmentListItem({ x, onClick }) {
  const st = x.submission_status === 'graded' ? { tone: 'green', text: `Đã chấm ${fmtScore(x.final_score)}/${fmtScore(x.max_score)}` } : statusOf(x);
  return (
    <div className="list-item clickable" onClick={onClick}>
      <div className="grow">
        <b>{x.title}</b>
        <div className="small muted">{x.class_name} · {x.subject_name}</div>
        <div className="xs muted">{x.due_at ? `Hạn ${fmtDateTime(x.due_at)}` : 'Không có hạn'}{x.is_late ? ' · nộp muộn' : ''}</div>
      </div>
      <Badge tone={st.tone}>{st.text}</Badge>
    </div>
  );
}
