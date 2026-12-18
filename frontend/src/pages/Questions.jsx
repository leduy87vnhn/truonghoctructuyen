import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Copy, FileQuestion, MoreVertical, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import SubjectGradeFields, { useSubjects } from '../components/SubjectGradeFields.jsx';
import { AsyncButton, Badge, Empty, ErrorBox, Field, Modal, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../ui.jsx';
import { emptyQuestion, fromApi, QTYPES, QuestionEditor, QuestionView, toPayload, validateQuestion } from './QuestionEditor.jsx';
import AiWorking from '../components/AiWorking.jsx';

/** Chọn không gian đích để sao chép học liệu */
export function CopyToModal({ open, onClose, onCopy }) {
  const { t } = useTranslation();
  const { workspaces, workspace } = useAuth();
  const targets = workspaces.filter((w) => w.id !== workspace?.id && (w.permissions || []).includes('exam.manage'));
  return (
    <Modal open={open} onClose={onClose} title={t('share.copyTo')}>
      <p className="small muted mb-3">{t('share.copyDesc')}</p>
      {targets.length === 0 ? <p className="muted">{t('share.noTargets')}</p> : (
        <div className="stack-sm">
          {targets.map((w) => (
            <AsyncButton key={w.id} className="btn btn-block" style={{ justifyContent: 'flex-start' }} onClick={() => onCopy(w.id)}>
              {w.type === 'personal' ? t('workspace.personal') : w.name}
            </AsyncButton>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function AIQuestionsModal({ open, onClose, onSaved }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errText = useErrorText();
  const [f, setF] = useState({
    subject: '', gradeLevel: '', topic: '', type: 'single_choice', notes: '',
    difficultyCounts: { recognition: 2, comprehension: 1, application_low: 1, application_high: 1 },
  });
  const [drafts, setDrafts] = useState(null);
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);
  const difficultyLevels = ['recognition', 'comprehension', 'application_low', 'application_high'];
  const totalCount = difficultyLevels.reduce((sum, level) => sum + Number(f.difficultyCounts[level] || 0), 0);

  const generate = async () => {
    setBusy(true);
    try {
      const r = await api.post('/ai/generate-questions', {
        ...f,
        difficultyCounts: Object.fromEntries(difficultyLevels.map((level) => [level, Number(f.difficultyCounts[level] || 0)])),
        subject: f.subject || null,
        gradeLevel: f.gradeLevel || null,
        notes: f.notes || null,
      });
      setDrafts(r.questions);
      setSelected(Object.fromEntries(r.questions.map((_, i) => [i, true])));
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const qs = drafts.filter((_, i) => selected[i]).map((q) => toPayload(fromApi(q)));
    try {
      const r = await api.post('/questions/bulk', { questions: qs, generatedByAi: true });
      toast.success(t('questions.savedN', { n: r.created }));
      setDrafts(null);
      onSaved();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={<span className="row"><Sparkles size={20} color="var(--primary)" /> {t('ai.generateQuestions')}</span>} size="lg">
      {!drafts ? (
        <div className="stack">
          <Field label={t('ai.topic')}><input className="input" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} placeholder={t('ai.topicPh')} /></Field>
          <SubjectGradeFields subject={f.subject} gradeLevel={f.gradeLevel} onChange={(p) => setF((v) => ({ ...v, ...p }))} subjectRequired={false} />
          <Field label={t('questions.type')}>
            <select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              {QTYPES.map((q) => <option key={q} value={q}>{t(`qtype.${q}`)}</option>)}
            </select>
          </Field>
          <div>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="small"><strong>{t('questions.difficulty')}</strong></span>
              <span className={`small ${totalCount < 1 || totalCount > 20 ? 'text-danger' : 'muted'}`}>{t('ai.count')}: {totalCount}/20</span>
            </div>
            <div className="grid-2">
              {difficultyLevels.map((level) => (
                <Field key={level} label={t(`difficulty.${level}`)}>
                  <input className="input" type="number" min="0" max="20" value={f.difficultyCounts[level]}
                    onChange={(e) => setF({ ...f, difficultyCounts: { ...f.difficultyCounts, [level]: e.target.value } })} />
                </Field>
              ))}
            </div>
          </div>
          <Field label={t('ai.notes')}><textarea className="textarea" style={{ minHeight: 60 }} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <AiWorking open={busy} title="AI đang soạn câu hỏi và tính đáp án" steps={['Đang phân tích chủ đề…', 'Đang soạn câu hỏi theo mức độ…', 'Đang giải từng câu để tính đáp án…', 'Đang viết lời giải, chia điểm…', 'Đang kiểm tra lại…']} hint="Thường mất 15–45 giây." />
          <button className="btn btn-gradient btn-lg" onClick={generate} disabled={busy || f.topic.trim().length < 2 || totalCount < 1 || totalCount > 20}>
            {busy ? <><Spinner small /> {t('ai.generating')}</> : <><Sparkles size={18} /> {t('ai.generate')}</>}
          </button>
        </div>
      ) : (
        <div className="stack">
          <p className="small muted">{t('ai.reviewHint')}</p>
          {drafts.map((q, i) => (
            <label key={i} className="card-flat row" style={{ alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="checkbox" checked={!!selected[i]} onChange={(e) => setSelected({ ...selected, [i]: e.target.checked })} style={{ width: 20, height: 20, accentColor: 'var(--primary)' }} />
              <div className="grow"><QuestionView q={q} index={i + 1} points={q.points} /></div>
            </label>
          ))}
          <div className="modal-foot">
            <button className="btn" onClick={() => setDrafts(null)}>{t('ai.regenerate')}</button>
            <AsyncButton className="btn btn-primary" onClick={save} disabled={!Object.values(selected).some(Boolean)}>{t('questions.saveSelected')}</AsyncButton>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Môn ưu tiên lên đầu, theo đúng thứ tự này; so khớp không phân biệt dấu "hoá/hóa", "lý/lí". */
const PRIORITY_SUBJECTS = [
  ['toán'], ['ngữ văn', 'văn', 'tiếng việt'], ['tiếng anh', 'anh văn'], ['vật lí', 'vật lý'],
  ['hóa học', 'hoá học'], ['sinh học'], ['lịch sử'], ['địa lí', 'địa lý'],
];
const NONE = '__none__';
const ALL = '__all__';
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFC');
const priorityOf = (name) => {
  const n = norm(name);
  const i = PRIORITY_SUBJECTS.findIndex((names) => names.includes(n));
  return i < 0 ? Infinity : i;
};

/** Thanh tab môn học cuộn ngang: nút mũi tên, lăn chuột, tự cuộn tới tab đang chọn. */
function SubjectTabs({ tabs, value, onChange }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', update);
    return () => { el.removeEventListener('wheel', onWheel); window.removeEventListener('resize', update); };
  }, [tabs.length]);
  useEffect(() => {
    ref.current?.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  const scroll = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: 'smooth' });
  return (
    <div className="subject-tabs">
      {edge.left && <button type="button" className="subject-tabs-arrow left" onClick={() => scroll(-1)} aria-label="Cuộn trái"><ChevronLeft size={18} /></button>}
      <div className="tabs" ref={ref} onScroll={update} role="tablist">
        {tabs.map((tb) => (
          <button key={tb.key} type="button" role="tab" aria-selected={value === tb.key} className={`tab ${value === tb.key ? 'active' : ''}`} onClick={() => onChange(tb.key)}>
            {tb.label} <span className="badge">{tb.n}</span>
          </button>
        ))}
      </div>
      {edge.right && <button type="button" className="subject-tabs-arrow right" onClick={() => scroll(1)} aria-label="Cuộn phải"><ChevronRight size={18} /></button>}
    </div>
  );
}

export default function Questions() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [filters, setFilters] = useState({ q: '', type: '' });
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState(null); // tên môn | NONE | ALL; null = chưa chọn (lấy tab đầu)
  const [counts, setCounts] = useState(null); // [{subject, n}] của cả không gian
  const catalog = useSubjects();
  const tabs = useMemo(() => {
    if (!counts) return [];
    const order = new Map(catalog.map((c, i) => [norm(c.name), i]));
    const named = counts.filter((c) => c.subject).sort((a, b) =>
      priorityOf(a.subject) - priorityOf(b.subject)
      || (order.get(norm(a.subject)) ?? 1e6) - (order.get(norm(b.subject)) ?? 1e6)
      || a.subject.localeCompare(b.subject, 'vi'));
    const none = counts.find((c) => !c.subject);
    const total = counts.reduce((sum, c) => sum + c.n, 0);
    return [
      ...named.map((c) => ({ key: c.subject, label: c.subject, n: c.n })),
      ...(none ? [{ key: NONE, label: 'Chưa phân môn', n: none.n }] : []),
      ...(named.length + (none ? 1 : 0) > 1 ? [{ key: ALL, label: t('common.all'), n: total }] : []),
    ];
  }, [counts, catalog, t]);
  const current = tab && tabs.some((x) => x.key === tab) ? tab : tabs[0]?.key || null;
  const subjectParam = current && current !== ALL ? current : '';
  const ready = counts !== null;
  const qs = new URLSearchParams({
    ...(search && { q: search }), ...(filters.type && { type: filters.type }), ...(subjectParam && { subject: subjectParam }),
  }).toString();
  const { data, loading, error, reload } = useApi(`/questions${qs ? `?${qs}` : ''}`, [qs]);
  useEffect(() => {
    if (data?.facets?.subject_counts) setCounts(data.facets.subject_counts);
    else if (data && !data.facets?.subject_counts) setCounts([]);
  }, [data]);
  const [editing, setEditing] = useState(null); // {id?, form}
  const [aiOpen, setAiOpen] = useState(false);
  const [copying, setCopying] = useState(null);
  const [menu, setMenu] = useState(null);
  const toast = useToast();
  const errText = useErrorText();
  const confirm = useConfirm();
  const canEdit = can('question.manage');

  const save = async () => {
    const bad = validateQuestion(editing.form);
    if (bad) return toast.error(t(`questions.invalid.${bad}`));
    try {
      if (editing.id) {
        const r = await api.put(`/questions/${editing.id}`, toPayload(editing.form));
        toast.success(t('questions.newVersion', { v: r.version }));
      } else {
        await api.post('/questions', toPayload(editing.form));
        toast.success(t('common.saved'));
      }
      setEditing(null);
      reload();
    } catch (e) {
      toast.error(errText(e));
    }
  };
  const remove = async (q) => {
    if (!(await confirm({ message: t('questions.deleteConfirm'), danger: true }))) return;
    await api.del(`/questions/${q.id}`);
    reload();
  };

  return (
    <div className="stack">
      <PageHead
        title={t('nav.questionBank')}
        sub={t('questions.sub')}
        actions={canEdit && (
          <>
            {can('ai.use') && <button className="btn btn-soft" onClick={() => setAiOpen(true)}><Sparkles size={18} /> {t('ai.generateQuestions')}</button>}
            <button className="btn btn-primary" onClick={() => setEditing({ form: emptyQuestion('single_choice', { subject: subjectParam && subjectParam !== NONE ? subjectParam : '' }) })}><Plus size={18} /> {t('questions.create')}</button>
          </>
        )}
      />
      {ready && tabs.length > 0 && <SubjectTabs tabs={tabs} value={current} onChange={setTab} />}
      <form className="input-icon" onSubmit={(e) => { e.preventDefault(); setSearch(filters.q); }}>
        <Search size={18} />
        <input className="input" placeholder={t('questions.search')} value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} onBlur={() => setSearch(filters.q)} />
      </form>
      <div className="chips">
        <button className={`chip ${!filters.type ? 'active' : ''}`} onClick={() => setFilters({ ...filters, type: '' })}>{t('common.all')}</button>
        {QTYPES.map((ty) => <button key={ty} className={`chip ${filters.type === ty ? 'active' : ''}`} onClick={() => setFilters({ ...filters, type: ty })}>{t(`qtype.${ty}`)}</button>)}
      </div>

      {loading || (!ready && !error) ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <Empty icon={FileQuestion} title={t('questions.empty')} desc={t('questions.emptyDesc')} />
      ) : (
        <div className="stack-sm">
          <div className="small muted">{t('questions.total', { n: data.items.length })}</div>
          {data.items.map((q) => (
            <div key={q.id} className="card row" style={{ alignItems: 'flex-start' }}>
              <div className="grow">
                <QuestionView q={q} points={q.default_points} />
                {q.content_origin === 'AI' && <Badge tone="pink"><Sparkles size={12} /> Tạo bởi AI</Badge>}
                <div className="xs muted mt-2">v{q.current_version} · {q.created_by_name}{q.used_in_exams > 0 ? ` · ${t('questions.usedIn', { n: q.used_in_exams })}` : ''}</div>
              </div>
              {canEdit && (
                <div className="dropdown">
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setMenu(menu === q.id ? null : q.id)}><MoreVertical size={18} /></button>
                  {menu === q.id && (
                    <div className="menu" onMouseLeave={() => setMenu(null)}>
                      <button onClick={() => { setMenu(null); setEditing({ id: q.id, form: fromApi(q) }); }}><Pencil size={16} /> {t('common.edit')}</button>
                      {can('content.share') && <button onClick={() => { setMenu(null); setCopying(q); }}><Copy size={16} /> {t('share.copyTo')}</button>}
                      <button onClick={() => { setMenu(null); remove(q); }} style={{ color: 'var(--red)' }}><Trash2 size={16} /> {t('common.delete')}</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? t('questions.edit') : t('questions.create')} size="lg">
        {editing && (
          <>
            {editing.id && <div className="ai-box small mb-3">{t('questions.versionNote')}</div>}
            <QuestionEditor value={editing.form} onChange={(form) => setEditing({ ...editing, form })} />
            <div className="modal-foot">
              <button className="btn" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
              <AsyncButton className="btn btn-primary" onClick={save}>{t('common.save')}</AsyncButton>
            </div>
          </>
        )}
      </Modal>
      <AIQuestionsModal open={aiOpen} onClose={() => setAiOpen(false)} onSaved={() => { setAiOpen(false); reload(); }} />
      <CopyToModal
        open={!!copying}
        onClose={() => setCopying(null)}
        onCopy={async (wsId) => {
          try {
            await api.post(`/questions/${copying.id}/copy-to`, { workspaceId: wsId });
            toast.success(t('share.copied'));
            setCopying(null);
          } catch (e) {
            toast.error(errText(e));
          }
        }}
      />
    </div>
  );
}
