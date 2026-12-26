import { useEffect, useMemo, useState } from 'react';
import MathText from '../components/MathText.jsx';
import { Camera, CheckCircle2, CircleAlert, History, Lightbulb, Sparkles, Trash2, XCircle } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Badge, Empty, Field, fmtDateTime, fmtScore, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';
import SubjectGradeFields from '../components/SubjectGradeFields.jsx';
import AiScanning from '../components/AiScanning.jsx';

const VERDICT = {
  correct: { tone: 'green', text: 'Đúng', icon: CheckCircle2 },
  partial: { tone: 'yellow', text: 'Đúng một phần', icon: CircleAlert },
  wrong: { tone: 'red', text: 'Sai', icon: XCircle },
  unreadable: { tone: 'gray', text: 'Không đọc được', icon: CircleAlert },
};

/** Kết quả chấm: điểm thang 10, từng câu, điểm mạnh / cần cải thiện / gợi ý ôn tập. */
export function SelfGradeResult({ r }) {
  const color = r.score_10 == null ? 'var(--muted)' : r.score_10 >= 8 ? 'var(--green)' : r.score_10 >= 5 ? 'var(--orange)' : 'var(--red)';
  return (
    <div className="stack">
      <div className="card row" style={{ alignItems: 'center', gap: 16 }}>
        <div className="center" style={{ minWidth: 96 }}>
          <div style={{ fontSize: '2.4rem', fontWeight: 800, color, lineHeight: 1 }}>{r.score_10 == null ? '—' : fmtScore(r.score_10)}</div>
          <div className="xs muted">điểm ước lượng / 10</div>
        </div>
        <div className="grow stack-sm">
          <div className="row-wrap">{r.subject && <Badge tone="primary">{r.subject}</Badge>}{r.grade_level && <Badge>Lớp {r.grade_level}</Badge>}
            {r.total_score != null && r.max_score ? <Badge tone="orange">{fmtScore(r.total_score)}/{fmtScore(r.max_score)} điểm</Badge> : null}
            {r.readability !== 'good' && <Badge tone="yellow">Ảnh {r.readability === 'poor' ? 'khó đọc' : 'đọc được một phần'}</Badge>}</div>
          {r.summary && <MathText as="div" className="small pre-wrap" text={r.summary} />}
        </div>
      </div>
      {r.questions?.length > 0 && (
        <div className="card stack-sm">
          <b>Chi tiết từng câu</b>
          {r.questions.map((q, i) => {
            const v = VERDICT[q.verdict] || VERDICT.partial;
            return (
              <div key={i} className="card-flat stack-sm">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div className="grow"><b>{q.label || `Câu ${i + 1}`}</b>{q.question && <span className="small muted"> — <MathText text={q.question} /></span>}</div>
                  <Badge tone={v.tone}><v.icon size={12} /> {v.text}{q.score != null && q.max_score ? ` · ${fmtScore(q.score)}/${fmtScore(q.max_score)}` : ''}</Badge>
                </div>
                <div className="small"><span className="muted">Bài làm:</span> <MathText text={q.student_answer || '—'} /></div>
                {q.verdict !== 'correct' && <div className="small"><span className="muted">Đáp án đúng:</span> <b><MathText text={q.correct_answer || '—'} /></b></div>}
                {q.explanation && <MathText as="div" className="small pre-wrap" style={{ background: 'var(--surface-2, #f6f7fb)', padding: 8, borderRadius: 8 }} text={q.explanation} />}
              </div>
            );
          })}
        </div>
      )}
      <div className="grid-2">
        {r.strengths?.length > 0 && <div className="card stack-sm"><b style={{ color: 'var(--green)' }}>Điểm mạnh</b><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{r.strengths.map((x) => <li key={x}><MathText text={x} /></li>)}</ul></div>}
        {r.weaknesses?.length > 0 && <div className="card stack-sm"><b style={{ color: 'var(--red)' }}>Cần cải thiện</b><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{r.weaknesses.map((x) => <li key={x}><MathText text={x} /></li>)}</ul></div>}
      </div>
      {r.advice?.length > 0 && <div className="card stack-sm"><b className="row"><Lightbulb size={16} /> Gợi ý ôn tập</b><ol className="small" style={{ margin: 0, paddingLeft: 18 }}>{r.advice.map((x) => <li key={x}><MathText text={x} /></li>)}</ol></div>}
      <p className="xs muted">Kết quả do AI chấm để tham khảo, có thể sai khi ảnh mờ hoặc chữ khó đọc. Điểm chính thức do giáo viên chấm.</p>
    </div>
  );
}

/** Chấm bài tự do: chụp ảnh bài làm (kèm đề / đáp án nếu có) → AI chấm và phân tích. */
export default function SelfGrade() {
  const [files, setFiles] = useState([]);
  const [f, setF] = useState({ subject: '', gradeLevel: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [viewing, setViewing] = useState(null);
  const history = useApi('/self-grade');
  const toast = useToast();
  const errText = useErrorText();
  const previews = useMemo(() => files.map((x) => URL.createObjectURL(x)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const [scanImages, setScanImages] = useState([]); // giữ ảnh cho hoạt cảnh quét trong lúc AI chấm

  const grade = async () => {
    const fd = new FormData();
    for (const x of files) fd.append('images', x);
    if (f.subject) fd.append('subject', f.subject);
    if (f.gradeLevel) fd.append('gradeLevel', f.gradeLevel);
    if (f.note.trim()) fd.append('note', f.note.trim());
    setScanImages(files.map((x) => URL.createObjectURL(x)));
    setBusy(true);
    try {
      const r = await api.upload('/self-grade', fd);
      setResult(r); setFiles([]); history.reload();
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); setScanImages((u) => { u.forEach((x) => URL.revokeObjectURL(x)); return []; }); }
  };
  const open = async (id) => { try { setViewing(await api.get(`/self-grade/${id}`)); } catch (e) { toast.error(errText(e)); } };
  const remove = async (id) => { await api.del(`/self-grade/${id}`); history.reload(); };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row"><Camera size={20} color="var(--primary)" /><b>Chụp bài làm để AI chấm và phân tích</b></div>
        <p className="small muted" style={{ margin: 0 }}>Chụp rõ cả đề bài và phần bài làm (tối đa 6 ảnh). Nếu có đáp án, chụp kèm hoặc gõ vào ô ghi chú để chấm chính xác hơn.</p>
        <label className="btn btn-soft btn-block">
          <Camera size={16} /> {files.length ? `Đã chọn ${files.length} ảnh — chọn lại` : 'Chụp / chọn ảnh bài làm'}
          <input type="file" accept="image/*" multiple hidden onChange={(e) => setFiles([...e.target.files].slice(0, 6))} />
        </label>
        {files.length > 0 && <div className="row-wrap">{previews.map((u, i) => <img key={u} src={u} alt={`Ảnh ${i + 1}`} style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--border)' }} />)}</div>}
        <SubjectGradeFields subject={f.subject} gradeLevel={f.gradeLevel} onChange={(p) => setF((v) => ({ ...v, ...p }))} subjectRequired={false} />
        <Field label="Ghi chú cho AI (không bắt buộc)" hint="Ví dụ: đề bài, đáp án, hoặc chỉ chấm câu 2 và 3.">
          <textarea className="textarea" style={{ minHeight: 60 }} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <button className="btn btn-gradient btn-lg" onClick={grade} disabled={busy || !files.length}>
          {busy ? <><Spinner small /> AI đang đọc và chấm bài… (khoảng 30–60 giây)</> : <><Sparkles size={18} /> Chấm bài</>}
        </button>
      </div>
      <AiScanning open={busy} images={scanImages} />
      {result && <SelfGradeResult r={result} />}
      <div className="card stack-sm">
        <b className="row"><History size={16} /> Các lần chấm trước</b>
        {history.loading ? <Spinner /> : !history.data?.length ? <Empty title="Chưa có lần chấm nào" /> : (
          <div className="list">
            {history.data.map((h) => (
              <div className="list-item clickable" key={h.id} onClick={() => open(h.id)}>
                {h.thumb && <img src={h.thumb} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 8 }} />}
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="small bold">{[h.subject, h.grade_level && `Lớp ${h.grade_level}`].filter(Boolean).join(' · ') || 'Bài làm'}</div>
                  <div className="xs muted truncate">{fmtDateTime(h.created_at)} · {h.summary}</div>
                </div>
                <b>{h.score_10 == null ? '—' : fmtScore(h.score_10)}</b>
                <button className="btn btn-ghost btn-icon btn-sm" aria-label="Xoá" onClick={(e) => { e.stopPropagation(); remove(h.id); }}><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={`Kết quả chấm · ${viewing ? fmtDateTime(viewing.created_at) : ''}`} size="lg">
        {viewing && <div className="stack">
          <div className="row-wrap">{viewing.images.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 10 }} /></a>)}</div>
          <SelfGradeResult r={viewing} />
        </div>}
      </Modal>
    </div>
  );
}

export function SelfGradePage() {
  return <div className="stack">
    <PageHead title="AI chấm bài" sub="Tải ảnh bài làm để AI chấm thử, xem giải thích và lịch sử kết quả." />
    <SelfGrade />
  </div>;
}
