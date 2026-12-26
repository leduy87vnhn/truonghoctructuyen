import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileUp, Pencil, Plus, Save, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Badge, Field, PageHead, Spinner, useErrorText, useToast } from '../ui.jsx';
import { ExamInfoForm, emptyExamInfo, examInfoPayload } from './Exams.jsx';
import { BankPicker } from './ExamBuilder.jsx';
import { fromApi, QTYPES, QuestionEditor, QuestionView, toPayload, validateQuestion } from './QuestionEditor.jsx';
import AiWorking from '../components/AiWorking.jsx';

const LEVELS = ['recognition', 'comprehension', 'application_low', 'application_high'];
const LEVEL_LABEL = { recognition: 'Nhận biết (dễ)', comprehension: 'Thông hiểu', application_low: 'Vận dụng thấp', application_high: 'Vận dụng cao' };
const TYPE_LABEL = { single_choice: 'Nhiều lựa chọn', multiple_choice: 'Nhiều đáp án', true_false: 'Đúng - sai', short_answer: 'Trả lời ngắn', essay: 'Tự luận' };
const INVALID_REASON = { content: 'thiếu nội dung câu hỏi', options: 'cần ít nhất 2 phương án có nội dung', correct: 'chưa có đáp án đúng' };
/** Form của QuestionEditor -> bản nháp dạng API (giữ các trường khác như figure_ids). */
const toDraft = (form, old) => { const p = toPayload(form); return { ...old, type: p.type, content: p.content, options: p.options, correct_answer: p.correctAnswer, explanation: p.explanation || '', rubric: p.rubric || '', points: p.points, difficulty: p.difficulty, illustration: p.illustration, answer_steps: form.answerSteps || [], answer_by_ai: false }; };
const blankRow = () => ({ chapter: '', content: '', type: 'single_choice', difficulty: 'recognition', count: 1, totalPoints: 1 });

export default function UnifiedExamCreator() {
  const nav = useNavigate();
  const toast = useToast();
  const errorText = useErrorText();
  const [step, setStep] = useState(1);
  const [info, setInfo] = useState({ ...emptyExamInfo(), kind: 'test', durationMinutes: 45, shuffleQuestions: false });
  const [mode, setMode] = useState('AI');
  const [topic, setTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState([blankRow()]);
  const [manualItems, setManualItems] = useState([]);
  const [drafts, setDrafts] = useState(null);
  const [editing, setEditing] = useState(null); // { index, form } câu đang sửa ở bước 4
  const [working, setWorking] = useState(null);
  const busy = !!working;
  const [matrixName, setMatrixName] = useState('');
  const [matrixFileId, setMatrixFileId] = useState(null); // file ma trận lưu trên server (để admin tải khi tạo đề lỗi)
  const documentInput = useRef(null);
  const matrixInput = useRef(null);

  const totalQuestions = rows.reduce((n, r) => n + (Number(r.count) || 0), 0);
  const totalPoints = rows.reduce((n, r) => n + (Number(r.totalPoints) || 0), 0);
  const draftTotalPoints = (drafts || []).reduce((sum, question) => sum + (Number(question.points) || 0), 0);
  const invalidDraftPoints = (drafts || []).findIndex((question) => !Number.isFinite(Number(question.points)) || Number(question.points) <= 0 || Number(question.points) > 100);
  const updateRow = (index, patch) => setRows(rows.map((r, i) => i === index ? { ...r, ...patch } : r));
  const canLeaveInfo = Boolean(info.subject && info.gradeLevel);
  const canLeaveContent = topic.trim().length >= 2;

  const uploadDocument = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length) return;
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    setWorking({
      title: 'AI đang đọc đề có sẵn',
      hint: 'Tệp nhiều trang hoặc ảnh chụp có thể mất 1–2 phút. Vui lòng không đóng trang.',
      steps: ['Đang tải và kiểm tra các tệp…', 'Đang nhận dạng chữ, công thức và hình ảnh…', 'Đang tách từng câu hỏi và phương án…', 'Đang xác định đáp án và barem điểm…', 'Đang hoàn thiện bản đề để bạn kiểm tra…'],
    });
    try {
      const result = await api.upload('/ai/import-exam', form);
      setDrafts(result.questions || []); setEditing(null);
      setInfo((old) => ({ ...old, title: result.title || old.title, subject: result.subject || old.subject, gradeLevel: result.gradeLevel || old.gradeLevel, durationMinutes: result.durationMinutes || old.durationMinutes, assessmentType: result.assessmentType || old.assessmentType }));
      setStep(4);
      toast.success(`Đã phân tích ${files.length} tệp. Hãy kiểm tra đề trước khi lưu.`);
    } catch (error) { toast.error(errorText(error)); } finally { setWorking(null); }
  };

  const uploadMatrix = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const form = new FormData(); form.append('file', file);
    setWorking({
      title: 'Đang đọc ma trận đề',
      hint: 'Hệ thống đang phân tích các ô và đối chiếu tổng số câu, tổng điểm.',
      steps: ['Đang mở bảng tính…', 'Đang nhận diện chương và nội dung kiến thức…', 'Đang đọc loại câu hỏi và mức độ…', 'Đang tính số câu và barem điểm…', 'Đang điền dữ liệu vào biểu mẫu…'],
    });
    try {
      const parsed = await api.upload('/ai/parse-matrix', form);
      setRows((parsed.requirements || []).map((r) => ({ ...r, totalPoints: Number(r.totalPoints) || 0 })));
      const knowledge = [...new Set((parsed.requirements || []).map((r) => [r.chapter, r.content].filter(Boolean).join(' - ')).filter(Boolean))];
      if (knowledge.length) setTopic(knowledge.join('\n'));
      setSourceText((old) => [old, parsed.sourceText].filter(Boolean).join('\n\n'));
      setMatrixName(file.name);
      setMatrixFileId(parsed.matrixFileId || null);
      (parsed.warnings || []).forEach((warning) => toast.info(warning));
      toast.success('Đã đọc ma trận và tự điền nội dung, loại câu, độ khó, số câu và điểm.');
    } catch (error) { toast.error(errorText(error)); } finally { setWorking(null); }
  };

  const generate = async () => {
    if (!rows.length || totalQuestions < 1) return toast.error('Ma trận phải có ít nhất một câu hỏi.');
    setWorking({
      title: `AI đang soạn đề ${totalQuestions} câu`,
      hint: 'Đề càng nhiều câu và có tự luận càng cần thêm thời gian. Vui lòng không đóng trang.',
      steps: ['Đang phân tích ma trận và nội dung kiến thức…', 'Đang soạn câu hỏi theo từng mức độ…', 'Đang giải từng câu để xác định đáp án…', 'Đang viết lời giải và chia barem điểm…', 'Đang kiểm tra trùng lặp và hoàn thiện đề…'],
    });
    try {
      const difficultyCounts = Object.fromEntries(LEVELS.map((level) => [level, rows.filter((r) => r.difficulty === level).reduce((n, r) => n + Number(r.count || 0), 0)]));
      const grouped = new Map();
      rows.forEach((r) => { const old = grouped.get(r.type) || { type: r.type, count: 0, score: 0 }; old.count += Number(r.count) || 0; old.score += Number(r.totalPoints) || 0; grouped.set(r.type, old); });
      const sections = [...grouped.values()].map((r) => ({ type: r.type, count: r.count, points: r.count ? r.score / r.count : 1 }));
      const result = await api.post('/ai/generate-exam', { title: info.title || null, subject: info.subject, gradeLevel: info.gradeLevel, topic, sourceText: sourceText || null, notes: notes || null, matrixRequirements: rows, difficultyCounts, sections, matrixFileId, kind: info.kind || null, assessmentType: info.assessmentType || null });
      setDrafts(result.questions || []); setEditing(null); setStep(4);
    } catch (error) { toast.error(errorText(error)); } finally { setWorking(null); }
  };

  const finish = async () => {
    try {
      let exam;
      if (mode === 'MANUAL' && !drafts) {
        if (!manualItems.length) return toast.error('Hãy chọn hoặc tạo ít nhất một câu hỏi.');
        exam = await api.post('/exams', { ...examInfoPayload({ ...info, title: info.title || topic.slice(0, 150) }), shuffleQuestions: !!info.shuffleQuestions });
        await api.put(`/exams/${exam.id}/questions`, { items: manualItems.map((i) => ({ questionId: i.questionId, questionVersionId: i.questionVersionId || null, points: Number(i.points) || 0 })) });
      } else {
        if (editing) return toast.error(`Hãy bấm "Xong" để lưu câu ${editing.index + 1} đang sửa.`);
        if (invalidDraftPoints >= 0) return toast.error(`Câu ${invalidDraftPoints + 1} cần có điểm lớn hơn 0 và không quá 100.`);
        const forms = (drafts || []).map(fromApi);
        const invalid = forms.findIndex((q) => validateQuestion(q));
        if (invalid >= 0) {
          setEditing({ index: invalid, form: forms[invalid] });
          setTimeout(() => document.getElementById(`draft-q-${invalid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
          return toast.error(`Câu ${invalid + 1} ${INVALID_REASON[validateQuestion(forms[invalid])] || 'chưa hợp lệ'}. Hãy sửa câu này rồi bấm "Xong".`);
        }
        exam = await api.post('/exams/from-questions', { exam: { ...examInfoPayload({ ...info, title: info.title || topic.slice(0, 150) }), shuffleQuestions: !!info.shuffleQuestions }, questions: forms.map(toPayload) });
      }
      toast.success('Đã tạo bản nháp. Tiếp theo hãy cấu hình và xuất bản đề.');
      nav(`/exams/${exam.id}?step=config`);
    } catch (error) { toast.error(errorText(error)); }
  };

  return <div className="stack" style={{ maxWidth: 960 }}>
    <PageHead back="/" title={<span className="row"><Wand2 /> Ra đề</span>} sub="Một luồng chung để tải đề có sẵn, tạo đề bằng AI hoặc tạo đề thủ công." />
    <div className="card row-wrap between">
      {['Thông tin đề', 'Nội dung kiến thức', mode === 'AI' ? 'Ma trận & barem' : 'Chọn câu hỏi', 'Kiểm tra đề'].map((label, i) => <div key={label} className={`row small ${step === i + 1 ? 'bold' : 'muted'}`}><Badge tone={step === i + 1 ? 'primary' : undefined}>{i + 1}</Badge>{label}</div>)}
    </div>

    {step === 1 && <div className="card stack">
      <h2>Bước 1: Thông tin đề</h2>
      <ExamInfoForm value={info} onChange={setInfo} titleRequired={false} titleHint="Có thể để trống và bổ sung trước khi xuất bản." />
      <label className="row"><input type="checkbox" checked={info.shuffleQuestions} onChange={(e) => setInfo({ ...info, shuffleQuestions: e.target.checked })} /> Xáo trộn câu hỏi khi học sinh làm bài (file xuất vẫn giữ thứ tự gốc)</label>
      <div className="card-flat stack-sm">
        <b>Hoặc tải đề có sẵn</b><span className="small muted">Hỗ trợ DOCX, PDF hoặc nhiều ảnh. AI sẽ đọc nội dung và chuyển thành câu hỏi; sau đó bỏ qua bước 2 và 3.</span>
        <button className="btn btn-soft" type="button" onClick={() => documentInput.current?.click()} disabled={busy}><FileUp size={18} /> Tải đề có sẵn</button>
        <input ref={documentInput} hidden multiple type="file" accept=".docx,.pdf,image/jpeg,image/png,image/webp" onChange={uploadDocument} />
      </div>
    </div>}

    {step === 2 && <div className="card stack">
      <h2>Bước 2: Nội dung kiến thức</h2>
      <Field label="Chương / chủ đề và nội dung / đơn vị kiến thức" required><textarea className="textarea" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Mỗi dòng có thể là một chương hoặc một đơn vị kiến thức..." /></Field>
      <Field label="Tài liệu tham khảo"><textarea className="textarea" value={sourceText} onChange={(e) => setSourceText(e.target.value)} maxLength={15000} placeholder="Dán nội dung bài học hoặc yêu cầu bổ sung..." /></Field>
      <Field label="Phương thức ra đề" required><div className="seg"><button type="button" className={mode === 'AI' ? 'active' : ''} onClick={() => setMode('AI')}>Tạo bằng AI</button><button type="button" className={mode === 'MANUAL' ? 'active' : ''} onClick={() => setMode('MANUAL')}>Tạo thủ công</button></div></Field>
      <p className="small muted">Độ khó được cấu hình tại ma trận ở bước tiếp theo, không nhập tại bước này.</p>
    </div>}

    {step === 3 && mode === 'AI' && <div className="card stack">
      <div className="row-wrap between"><h2>Bước 3: Ma trận đề và barem điểm</h2><Badge tone={totalPoints > 10 ? 'orange' : 'green'}>{totalQuestions} câu · {totalPoints} điểm</Badge></div>
      {totalPoints > 10 && <div className="form-error">Cảnh báo: Tổng điểm đang lớn hơn 10.</div>}
      <div className="row-wrap"><a className="btn btn-ghost" href="/templates/Ma_tran_va_dac_ta_de_kiem_tra_Template.xlsx" download><Download size={17} /> Ma trận mẫu</a><button className="btn btn-soft" onClick={() => matrixInput.current?.click()}><Upload size={17} /> Tải lên ma trận</button><input ref={matrixInput} hidden type="file" accept=".xlsx" onChange={uploadMatrix} />{matrixName && <Badge tone="green"><FileSpreadsheet size={14} /> {matrixName}</Badge>}</div>
      <div className="small muted">Có file thì hệ thống tự điền. Không có file, nhập từng dòng phân bổ dưới đây.</div>
      {rows.map((r, index) => <div className="card-flat stack-sm" key={index}>
        <div className="grid-2"><Field label="Chương / Chủ đề"><input className="input" value={r.chapter} onChange={(e) => updateRow(index, { chapter: e.target.value })} /></Field><Field label="Nội dung / đơn vị kiến thức"><input className="input" value={r.content} onChange={(e) => updateRow(index, { content: e.target.value })} /></Field></div>
        <div className="grid-2"><Field label="Loại câu hỏi"><select className="select" value={r.type} onChange={(e) => updateRow(index, { type: e.target.value })}>{QTYPES.map((type) => <option key={type} value={type}>{TYPE_LABEL[type] || type}</option>)}</select></Field><Field label="Mức độ"><select className="select" value={r.difficulty} onChange={(e) => updateRow(index, { difficulty: e.target.value })}>{LEVELS.map((level) => <option key={level} value={level}>{LEVEL_LABEL[level]}</option>)}</select></Field></div>
        <div className="grid-2"><Field label="Số câu"><input className="input" type="number" min="1" value={r.count} onChange={(e) => updateRow(index, { count: e.target.value })} /></Field><Field label="Tổng điểm"><input className="input" type="number" min="0" step="0.25" value={r.totalPoints} onChange={(e) => updateRow(index, { totalPoints: e.target.value })} /></Field></div>
        {rows.length > 1 && <button className="btn btn-ghost btn-sm" onClick={() => setRows(rows.filter((_, i) => i !== index))}><Trash2 size={15} /> Xóa dòng</button>}
      </div>)}
      <button className="btn btn-ghost" onClick={() => setRows([...rows, blankRow()])}><Plus size={17} /> Thêm dòng ma trận</button>
      <Field label="Yêu cầu bổ sung"><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </div>}

    {step === 3 && mode === 'MANUAL' && <div className="card stack"><h2>Bước 3: Chọn hoặc tạo câu hỏi</h2><BankPicker items={manualItems} onAdd={(q) => setManualItems([...manualItems, { questionId: q.id, questionVersionId: q.version_id || q.version?.id || null, points: Number(q.default_points || q.points || 1), q }])} />{manualItems.length > 0 && <Badge tone="green">Đã chọn {manualItems.length} câu</Badge>}</div>}

    {step === 4 && <div className="stack">
      <div className="card row-wrap between"><div><h2>Bước 4: Kiểm tra đề</h2><div className="small muted">Kiểm tra câu hỏi và chỉnh điểm từng câu trước khi chuyển sang cấu hình và xuất bản. Đề tải lên không ghi điểm sẽ tạm tính 1 điểm/câu.</div></div><div className="row-wrap"><Badge tone="primary">{drafts?.length || manualItems.length} câu</Badge>{drafts && <Badge tone={draftTotalPoints > 10 ? 'orange' : 'green'}>{Number(draftTotalPoints.toFixed(2))} điểm</Badge>}</div></div>
      {drafts && draftTotalPoints > 10 && <div className="form-error">Tổng điểm đang lớn hơn 10. Hãy kiểm tra và chỉnh lại điểm từng câu nếu đề dùng thang điểm 10.</div>}
      {(drafts || []).some((q) => q.answer_by_ai) && <div className="card-flat small">Đề tải lên không ghi đáp án ở một số câu. AI đã tự giải các câu này (gắn nhãn <b>Đáp án do AI xác định</b>). Thầy cô vui lòng kiểm tra lại và bấm <b>Sửa</b> nếu cần.</div>}
      {(drafts || []).map((q, index) => {
        const reason = validateQuestion(fromApi(q));
        const isEditing = editing?.index === index;
        return <div className="card stack-sm" key={index} id={`draft-q-${index}`} style={reason && !isEditing ? { borderColor: 'var(--red)' } : undefined}>
          {isEditing
            ? <><b>Sửa câu {index + 1}</b><QuestionEditor compact value={editing.form} onChange={(form) => setEditing({ index, form })} />
              {validateQuestion(editing.form) && <div className="form-error">Câu này {INVALID_REASON[validateQuestion(editing.form)]}.</div>}</>
            : <><QuestionView q={q} index={index + 1} points={q.points} /><Field label={`Điểm câu ${index + 1}`} hint="Có thể sửa điểm AI tạm tính trước khi lưu đề."><input className="input" type="number" min="0.25" max="100" step="0.25" value={q.points ?? 1} onChange={(event) => setDrafts(drafts.map((draft, i) => i === index ? { ...draft, points: event.target.value } : draft))} /></Field></>}
          {!isEditing && reason && <div className="form-error">Câu {index + 1} {INVALID_REASON[reason]}. Bấm "Sửa" để bổ sung.</div>}
          {!isEditing && q.answer_by_ai && !reason && <div><Badge tone="orange">Đáp án do AI xác định — cần kiểm tra</Badge></div>}
          <div className="row-wrap">
            {isEditing
              ? <><button className="btn btn-primary btn-sm" disabled={!!validateQuestion(editing.form)} onClick={() => { setDrafts(drafts.map((d, i) => i === index ? toDraft(editing.form, d) : d)); setEditing(null); }}><Check size={15} /> Xong</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>Hủy</button></>
              : <button className="btn btn-ghost btn-sm" disabled={!!editing} onClick={() => setEditing({ index, form: fromApi(q) })}><Pencil size={15} /> Sửa</button>}
            <button className="btn btn-ghost btn-sm" disabled={!!editing} onClick={() => setDrafts(drafts.filter((_, i) => i !== index))}><Trash2 size={15} /> Xóa</button>
          </div>
        </div>;
      })}
    </div>}

    <AiWorking open={busy} title={working?.title} hint={working?.hint} steps={working?.steps} />
    <div className="sticky-bottom row between">
      <button className="btn" disabled={step === 1 || busy} onClick={() => setStep(step - 1)}><ChevronLeft size={17} /> Quay lại</button>
      {step === 1 && <button className="btn btn-primary" disabled={!canLeaveInfo || busy} onClick={() => setStep(2)}>Tiếp tục <ChevronRight size={17} /></button>}
      {step === 2 && <button className="btn btn-primary" disabled={!canLeaveContent} onClick={() => setStep(3)}>Tiếp tục <ChevronRight size={17} /></button>}
      {step === 3 && mode === 'AI' && <button className="btn btn-gradient" disabled={busy || totalQuestions < 1 || totalQuestions > 40} onClick={generate}><Sparkles size={17} /> Tạo đề bằng AI</button>}
      {step === 3 && mode === 'MANUAL' && <button className="btn btn-primary" disabled={!manualItems.length} onClick={finish}><Save size={17} /> Cấu hình & xuất bản</button>}
      {step === 4 && <AsyncButton className="btn btn-primary" onClick={finish} disabled={!drafts?.length || invalidDraftPoints >= 0}><Save size={17} /> Cấu hình & xuất bản</AsyncButton>}
    </div>
  </div>;
}
