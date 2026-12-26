import { useEffect, useState } from 'react';
import MathText from '../components/MathText.jsx';
import { BarChart3, Camera, CheckCheck, ChevronRight, Image as ImageIcon, Lock, LockOpen, Plus, RefreshCw, Save, Send, Sparkles, Upload, UserRoundCog } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { AsyncButton, Badge, Empty, ErrorBox, Field, fmtDateTime, fmtScore, Modal, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../ui.jsx';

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
      <div className="row between"><b>Câu hỏi</b><button className="btn btn-sm" title="Thêm câu hỏi thủ công vào bản nháp" onClick={() => setQuestions((v) => [...v, { text: '', maxPoints: 1, answer: '', rubric: '' }])}><Plus size={15} /> Thêm câu</button></div>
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
      <AsyncButton className="btn btn-primary" title="Lưu câu hỏi và đáp án thành phiên bản mới" onClick={save}><Save size={16} /> Lưu phiên bản mới</AsyncButton>
    </div>
    <div className="card stack-sm">
      <b>Công bố cho {(eligible.data || []).length} học sinh</b>
      <Field label="Hạn nộp"><input className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <AsyncButton className="btn btn-primary" title="Giao phiên bản hiện tại cho học sinh trong lớp" onClick={publish} disabled={!eligible.data?.length || !questions.length}><Send size={16} /> Xác nhận và công bố</AsyncButton>
    </div>
  </>;
}

/** Giáo viên nạp ảnh bài làm (bài làm trên giấy) thay cho một học sinh. */
function TeacherUploadModal({ row, onClose, onDone }) {
  const [files, setFiles] = useState([]);
  const toast = useToast();
  const errText = useErrorText();
  useEffect(() => { setFiles([]); }, [row?.id]);
  const previews = files.map((f) => URL.createObjectURL(f));
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [files]);
  const upload = async () => {
    const fd = new FormData();
    for (const f of files) fd.append('images', f);
    try {
      await api.upload(`/v1/submissions/${row.id}/teacher-upload`, fd);
      toast.success(`Đã nạp ${files.length} ảnh bài làm cho ${row.full_name}.`);
      onDone();
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <Modal open={!!row} onClose={onClose} title={row ? `Nạp bài cho ${row.full_name}` : ''}>
      {row && (
        <div className="stack">
          <p className="small muted">
            Chụp hoặc chọn ảnh bài làm của học sinh (tối đa 10 ảnh). Bài được ghi nhận là <b>giáo viên nạp</b>
            {Number(row.current_revision) > 0 ? ' và thay cho lần nộp trước' : ''}. Điểm chỉ được ghi khi bạn bấm <b>Chấm điểm</b>.
          </p>
          <label className="btn btn-soft btn-block">
            <Camera size={16} /> {files.length ? 'Chọn lại ảnh' : 'Chụp / chọn ảnh bài làm'}
            <input type="file" accept="image/*" multiple hidden onChange={(e) => setFiles([...e.target.files].slice(0, 10))} />
          </label>
          {files.length > 0 && (
            <div className="row-wrap">
              {previews.map((u, i) => <img key={u} src={u} alt={`Ảnh ${i + 1}`} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--border)' }} />)}
            </div>
          )}
          <div className="modal-foot">
            <button className="btn" title="Đóng biểu mẫu nạp ảnh" onClick={onClose}>Huỷ</button>
            <AsyncButton className="btn btn-primary" title="Nạp ảnh bài làm của học sinh" onClick={upload} disabled={!files.length}><Upload size={16} /> Nạp {files.length || ''} ảnh</AsyncButton>
          </div>
        </div>
      )}
    </Modal>
  );
}

const SUBMITTER = { teacher: 'GV nạp', parent: 'PH nộp', student: 'HS nộp' };
const gradable = (x) => Number(x.current_revision) > 0 && ['submitted', 'ai_suggested'].includes(x.status);

const BAND_COLORS = ['#ef4444','#f97316','#eab308','#84cc16','#22c55e','#0ea5e9'];
function DistributionBars({ items, total }) {
  const max=Math.max(1,...items.map(x=>Number(x.count)));
  return <div className="row" style={{alignItems:'flex-end',height:150,gap:8,paddingTop:8}}>{items.map((x,i)=><div key={x.label} className="grow center" style={{height:'100%',display:'flex',flexDirection:'column',justifyContent:'flex-end',minWidth:0}}><b className="xs">{x.count}</b><div title={`${x.label}: ${x.count}/${total}`} style={{width:'100%',maxWidth:56,height:`${Math.max(x.count?6:1,(x.count/max)*105)}px`,background:BAND_COLORS[i%BAND_COLORS.length],borderRadius:'6px 6px 2px 2px'}}/><span className="xs muted truncate" style={{width:'100%',textAlign:'center'}}>{x.label}</span></div>)}</div>;
}

function ScoreAnalytics({ assignmentId, revision }) {
  const report=useApi(`/v1/assignments/${assignmentId}/score-analytics`,[assignmentId,revision]);
  const [running,setRunning]=useState(false);const toast=useToast();const errText=useErrorText();
  const analyze=async(auto=false)=>{if(running)return;setRunning(true);try{await api.post(`/v1/assignments/${assignmentId}/score-analytics`);await report.reload();if(!auto)toast.success('Đã phân tích lại phổ điểm bằng Local AI.');}catch(e){if(!auto)toast.error(errText(e));}finally{setRunning(false);}};
  useEffect(()=>{if(report.data?.shouldAutoAnalyze&&!running)analyze(true);},[report.data?.shouldAutoAnalyze]);
  if(report.loading&&!report.data)return <div className="card"><Spinner/></div>;
  if(report.error)return <ErrorBox error={report.error} onRetry={report.reload}/>;
  const d=report.data,s=d.statistics,a=d.analysis?.ai_analysis;
  return <div className="stack">
    <div className="card stack-sm">
      <div className="row between"><div><h3 className="row"><BarChart3 size={19}/> Phổ điểm toàn bài</h3><div className="xs muted">Đã chấm {s.graded}/{s.assigned} học sinh · điểm quy đổi thang 10</div></div><AsyncButton className="btn btn-soft btn-sm" title="Dùng AI Local để phân tích kết quả đã chấm" onClick={()=>analyze(false)} disabled={!s.graded||!d.localAiEnabled||running}><RefreshCw size={15}/> {a?'Phân tích lại':'Phân tích'}</AsyncButton></div>
      {s.graded?<><DistributionBars items={s.total.distribution} total={s.graded}/><div className="row-wrap small"><span>Trung bình: <b>{s.total.average}</b></span><span>Thấp nhất: <b>{s.total.min}</b></span><span>Cao nhất: <b>{s.total.max}</b></span></div></>:<p className="muted">Chưa có bài đã chấm.</p>}
      {!d.localAiEnabled&&<p className="form-error">Local AI chưa được bật nên chưa thể tạo nhận xét.</p>}
      {running&&<p className="small muted row"><Spinner small/> Local AI đang phân tích kết quả của lớp…</p>}
    </div>
    {s.questions.length>0&&<div className="card stack-sm"><h3>Phổ điểm từng câu</h3><div className="stack-sm">{s.questions.map(q=><div className="card-flat stack-sm" key={q.questionId}><div className="row between"><div className="grow truncate"><b>Câu {q.ordinal}</b>{q.text&&<span className="small muted"> · {q.text}</span>}</div><b>{q.averagePercent==null?'—':`${q.averagePercent}%`}</b></div><div className="row" style={{height:12,gap:2}}>{q.distribution.map((x,i)=><div key={x.label} title={`${x.label}: ${x.count} học sinh`} style={{height:'100%',borderRadius:3,background:BAND_COLORS[i%BAND_COLORS.length],flex:Math.max(x.count,0.15)}}/>)}</div><div className="row-wrap xs muted">{q.distribution.map((x,i)=><span key={x.label}><i style={{display:'inline-block',width:8,height:8,borderRadius:2,background:BAND_COLORS[i%BAND_COLORS.length]}}/> {x.label}: {x.count}</span>)}</div></div>)}</div></div>}
    {a&&<div className="card stack-sm"><div className="row between"><h3>Nhận xét của Local AI</h3><span className="xs muted">{new Date(d.analysis.created_at).toLocaleString('vi-VN')}{d.stale?' · dữ liệu điểm đã thay đổi':''}</span></div><MathText as="p" className="pre-wrap" text={a.classSummary} />{a.strengths?.length>0&&<div><b>Điểm mạnh</b><ul>{a.strengths.map((x,i)=><li key={i}><MathText text={x}/></li>)}</ul></div>}{a.weaknesses?.length>0&&<div><b>Nội dung cần củng cố</b><ul>{a.weaknesses.map((x,i)=><li key={i}><MathText text={x}/></li>)}</ul></div>}{a.recommendations?.length>0&&<div><b>Đề xuất giảng dạy</b><ul>{a.recommendations.map((x,i)=><li key={i}><MathText text={x}/></li>)}</ul></div>}{a.typicalStudents?.length>0&&<div className="stack-sm"><b>Học sinh điển hình</b>{a.typicalStudents.map(x=><div className="card-flat" key={x.studentId}><b>{x.studentName}</b> <Badge>{x.category}</Badge><MathText as="p" className="small" style={{marginTop:6}} text={x.comment}/></div>)}</div>}</div>}
  </div>;
}

export function AssignmentSubmissions({ assignmentId }) {
  const list = useApi(`/v1/assignments/${assignmentId}/submissions`);
  const [filter, setFilter] = useState('todo');
  const [selected, setSelected] = useState(() => new Set());
  const [uploadFor, setUploadFor] = useState(null);
  const [reassignFor, setReassignFor] = useState(null);
  const [targetStudentId, setTargetStudentId] = useState('');
  const [result, setResult] = useState(null);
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
  // Bỏ chọn các bài không còn chấm được (đã chấm, AI đang chấm…)
  useEffect(() => {
    setSelected((sel) => new Set([...sel].filter((id) => rows.some((x) => x.id === id && gradable(x)))));
  }, [list.data]);
  if (list.loading && !list.data) return <Spinner />;
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  const submitted = rows.filter((x) => Number(x.current_revision) > 0).length;
  const pending = rows.filter(gradable);
  const shown = rows.filter((x) => (filter === 'todo' ? ['submitted', 'ai_suggested', 'ai_processing'].includes(x.status) : filter === 'graded' ? x.status === 'graded' : filter === 'missing' ? !Number(x.current_revision) : true));
  const shownGradable = shown.filter(gradable);
  const allChecked = shownGradable.length > 0 && shownGradable.every((x) => selected.has(x.id));
  const toggle = (id) => setSelected((sel) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSelected((sel) => {
    const n = new Set(sel);
    for (const x of shownGradable) { if (allChecked) n.delete(x.id); else n.add(x.id); }
    return n;
  });

  const aiAll = async () => {
    if (!(await confirm({ title: 'AI chấm tất cả', message: `AI sẽ đọc câu trả lời và ảnh bài làm của ${count('submitted')} bài đang chờ chấm, rồi đề xuất điểm. Điểm chỉ được ghi khi bạn chọn bài và bấm "Chấm điểm".` }))) return;
    try { const r = await api.post(`/v1/assignments/${assignmentId}/ai-grade-all`); toast.success(`AI đang chấm ${r.queued} bài…`); list.reload(); } catch (e) { toast.error(errText(e)); }
  };
  const gradeSelected = async () => {
    const n = selected.size;
    if (!(await confirm({ title: 'Chấm điểm', message: `Ghi nhận điểm cho ${n} học sinh đã chọn. Điểm từng câu lấy theo thứ tự: điểm bạn đã nhập → điểm AI đề xuất → điểm trắc nghiệm tính sẵn. Điểm sẽ lên bảng điểm, tính lại điểm trung bình và học sinh, phụ huynh nhận thông báo.` }))) return;
    try {
      const r = await api.post(`/v1/assignments/${assignmentId}/grade-selected`, { submissionIds: [...selected] });
      setSelected(new Set());
      setResult(r);
      if (!r.skipped.length) toast.success(`Đã chấm điểm ${r.graded} học sinh.`);
      list.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const status = list.data?.assignment?.status;
  const toggleLock = async () => {
    const lock = status === 'PUBLISHED';
    const ok = await confirm(lock
      ? { title: 'Chốt điểm bài này', message: 'Sau khi chốt, học sinh và phụ huynh không thể nộp hoặc nộp lại bài nữa, kể cả khi chưa đến hạn. Bạn vẫn chấm, sửa điểm và nộp bài thay học sinh được, và có thể mở chốt bất cứ lúc nào.' }
      : { title: 'Mở chốt điểm', message: 'Học sinh và phụ huynh sẽ nộp bài lại được (trong hạn nộp).' });
    if (!ok) return;
    try {
      await api.post(`/v1/assignments/${assignmentId}/${lock ? 'lock-grades' : 'unlock-grades'}`);
      toast.success(lock ? 'Đã chốt điểm. Học sinh, phụ huynh không nộp bài được nữa.' : 'Đã mở chốt. Học sinh, phụ huynh nộp bài được trở lại.');
      list.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const reassignGuest = async () => {
    try {
      await api.post(`/v1/assignments/${assignmentId}/submissions/${reassignFor.id}/reassign`, { targetStudentId });
      toast.success('Đã gán bài nộp vào học sinh đã chọn.');
      setReassignFor(null); setTargetStudentId(''); list.reload();
    } catch (e) { toast.error(errText(e)); }
  };

  return (
    <div className="stack">
      <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
        {[['Đã nộp', `${submitted}/${rows.length}`], ['Chờ chấm', count('submitted')], ['AI đề xuất', count('ai_suggested') + processing], ['Đã chấm', count('graded')]].map(([l, v]) => (
          <div className="card center" key={l} style={{ padding: '10px 4px' }}><div className="stat-val">{v}</div><div className="xs muted">{l}</div></div>
        ))}
      </div>
      {(status === 'PUBLISHED' || status === 'CLOSED') && (
        <div className={`card row-wrap between grade-lock ${status === 'CLOSED' ? 'locked' : ''}`}>
          <div className="row grow" style={{ minWidth: 220 }}>
            {status === 'CLOSED' ? <Lock size={20} /> : <LockOpen size={20} />}
            <div>
              <b>{status === 'CLOSED' ? 'Đã chốt điểm' : 'Đang nhận bài nộp'}</b>
              <div className="xs muted">{status === 'CLOSED' ? 'Học sinh, phụ huynh không thể nộp bài nữa. Bạn vẫn chấm và nộp bài thay được.' : 'Chốt điểm để khóa nộp bài ngay, kể cả khi chưa đến hạn.'}</div>
            </div>
          </div>
          <AsyncButton className={`btn ${status === 'CLOSED' ? 'btn-soft' : 'btn-primary'}`} title={status === 'CLOSED' ? 'Mở lại để tiếp tục nhận bài' : 'Ngừng nhận bài và chốt điểm'} onClick={toggleLock}>
            {status === 'CLOSED' ? <><LockOpen size={16} /> Mở chốt</> : <><Lock size={16} /> Chốt điểm</>}
          </AsyncButton>
        </div>
      )}
      <ScoreAnalytics assignmentId={assignmentId} revision={count('graded')} />
      <div className="row-wrap">
        <AsyncButton className="btn btn-primary" title="Ghi điểm cho những bài đã chọn" onClick={gradeSelected} disabled={!selected.size}><CheckCheck size={16} /> Chấm điểm{selected.size ? ` (${selected.size})` : ''}</AsyncButton>
        <AsyncButton className="btn btn-soft" title="Gửi tất cả bài đang chờ sang AI để đề xuất điểm" onClick={aiAll} disabled={!count('submitted')}><Sparkles size={16} /> AI chấm tất cả ({count('submitted')})</AsyncButton>
        {processing > 0 && <span className="small muted row"><Spinner small /> AI đang chấm {processing} bài…</span>}
      </div>
      <p className="xs muted" style={{ marginTop: -6 }}>
        Tick chọn các học sinh đã nộp bài (hoặc bạn đã nạp bài), rồi bấm <b>Chấm điểm</b> để ghi nhận điểm. Mở từng bài để xem ảnh, nhập điểm câu tự luận.
        Học sinh chưa nộp: bấm <b>Nạp bài</b> để chụp bài làm trên giấy.
      </p>
      <div className="tabs" style={{ alignSelf: 'flex-start', maxWidth: '100%', overflowX: 'auto' }}>
        {[['todo', 'Cần chấm'], ['graded', 'Đã chấm'], ['missing', 'Chưa nộp'], ['all', 'Tất cả']].map(([k, l]) => <button key={k} title={`Lọc học sinh: ${l}`} className={`tab ${filter === k ? 'active' : ''}`} style={{ whiteSpace: 'nowrap' }} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {!shown.length ? <Empty title="Không có bài nào" /> : (
        <div className="card list">
          {shownGradable.length > 0 && (
            <label className="list-item" style={{ cursor: 'pointer' }}>
              <input type="checkbox" style={{ width: 20, height: 20, accentColor: 'var(--primary)', flex: 'none' }} checked={allChecked} onChange={toggleAll} />
              <span className="small bold grow">Chọn tất cả bài chờ chấm ({shownGradable.length})</span>
              {selected.size > 0 && <span className="xs muted">Đã chọn {selected.size}/{pending.length}</span>}
            </label>
          )}
          {shown.map((x) => {
            const st = SUBMISSION_STATUS[x.status] || SUBMISSION_STATUS.in_progress;
            const has = Number(x.current_revision) > 0;
            const canPick = gradable(x);
            const canUpload = x.id && x.status !== 'graded' && x.status !== 'ai_processing';
            return (
              <div className={`list-item ${has ? 'clickable' : ''}`} key={x.student_id} onClick={() => has && nav(`/grading/submissions/${x.id}`)}>
                <span onClick={(e) => e.stopPropagation()} style={{ display: 'flex', width: 20 }}>
                  {canPick && <input type="checkbox" style={{ width: 20, height: 20, accentColor: 'var(--primary)', flex: 'none' }} checked={selected.has(x.id)} onChange={() => toggle(x.id)} aria-label={`Chọn ${x.full_name}`} />}
                </span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="bold">{x.full_name} <span className="xs muted">{x.student_code}</span></div>
                  <div className="xs muted">
                    {has ? `${SUBMITTER[x.submitted_by_type] || 'Đã nộp'} ${fmtDateTime(x.submitted_at)}${x.is_late ? ' · muộn' : ''}` : 'Chưa nộp'}
                    {x.photo_count > 0 && <> · <ImageIcon size={12} /> {x.photo_count} ảnh</>}
                    {has && x.status !== 'graded' && x.teacher_score_count > 0 && ' · đã nhập điểm'}
                    {has && x.status === 'submitted' && x.auto_score != null && Number(x.max_score) > 0 && !x.photo_count && ` · trắc nghiệm ${fmtScore(x.auto_score)}/${fmtScore(x.max_score)}`}
                    {x.ai_error && <span style={{ color: 'var(--red)' }}> · Lỗi AI: {x.ai_error}</span>}
                  </div>
                  {x.average != null && <div className="xs">Điểm TB: <b>{fmtScore(x.average)}</b> <span className="muted">({x.graded_count} cột điểm)</span></div>}
                </div>
                {canUpload && (
                  <button className="btn btn-sm btn-ghost" onClick={(e) => { e.stopPropagation(); setUploadFor(x); }} title="Giáo viên nạp ảnh bài làm thay học sinh" aria-label={has ? 'Nạp lại bài' : 'Nạp bài'}>
                    <Camera size={15} /> <span className="label-wide">{has ? 'Nạp lại' : 'Nạp bài'}</span>
                  </button>
                )}
                {x.is_guest && (
                  <button className="btn btn-sm btn-ghost" onClick={(e) => { e.stopPropagation(); setReassignFor(x); setTargetStudentId(''); }} title="Gán bài dự thính vào học sinh chính thức">
                    <UserRoundCog size={15} /> <span className="label-wide">Gán học sinh</span>
                  </button>
                )}
                {x.status === 'graded' ? <b>{fmtScore(x.final_score)}/{fmtScore(x.max_score)}</b> : has ? <Badge tone={st.tone}>{st.text}</Badge> : null}
                {has && <ChevronRight size={18} />}
              </div>
            );
          })}
        </div>
      )}
      <TeacherUploadModal row={uploadFor} onClose={() => setUploadFor(null)} onDone={() => { setUploadFor(null); list.reload(); }} />
      <Modal open={!!reassignFor} onClose={() => setReassignFor(null)} title="Gán lại học sinh dự thính">
        {reassignFor && <div className="stack">
          <p>Bài nộp của <b>{reassignFor.full_name}</b> sẽ được chuyển sang học sinh chính thức. Học sinh đích phải chưa nộp bài này.</p>
          <Field label="Học sinh trong danh sách lớp"><select className="select" value={targetStudentId} onChange={(e) => setTargetStudentId(e.target.value)}><option value="">— Chọn học sinh —</option>{rows.filter((x) => !x.is_guest).map((x) => <option key={x.student_id} value={x.student_id}>{x.full_name} · {x.student_code}</option>)}</select></Field>
          <div className="modal-foot"><button className="btn" title="Đóng biểu mẫu gán học sinh" onClick={() => setReassignFor(null)}>Hủy</button><AsyncButton className="btn btn-primary" title="Gán bài dự thính vào học sinh đã chọn" disabled={!targetStudentId} onClick={reassignGuest}>Xác nhận gán</AsyncButton></div>
        </div>}
      </Modal>
      <Modal open={!!result} onClose={() => setResult(null)} title="Kết quả chấm điểm">
        {result && (
          <div className="stack-sm">
            <p>Đã ghi nhận điểm cho <b>{result.graded}</b> học sinh.</p>
            {result.results.length > 0 && (
              <div className="card-flat list">
                {result.results.map((g) => (
                  <div className="list-item" key={g.id}>
                    <span className="grow">{g.name}</span>
                    <b>{fmtScore(g.final_score)}/{fmtScore(g.max_score)}</b>
                    <span className="xs muted" style={{ minWidth: 70, textAlign: 'right' }}>TB {g.average != null ? fmtScore(g.average) : '—'}</span>
                  </div>
                ))}
              </div>
            )}
            {result.skipped.length > 0 && <>
              <p className="small" style={{ color: 'var(--red)' }}>Chưa chấm được {result.skipped.length} bài:</p>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {result.skipped.map((x) => <li key={x.id}><b>{x.name}</b>: {x.reason}</li>)}
              </ul>
            </>}
            <div className="modal-foot"><button className="btn btn-primary" title="Đóng kết quả chấm điểm" onClick={() => setResult(null)}>Đóng</button></div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function AssignmentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const errText = useErrorText();
  const assignment = useApi(`/v1/assignments/${id}`, [id]);
  const [tab, setTab] = useState('scores');
  const remove = async () => {
    if (!(await confirm({ title: 'Xóa bài giao?', message: 'Bài giao và toàn bộ bài làm, kết quả liên quan sẽ bị xóa vĩnh viễn.', confirmText: 'Xóa bài giao', danger: true }))) return;
    try { await api.del(`/v1/assignments/${id}`); toast.success('Đã xóa bài giao.'); navigate('/assignments'); }
    catch (error) { toast.error(errText(error)); }
  };
  if (assignment.loading) return <Spinner />;
  if (assignment.error) return <ErrorBox error={assignment.error} onRetry={assignment.reload} />;
  const a = assignment.data;
  const current = a.versions[0];
  return (
    <div className="stack">
      <PageHead back title={a.title} sub={`Phiên bản ${current?.version || 1} · ${a.due_at ? `hạn ${fmtDateTime(a.due_at)}` : 'chưa đặt hạn'}`} actions={<div className="row-wrap"><Badge tone={a.status === 'PUBLISHED' ? 'green' : 'yellow'}>{a.status === 'PUBLISHED' ? 'Đã công bố' : a.status === 'DRAFT' ? 'Bản nháp' : a.status}</Badge>{a.can_delete && <button className="btn btn-ghost" title="Xóa bài giao cùng toàn bộ bài làm và kết quả" onClick={remove}>Xóa bài giao</button>}</div>} />
      {a.status === 'DRAFT' ? <DraftEditor assignment={assignment} /> : <>
        <div className="tabs" style={{ alignSelf: 'flex-start' }}><button className={`tab ${tab === 'scores' ? 'active' : ''}`} title="Xem phổ điểm và bài nộp của lớp" onClick={() => setTab('scores')}>Phổ Điểm</button><button className={`tab ${tab === 'paper' ? 'active' : ''}`} title="Xem câu hỏi và đáp án dành cho giáo viên" onClick={() => setTab('paper')}>Đề Bài</button></div>
        {tab === 'scores' ? <AssignmentSubmissions assignmentId={id} /> : <div className="card stack"><h2>{a.title}</h2>{current?.content?.instructions && <MathText as="p" text={current.content.instructions} />}{(a.questions || []).filter((q) => q.version_id === current?.id).map((q, i) => <div className="card-flat stack-sm" key={q.id}><b>Câu {i + 1} · {fmtScore(q.max_points)} điểm</b><MathText text={q.content?.text || ''} />{q.answer_key?.text && <div className="small"><b>Đáp án:</b> <MathText text={q.answer_key.text} /></div>}{q.rubric && <div className="small"><b>Hướng dẫn chấm:</b> <MathText text={typeof q.rubric === 'string' ? q.rubric : JSON.stringify(q.rubric)} /></div>}</div>)}</div>}
      </>}
    </div>
  );
}
