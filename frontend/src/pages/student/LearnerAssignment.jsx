// Màn hình làm bài / nộp bài dùng chung cho học sinh và phụ huynh (nộp thay con).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus, Send, Sparkles, Trash2, TrendingDown, TrendingUp, Trophy } from 'lucide-react';
import { api } from '../../api.js';
import { QuestionIllustration } from '../QuestionEditor.jsx';
import { AsyncButton, Badge, ErrorBox, fmtDateTime, fmtScore, Lightbox, PageHead, Spinner, useConfirm, useErrorText, useToast } from '../../ui.jsx';
import MathText from '../../components/MathText.jsx';

const TYPE_LABEL = { single_choice: 'Trắc nghiệm', multiple_choice: 'Nhiều đáp án', true_false: 'Đúng / Sai', short_answer: 'Trả lời ngắn', essay: 'Tự luận' };

export const statusOf = (a) => {
  if (a.submission_status === 'graded') return { tone: 'green', text: 'Đã chấm · chính thức' };
  if (a.submission_status === 'ai_suggested') return { tone: 'yellow', text: 'AI chấm xong · chờ duyệt' };
  if (a.submission_status === 'ai_processing') return { tone: 'sky', text: 'AI đang chấm…' };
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

  // Tự làm mới (không spinner) khi AI đang chấm, và một lúc sau khi nộp
  // để điểm tạm tính + xếp hạng hiện ra mà không cần tải lại trang.
  const quietRef = useRef(null);
  quietRef.current = item?.reloadQuiet || item?.reload || null;
  const pollStatus = a?.submission_status;
  const pollRevision = a?.current_revision;
  const pollNeed = Boolean(a?.submission_id) && (pollStatus === 'ai_processing' || (pollStatus === 'submitted' && Number(pollRevision) > 0 && !a?.result?.complete));
  useEffect(() => {
    if (!pollNeed) return undefined;
    let n = 0;
    const max = pollStatus === 'ai_processing' ? 200 : 10;
    const id = setInterval(() => { n += 1; if (n > max) { clearInterval(id); return; } quietRef.current?.(); }, 3000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollNeed, pollStatus, pollRevision]);

  const answeredCount = useMemo(() => (a?.questions || []).filter((q) => isAnswered(answers[q.id])).length, [a, answers]);
  if (item.loading) return <Spinner />;
  if (item.error) return <ErrorBox error={item.error} onRetry={item.reload} />;

  const graded = a.submission_status === 'graded';
  const aiWorking = a.submission_status === 'ai_processing';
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
      'Sau khi nộp, hệ thống sẽ tự động chấm và báo điểm tạm tính ngay. Điểm do AI chấm chưa phải kết quả chính thức — chờ cô giáo duyệt.',
    ].filter(Boolean).join(' ');
    if (!(await confirm({ title: 'Nộp bài', message }))) return;
    try {
      await api.post(submitUrl, { answers: list, fileIds: photos.map((p) => p.id), ...submitExtra });
      toast.success('Đã nộp bài. Hệ thống đang chấm — điểm tạm tính sẽ hiện ngay khi xong.');
      item.reload();
    } catch (e) { toast.error(errText(e)); }
  };

  return (
    <div className="stack">
      <PageHead back={back} title={a.title} sub={[who, a.class_name, a.due_at ? `Hạn ${fmtDateTime(a.due_at)}` : 'Không có hạn', `${a.questions.length} câu · ${fmtScore(total)} điểm`].filter(Boolean).join(' · ')} actions={<Badge tone={st.tone}>{st.text}</Badge>} />

      {a.result && (
        <div className="card stack-sm" style={{ borderLeft: `4px solid var(${a.result.official ? '--green' : '--yellow'})` }}>
          <div className="row between">
            <b className="row">
              {a.result.official
                ? <><CheckCircle2 size={18} color="var(--green)" /> Kết quả · chính thức</>
                : <><Sparkles size={18} color="#b58500" /> Kết quả tạm tính</>}
            </b>
            {a.result.final_score != null
              ? <span className="bold" style={{ fontSize: '1.4rem' }}>{fmtScore(a.result.final_score)}/{fmtScore(a.result.max_score)}</span>
              : a.result.ai_processing ? <Spinner small /> : <Badge tone="yellow">Chờ chấm</Badge>}
          </div>
          {!a.result.official && (
            <div className="small" style={{ color: '#b58500' }}>
              {a.result.ai_processing
                ? 'AI đang chấm bài của bạn — điểm sẽ hiện ở đây ngay khi chấm xong.'
                : '⚠️ Điểm do AI chấm tự động nên chưa phải kết quả chính thức — cần chờ cô giáo duyệt. Khi được duyệt, điểm chính thức sẽ hiện ở đây.'}
            </div>
          )}
          {a.result.official && a.result.comment && <div className="small pre-wrap">Nhận xét của giáo viên: <MathText text={a.result.comment} /></div>}
          {a.result.ranking && (a.result.ranking.of > 0 || a.result.ranking.pending > 0) && (
            <div className="stack-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              <div className="small row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <Trophy size={15} color="var(--orange)" />
                <b>Xếp hạng trong lớp:</b>
                {a.result.ranking.rank != null
                  ? <span>#{a.result.ranking.rank}/{a.result.ranking.of}</span>
                  : <span className="muted">chưa xác định — bài chưa được chấm đủ điểm</span>}
                {a.result.ranking.pending > 0 && <span className="xs muted">(+{a.result.ranking.pending} bài đang chờ chấm)</span>}
              </div>
              {a.result.ranking.top?.length > 0 && (
                <div className="xs muted">Top 3 điểm cao nhất: {a.result.ranking.top.map((t) => `#${t.rank} ${t.name}${t.self ? ' (bạn)' : ''} — ${fmtScore(t.score10)}đ`).join(' · ')}</div>
              )}
            </div>
          )}
          {a.result.advice && (a.result.advice.strengths.length > 0 || a.result.advice.weaknesses.length > 0) && (
            <div className="stack-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              <b className="small row" style={{ gap: 6 }}><Sparkles size={14} /> Tư vấn học tập{a.result.official ? '' : ' (tham khảo từ AI)'}</b>
              {a.result.advice.strengths.map((s) => (
                <div className="small row" key={s.questionId} style={{ gap: 6, alignItems: 'flex-start' }}>
                  <TrendingUp size={14} color="var(--green)" style={{ marginTop: 3, flexShrink: 0 }} />
                  <span><b>Điểm mạnh — Câu {s.ordinal}</b> ({fmtScore(s.score)}/{fmtScore(s.max_score)}): <MathText text={s.text} />{s.feedback ? <span className="muted"> · <MathText text={s.feedback} /></span> : null}</span>
                </div>
              ))}
              {a.result.advice.weaknesses.map((s) => (
                <div className="small row" key={s.questionId} style={{ gap: 6, alignItems: 'flex-start' }}>
                  <TrendingDown size={14} color="var(--red)" style={{ marginTop: 3, flexShrink: 0 }} />
                  <span><b>Cần cải thiện — Câu {s.ordinal}</b> ({fmtScore(s.score)}/{fmtScore(s.max_score)}): <MathText text={s.text} />{s.feedback ? <span className="muted"> · <MathText text={s.feedback} /></span> : null}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {a.content?.instructions && <div className="card small pre-wrap">{a.content.instructions}</div>}

      {a.questions.map((q, i) => {
        const r = a.result?.questions?.[q.id];
        return (
          <div className="card stack-sm" key={q.id}>
            <div className="row between">
              <b>Câu {i + 1} <span className="xs muted">· {TYPE_LABEL[q.content.type] || 'Câu hỏi'} · {fmtScore(q.max_points)} điểm</span></b>
              {r && (
                <span className="row" style={{ gap: 6 }}>
                  {r.source === 'ai' && <span className="xs" style={{ color: '#b58500' }}>AI đề xuất</span>}
                  {r.source === 'teacher' && <span className="xs muted">GV chấm</span>}
                  <Badge tone={Number(r.score) >= Number(q.max_points) ? 'green' : Number(r.score) > 0 ? 'yellow' : 'red'}>{fmtScore(r.score)}/{fmtScore(q.max_points)}</Badge>
                </span>
              )}
            </div>
            <MathText as="div" className="pre-wrap" text={q.content.text} />
            {q.content.illustration && <QuestionIllustration value={q.content.illustration} />}
            <AnswerInput q={q} value={answers[q.id]} disabled={locked} onChange={(v) => setAnswers((s) => ({ ...s, [q.id]: v }))} />
            {r?.feedback && <div className="xs muted pre-wrap">💬 <MathText text={r.feedback} /></div>}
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
          <AsyncButton className="btn btn-primary btn-lg btn-block" onClick={submit} disabled={!a.submission_id || uploading || aiWorking}><Send size={18} /> {aiWorking ? 'AI đang chấm…' : Number(a.current_revision) > 0 ? 'Nộp lại' : 'Nộp bài'}</AsyncButton>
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
