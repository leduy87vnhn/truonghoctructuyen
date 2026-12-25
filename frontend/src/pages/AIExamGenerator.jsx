import { useRef, useState } from 'react';
import MathText from '../components/MathText.jsx';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Download, FileSpreadsheet, Pencil, Plus, RotateCcw, Save, Sparkles, Trash2, Upload, Wand2, X } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Badge, ErrorBox, Field, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';
import { fromApi, QTYPES, QuestionEditor, QuestionView, toPayload, validateQuestion } from './QuestionEditor.jsx';
import { ExamInfoForm, emptyExamInfo, examInfoPayload } from './Exams.jsx';
import AiWorking from '../components/AiWorking.jsx';

// Mẫu cơ cấu đề có sẵn (tổng 10 điểm)
const PRESETS = {
  mixed: [
    { type: 'single_choice', count: 8, points: 0.5 },
    { type: 'true_false', count: 4, points: 0.25 },
    { type: 'short_answer', count: 2, points: 0.5 },
    { type: 'essay', count: 2, points: 2 },
  ],
  quiz15: [{ type: 'single_choice', count: 10, points: 1 }],
  mcq: [
    { type: 'single_choice', count: 16, points: 0.5 },
    { type: 'multiple_choice', count: 4, points: 0.5 },
  ],
  essay: [{ type: 'essay', count: 4, points: 2.5 }],
};

export default function AIExamGenerator() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const toast = useToast();
  const errText = useErrorText();
  const status = useApi('/ai/status');
  const [info, setInfo] = useState({ ...emptyExamInfo(), kind: 'test', durationMinutes: 45 });
  const [topic, setTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [difficultyCounts, setDifficultyCounts] = useState({ recognition: 4, comprehension: 4, application_low: 4, application_high: 4 });
  const [notes, setNotes] = useState('');
  const [sections, setSections] = useState(PRESETS.mixed);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState(null);
  const [editing, setEditing] = useState(null); // { index, form }
  const [matrixFile, setMatrixFile] = useState('');
  const [matrixFileId, setMatrixFileId] = useState(null);
  const [matrixRequirements, setMatrixRequirements] = useState([]);
  const [matrixWarnings, setMatrixWarnings] = useState([]);
  const [matrixTotalScore, setMatrixTotalScore] = useState(null);
  // Nội dung chữ của ma trận chỉ dùng nội bộ để gửi cho AI; người dùng xem bản preview dạng bảng.
  const [matrixSourceText, setMatrixSourceText] = useState('');
  const [matrixPreview, setMatrixPreview] = useState([]);
  const matrixInput = useRef(null);

  const qCount = sections.reduce((s, x) => s + (Number(x.count) || 0), 0);
  const difficultyTotal = Object.values(difficultyCounts).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const calculatedTotal = sections.reduce((s, x) => s + (Number(x.count) || 0) * (Number(x.points) || 0), 0);
  const total = matrixTotalScore ?? calculatedTotal;
  const draftTotal = drafts?.reduce((s, q) => s + Number(q.points || 0), 0) || 0;
  const clearImportedMatrix = () => { setMatrixRequirements([]); setMatrixWarnings([]); setMatrixTotalScore(null); setMatrixFile(''); setMatrixSourceText(''); setMatrixPreview([]); };
  const missing = [
    !status.data?.enabled && 'chức năng AI chưa được bật',
    !info.subject && 'chọn "Môn học" (mục 1)',
    topic.trim().length < 2 && 'nhập "Chủ đề / phạm vi kiến thức" (mục 2)',
    qCount < 1 && 'cơ cấu đề cần ít nhất 1 câu',
    qCount > 40 && 'cơ cấu đề tối đa 40 câu',
    sections.some((s) => !(Number(s.count) >= 1) || !(Number(s.points) > 0)) && 'mỗi phần trong cơ cấu đề phải có số câu và điểm mỗi câu',
    qCount >= 1 && difficultyTotal !== qCount && `phân bổ độ khó (${difficultyTotal} câu) phải bằng tổng số câu (${qCount})`,
  ].filter(Boolean);
  const setSec = (i, patch) => { clearImportedMatrix(); setSections(sections.map((s, j) => (j === i ? { ...s, ...patch } : s))); };

  const uploadMatrix = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const parsed = await api.upload('/ai/parse-matrix', form);
      setSections(parsed.sections);
      setDifficultyCounts(parsed.difficultyCounts);
      setMatrixSourceText(parsed.sourceText || '');
      setMatrixPreview(parsed.preview || []);
      setMatrixRequirements(parsed.requirements || []);
      setMatrixWarnings(parsed.warnings || []);
      setMatrixTotalScore(Number(parsed.totalScore) || 0);
      setMatrixFile(file.name);
      setMatrixFileId(parsed.matrixFileId || null);
      toast.success('Đã tải và áp dụng ma trận đề.');
    } catch (error) {
      toast.error(errText(error));
    }
  };

  const generate = async () => {
    setBusy(true);
    try {
      const r = await api.post('/ai/generate-exam', {
        title: info.title || null,
        subject: info.subject || null,
        gradeLevel: info.gradeLevel || null,
        topic,
        difficultyCounts: Object.fromEntries(Object.entries(difficultyCounts).map(([key, value]) => [key, Number(value) || 0])),
        notes: notes || null,
        sourceText: [sourceText.trim(), matrixSourceText && `[Ma trận đề: ${matrixFile}]\n${matrixSourceText}`].filter(Boolean).join('\n\n').slice(0, 15000) || null,
        matrixRequirements,
        matrixFileId,
        kind: info.kind || null,
        assessmentType: info.assessmentType || null,
        sections: sections.map((s) => ({ type: s.type, count: Number(s.count), points: Number(s.points) })),
      });
      setDrafts(r.questions);
      if (r.questions.length < r.requested) toast.info(t('aiExam.fewer', { got: r.questions.length, want: r.requested }));
      window.scrollTo(0, 0);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const forms = drafts.map(fromApi);
    const bad = forms.map(validateQuestion).findIndex(Boolean);
    if (bad >= 0) return toast.error(`${t('aiExam.question')} ${bad + 1}: ${t(`questions.invalid.${validateQuestion(forms[bad])}`)}`);
    try {
      const exam = await api.post('/exams/from-questions', {
        exam: { ...examInfoPayload({ ...info, title: info.title || topic.slice(0, 150) }) },
        questions: forms.map(toPayload),
      });
      toast.success(t('aiExam.saved'));
      nav(`/exams/${exam.id}?step=content`);
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const applyEdit = () => {
    const bad = validateQuestion(editing.form);
    if (bad) return toast.error(t(`questions.invalid.${bad}`));
    const p = toPayload(editing.form);
    const q = { ...p, correct_answer: p.correctAnswer, grade_level: p.gradeLevel };
    setDrafts(drafts.map((d, i) => (i === editing.index ? { ...d, ...q } : d)));
    setEditing(null);
  };

  if (status.loading) return <Spinner />;

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <PageHead back="/exams" title={<span className="row"><Wand2 color="var(--pink)" /> {t('aiExam.title')}</span>} sub={t('aiExam.sub')} />
      {status.data && !status.data.enabled && <div className="form-error">{t('errors.AI_DISABLED')}</div>}
      {status.error && <ErrorBox error={status.error} />}

      {!drafts ? (
        <>
          <div className="card stack">
            <h3>1. {t('aiExam.examInfo')}</h3>
            <div className="xs muted">Các mục có dấu <span className="req">*</span> là bắt buộc.</div>
            <ExamInfoForm value={info} onChange={setInfo} titleRequired={false} titleHint="Bỏ trống thì dùng chủ đề làm tiêu đề." />
          </div>

          <div className="card stack">
            <h3>2. {t('aiExam.content')}</h3>
            <Field label={t('aiExam.topic')} hint={t('aiExam.topicHint')} required>
              <textarea className="textarea" style={{ minHeight: 70 }} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t('aiExam.topicPh')} />
            </Field>
            <Field label={t('aiExam.source')} hint={t('aiExam.sourceHint')}>
              <textarea className="textarea" value={sourceText} onChange={(e) => setSourceText(e.target.value)} maxLength={15000} placeholder={t('aiExam.sourcePh')} />
            </Field>
            <Field required label="Phân bổ độ khó" hint="Tổng số câu Dễ, Trung bình và Khó phải bằng tổng số câu trong ma trận đề.">
              <div className="grid-2">
                {['recognition', 'comprehension', 'application_low', 'application_high'].map((level) => (
                  <Field key={level} label={t(`difficulty.${level}`)}>
                    <input className="input" type="number" min="0" max="40" value={difficultyCounts[level]} onChange={(e) => { clearImportedMatrix(); setDifficultyCounts({ ...difficultyCounts, [level]: e.target.value }); }} />
                  </Field>
                ))}
              </div>
              <div className={`small ${difficultyTotal === qCount ? 'text-success' : 'form-error'}`}>
                Đã phân bổ {difficultyTotal}/{qCount} câu.
              </div>
            </Field>
          </div>

          <div className="card stack">
            <div className="row between">
              <h3>3. {t('aiExam.matrix')}</h3>
              <Badge tone={total === 10 ? 'green' : 'orange'}>{t('aiExam.summary', { q: qCount, p: Math.round(total * 100) / 100 })}</Badge>
            </div>
            {total > 10 && <div className="form-error">Cảnh báo: Tổng điểm hiện tại là {Math.round(total * 100) / 100}, đang lớn hơn 10 điểm.</div>}
            {matrixWarnings.map((warning) => <div className="form-error" key={warning}>{warning}</div>)}
            <div className="row-wrap">
              <a className="btn btn-ghost btn-sm" href="/templates/Ma_tran_va_dac_ta_de_kiem_tra_Template.xlsx" download>
                <Download size={16} /> Ma Trận Mẫu
              </a>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => matrixInput.current?.click()}>
                <Upload size={16} /> Tải Lên Ma Trận
              </button>
              <input ref={matrixInput} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={uploadMatrix} />
              {matrixFile && (
                <span className="row small" style={{ gap: 4 }}>
                  <FileSpreadsheet size={16} color="var(--green, #16a34a)" /> {matrixFile}
                  <button className="btn btn-ghost btn-icon btn-sm" type="button" title="Bỏ ma trận đã tải" onClick={clearImportedMatrix}><X size={14} /></button>
                </span>
              )}
            </div>
            {matrixPreview.length > 0 && <SheetPreview sheets={matrixPreview} />}
            <div className="chips">
              {Object.keys(PRESETS).map((k) => <button key={k} className="chip" onClick={() => {
                clearImportedMatrix();
                const next = PRESETS[k];
                const count = next.reduce((sum, section) => sum + section.count, 0);
                const base = Math.floor(count / 4);
                const remainder = count % 4;
                setSections(next);
                setDifficultyCounts({
                  recognition: base + (remainder > 0 ? 1 : 0),
                  comprehension: base + (remainder > 1 ? 1 : 0),
                  application_low: base + (remainder > 2 ? 1 : 0),
                  application_high: base,
                });
              }}>{t(`aiExam.preset.${k}`)}</button>)}
            </div>
            {sections.map((s, i) => (
              <div key={i} className="card-flat stack-sm" style={{ padding: 12 }}>
                <div className="row">
                  <select className="select input-sm grow" value={s.type} onChange={(e) => setSec(i, { type: e.target.value })}>
                    {QTYPES.map((q) => <option key={q} value={q}>{t(`qtype.${q}`)}</option>)}
                  </select>
                  {sections.length > 1 && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { clearImportedMatrix(); setSections(sections.filter((_, j) => j !== i)); }}><X size={16} /></button>}
                </div>
                <div className="grid-2">
                  <Field label={t('aiExam.count')} required><input className="input input-sm" type="number" min="1" max="30" value={s.count} onChange={(e) => setSec(i, { count: e.target.value })} /></Field>
                  <Field label={t('aiExam.pointsEach')} required><input className="input input-sm" type="number" min="0.25" step="0.25" value={s.points} onChange={(e) => setSec(i, { points: e.target.value })} /></Field>
                </div>
              </div>
            ))}
            {sections.length < 5 && <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => { clearImportedMatrix(); setSections([...sections, { type: 'single_choice', count: 5, points: 1 }]); }}><Plus size={16} /> {t('aiExam.addSection')}</button>}
            <Field label={t('ai.notes')}><textarea className="textarea" style={{ minHeight: 60 }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('aiExam.notesPh')} /></Field>
          </div>

          <div className="sticky-bottom stack-sm">
            {missing.length > 0 && <div className="small form-error">Chưa thể tạo đề: {missing.join('; ')}.</div>}
            <AiWorking open={busy} title="AI đang soạn đề và tính đáp án" />
            <button className="btn btn-gradient btn-lg btn-block" onClick={generate} disabled={busy || missing.length > 0}>
              {busy ? <><Spinner small /> {t('aiExam.generating')}</> : <><Sparkles size={18} /> {t('aiExam.generate', { n: qCount })}</>}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="ai-box row-wrap between">
            <span className="small">{t('aiExam.reviewHint')}</span>
            <Badge tone={draftTotal === 10 ? 'green' : 'orange'}>{t('aiExam.summary', { q: drafts.length, p: Math.round(draftTotal * 100) / 100 })}</Badge>
          </div>
          {drafts.map((q, i) => (
            <div key={i} className="card stack-sm">
              <QuestionView q={q} index={i + 1} points={q.points} />
              {q.explanation && <div className="xs muted pre-wrap" style={{ paddingLeft: 40 }}>💡 <MathText text={q.explanation} /></div>}
              <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ index: i, form: fromApi(q) })}><Pencil size={15} /> {t('common.edit')}</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}><Trash2 size={15} color="var(--red)" /></button>
              </div>
            </div>
          ))}
          <div className="sticky-bottom row">
            <button className="btn grow" onClick={() => setDrafts(null)}><RotateCcw size={16} /> {t('aiExam.back')}</button>
            <AsyncButton className="btn btn-primary grow" onClick={save} disabled={!drafts.length}><Save size={16} /> {t('aiExam.save')}</AsyncButton>
          </div>
        </>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={t('questions.edit')} size="lg">
        {editing && (
          <>
            <QuestionEditor value={editing.form} onChange={(form) => setEditing({ ...editing, form })} />
            <div className="modal-foot">
              <button className="btn" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
              <button className="btn btn-primary" onClick={applyEdit}>{t('common.apply')}</button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

const colName = (n) => { let s = ''; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s; };

// Hiển thị file Excel đã tải lên dưới dạng bảng giống Excel (có tab trang tính, ô gộp, màu nền).
function SheetPreview({ sheets }) {
  const [active, setActive] = useState(0);
  const sheet = sheets[Math.min(active, sheets.length - 1)];
  return (
    <div className="xlsx-preview">
      {sheets.length > 1 && (
        <div className="xlsx-tabs">
          {sheets.map((s, i) => <button key={s.name} type="button" className={i === active ? 'active' : ''} onClick={() => setActive(i)}>{s.name}</button>)}
        </div>
      )}
      <div className="xlsx-scroll">
        <table className="xlsx-grid" style={{ width: 36 + sheet.columns.reduce((a, b) => a + b, 0) }}>
          <colgroup>
            <col style={{ width: 36 }} />
            {sheet.columns.map((w, i) => <col key={i} style={{ width: w }} />)}
          </colgroup>
          <thead>
            <tr><th className="rowhead" />{sheet.columns.map((_, i) => <th key={i}>{colName(i + 1)}</th>)}</tr>
          </thead>
          <tbody>
            {sheet.rows.map((row) => (
              <tr key={row.r} style={row.h ? { height: row.h } : undefined}>
                <td className="rowhead">{row.r}</td>
                {row.cells.map((cell) => (
                  <td
                    key={cell.c}
                    rowSpan={cell.rs}
                    colSpan={cell.cs}
                    className={cell.s?.big ? 'big' : undefined}
                    style={{
                      fontWeight: cell.s?.b ? 700 : undefined,
                      fontStyle: cell.s?.i ? 'italic' : undefined,
                      color: cell.s?.color,
                      background: cell.s?.bg,
                      textAlign: cell.s?.align,
                    }}
                  >
                    {cell.v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.truncated && <div className="xs muted" style={{ padding: '4px 8px' }}>Chỉ hiển thị 200 dòng / 40 cột đầu tiên.</div>}
    </div>
  );
}
