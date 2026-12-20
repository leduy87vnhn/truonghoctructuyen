import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bookmark, BookmarkX, ClipboardList, Copy, Download, FileStack, Hash, MoreVertical, Plus, Search, Send, Share2, Sparkles, Trash2, Users, Wand2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import SubjectGradeFields from '../components/SubjectGradeFields.jsx';
import { AsyncButton, Badge, Empty, ErrorBox, ExamStatusBadge, Field, Modal, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../ui.jsx';
import AssignModal from './AssignModal.jsx';
import { CopyToModal } from './Questions.jsx';
import { useSubjects } from '../components/SubjectGradeFields.jsx';
import { SubjectTabs, buildSubjectTabs, ALL } from '../components/SubjectTabs.jsx';
import MathText from '../components/MathText.jsx';

export const ASSESSMENT_TYPES = [
  ['PRACTICE', 'Luyện tập'], ['ORAL', 'Kiểm tra miệng'], ['FIFTEEN_MINUTE', 'Kiểm tra 15 phút'], ['FORTY_FIVE_MINUTE', 'Kiểm tra 45 phút'],
  ['MIDTERM_1', 'Giữa học kỳ 1'], ['FINAL_1', 'Học kỳ 1'], ['MIDTERM_2', 'Giữa học kỳ 2'], ['FINAL_2', 'Học kỳ 2'], ['OTHER', 'Khác'],
];
const assessmentLabel = (value) => ASSESSMENT_TYPES.find(([key]) => key === value)?.[1] || 'Khác';

export function ExamInfoForm({ value: f, onChange, titleRequired = true, titleHint }) {
  const { t } = useTranslation();
  const set = (k) => (e) => onChange({ ...f, [k]: e.target.value });
  return (
    <div className="stack">
      <Field label={t('exams.title')} required={titleRequired} hint={titleHint}><input className="input" value={f.title} onChange={set('title')} placeholder={t('exams.titlePh')} /></Field>
      <div className="seg">
        <button type="button" className={f.kind === 'exercise' ? 'active' : ''} onClick={() => onChange({ ...f, kind: 'exercise' })}>{t('exams.kind.exercise')}</button>
        <button type="button" className={f.kind === 'test' ? 'active' : ''} onClick={() => onChange({ ...f, kind: 'test' })}>{t('exams.kind.test')}</button>
      </div>
      <SubjectGradeFields subject={f.subject} gradeLevel={f.gradeLevel} onChange={(p) => onChange({ ...f, ...p })} />
      <Field label={t('exams.duration')} hint={t('exams.durationHint')}>
        <input className="input" type="number" min="1" value={f.durationMinutes} onChange={set('durationMinutes')} />
      </Field>
      <Field label="Loại kiểm tra"><select className="select" value={f.assessmentType || 'OTHER'} onChange={set('assessmentType')}>{ASSESSMENT_TYPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      <Field label={t('common.description')}><textarea className="textarea" style={{ minHeight: 70 }} value={f.description} onChange={set('description')} /></Field>
    </div>
  );
}

export const emptyExamInfo = () => ({ title: '', kind: 'exercise', subject: '', gradeLevel: '', durationMinutes: '', description: '', assessmentType: 'OTHER' });
export const examInfoPayload = (f) => ({
  title: f.title,
  kind: f.kind,
  subject: f.subject || null,
  gradeLevel: f.gradeLevel || null,
  durationMinutes: f.durationMinutes ? Number(f.durationMinutes) : null,
  description: f.description || null,
  assessmentType: f.assessmentType || 'OTHER',
});

function ExamLibrarySearch({ open, onClose, onSaved }) {
  const subjects = useSubjects();
  const [filters, setFilters] = useState({ gradeLevel: '', subjectId: '', assessmentType: '', publishedFrom: '', publishedTo: '' });
  const [results, setResults] = useState(null), [busy, setBusy] = useState(false);
  const toast = useToast(), errText = useErrorText();
  const search = async () => { setBusy(true); try { const qs = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, value]) => value))).toString(); setResults(await api.get(`/exams/library/search${qs ? `?${qs}` : ''}`)); } catch (error) { toast.error(errText(error)); } finally { setBusy(false); } };
  const save = async (exam) => { try { const saved = await api.post(`/exams/library/${exam.id}/save`); setResults((items) => items.map((item) => item.id === exam.id ? { ...item, saved: true } : item)); if (!saved.alreadySaved) toast.success('Đã lưu đề và các câu hỏi vào kho của bạn.'); onSaved(); } catch (error) { toast.error(errText(error)); } };
  return <Modal open={open} onClose={onClose} title="Tìm đề trong thư viện" size="lg"><div className="stack">
    <p className="small muted">Mỗi lần tìm, hệ thống chọn ngẫu nhiên tối đa 10 đề đã xuất bản phù hợp điều kiện.</p>
    <div className="grid-2">
      <Field label="Khối lớp"><select className="select" value={filters.gradeLevel} onChange={(e) => setFilters({ ...filters, gradeLevel: e.target.value })}><option value="">Tất cả</option>{Array.from({ length: 12 }, (_, i) => i + 1).map((grade) => <option key={grade} value={grade}>Lớp {grade}</option>)}</select></Field>
      <Field label="Bộ môn"><select className="select" value={filters.subjectId} onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}><option value="">Tất cả</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
      <Field label="Loại kiểm tra"><select className="select" value={filters.assessmentType} onChange={(e) => setFilters({ ...filters, assessmentType: e.target.value })}><option value="">Tất cả</option>{ASSESSMENT_TYPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      <div className="grid-2"><Field label="Xuất bản từ"><input className="input" type="date" value={filters.publishedFrom} onChange={(e) => setFilters({ ...filters, publishedFrom: e.target.value })} /></Field><Field label="Đến"><input className="input" type="date" value={filters.publishedTo} onChange={(e) => setFilters({ ...filters, publishedTo: e.target.value })} /></Field></div>
    </div>
    <button className="btn btn-primary" onClick={search} disabled={busy}>{busy ? <Spinner small /> : <Search size={17} />} Tìm ngẫu nhiên 10 đề</button>
    {results && (results.length === 0 ? <Empty icon={Search} title="Không tìm thấy đề phù hợp" /> : <div className="stack-sm">{results.map((exam) => <div className="card-flat row" key={exam.id} style={{ alignItems: 'flex-start' }}><div className="grow"><b>{exam.title}</b><div className="small muted">{exam.subject} · Lớp {exam.grade_level} · {assessmentLabel(exam.assessment_type)}</div><div className="row-wrap mt-1">{exam.content_origin === 'AI' && <Badge tone="pink"><Sparkles size={12} /> AI</Badge>}<Badge>{exam.question_count} câu</Badge><Badge tone="orange">{exam.total_points} điểm</Badge></div></div><AsyncButton className="btn btn-primary btn-sm" disabled={exam.saved} onClick={() => save(exam)}><Bookmark size={15} /> {exam.saved ? 'Đã lưu' : 'Lưu đề'}</AsyncButton></div>)}</div>)}
  </div></Modal>;
}

const STATUSES = ['', 'draft', 'pending_review', 'published'];
const PAGE = 24; // số thẻ đề mỗi trang

/** "de-ab 12cd" → "DE-AB12CD"; null nếu không giống mã đề. */
export function shareCodeOf(raw) {
  const v = String(raw || '').toUpperCase().replace(/[\s-]/g, '');
  const body = v.startsWith('DE') ? v.slice(2) : v;
  return /^[A-Z0-9]{6}$/.test(body) ? `DE-${body}` : null;
}

/** Mã đề kèm nút sao chép, để giáo viên gửi cho đồng nghiệp. */
export function ShareCode({ code, compact }) {
  const toast = useToast();
  if (!code) return null;
  const copy = async (ev) => {
    ev.stopPropagation();
    try { await navigator.clipboard.writeText(code); toast.success(`Đã sao chép mã đề ${code}`); } catch { toast.error(code); }
  };
  return (
    <button type="button" className={`badge ${compact ? 'tone-gray' : 'tone-primary'}`} style={{ cursor: 'pointer', border: 0, fontFamily: 'ui-monospace, monospace', letterSpacing: 0.5 }} onClick={copy} title="Bấm để sao chép mã đề">
      <Hash size={12} /> {code}
    </button>
  );
}

/** Đề của giáo viên khác tìm được bằng mã: xem trước và sao chép về kho của mình. */
export function SharedExamCard({ code, onCopied, expanded }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errText = useErrorText();
  const { data, loading, error } = useApi(`/exams/shared/${encodeURIComponent(code)}`, [code]);
  const [open, setOpen] = useState(!!expanded);
  const [saved, setSaved] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <Empty icon={ClipboardList} title={`Không tìm thấy đề ${code}`} desc="Mã đề không đúng, hoặc đề chưa được xuất bản nên chưa chia sẻ được." />;
  const e = data.exam;
  const copy = async () => {
    try {
      const r = await api.post(`/exams/shared/${encodeURIComponent(code)}/copy`);
      toast.success('Đã sao chép đề vào kho của bạn (bản nháp).');
      onCopied(r);
    } catch (err) { toast.error(errText(err)); }
  };
  const isSaved = saved ?? e.saved;
  const toggleSave = async () => {
    try {
      if (isSaved) { await api.del(`/exams/saved/${e.id}`); setSaved(false); toast.success('Đã bỏ lưu đề.'); }
      else { await api.post(`/exams/shared/${encodeURIComponent(code)}/save`); setSaved(true); toast.success('Đã lưu đề — đề hiện trong Kho đề thi của bạn.'); }
    } catch (err) { toast.error(errText(err)); }
  };
  return (
    <div className="card stack-sm" style={{ borderColor: 'var(--primary)' }}>
      <div className="row-wrap"><Share2 size={16} color="var(--primary)" /><b className="small">Đề được chia sẻ bằng mã</b><ShareCode code={e.share_code} /></div>
      <div className="bold" style={{ fontSize: '1.05rem' }}>{e.title}</div>
      <div className="small muted">{[e.subject, e.grade_level && `${t('common.grade')} ${e.grade_level}`, e.created_by_name && `Tác giả: ${e.created_by_name}`].filter(Boolean).join(' · ')}</div>
      <div className="row-wrap">
        <Badge tone="primary">{t(`exams.kind.${e.kind}`)}</Badge>
        <Badge>{t('exams.nQuestions', { n: e.question_count })}</Badge>
        <Badge tone="orange">{t('questions.nPoints', { n: e.total_points })}</Badge>
        {e.duration_minutes && <Badge>{e.duration_minutes} phút</Badge>}
        {e.copy_count > 0 && <Badge tone="green">{e.copy_count} lượt sao chép</Badge>}
      </div>
      {open && (
        <ol className="small stack-sm" style={{ margin: 0, paddingLeft: 20 }}>
          {data.questions.map((q) => <li key={q.id}><MathText className="pre-wrap" text={q.content} /></li>)}
        </ol>
      )}
      <div className="row-wrap">
        <button className="btn btn-soft btn-sm" onClick={() => setOpen(!open)}>{open ? 'Ẩn câu hỏi' : `Xem ${data.questions.length} câu hỏi`}</button>
        {!e.mine && <AsyncButton className={`btn btn-sm ${isSaved ? 'btn-soft' : 'btn-primary'}`} onClick={toggleSave}><Bookmark size={15} /> {isSaved ? 'Đã lưu · Bỏ lưu' : 'Lưu đề'}</AsyncButton>}
        {!e.mine && <AsyncButton className="btn btn-ghost btn-sm" onClick={copy} title="Tạo bản sao riêng để chỉnh sửa"><Download size={15} /> Sao chép để chỉnh sửa</AsyncButton>}
        {e.mine && <span className="xs muted">Đề này đã có trong kho của bạn.</span>}
      </div>
    </div>
  );
}

const BAND_COLORS = ['#ef4444', '#f97316', '#eab308', '#84cc16', '#22c55e', '#0ea5e9'];

/** Badge "N lượt làm" trên thẻ đề; hover/chạm hiện phổ điểm thang 10 và vị trí "top X%". */
function ExamStatsBadge({ examId, count }) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || stats || failed) return undefined;
    let live = true;
    api.get(`/exams/${examId}/stats`)
      .then((s) => { if (live) setStats(s); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, stats, failed, examId]);
  const max = stats ? Math.max(1, ...stats.distribution.map((d) => d.count)) : 1;
  return (
    <span
      className="stats-badge"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={(ev) => { ev.stopPropagation(); setOpen((v) => !v); }}
    >
      <Badge tone="sky"><Users size={12} /> {count} lượt làm</Badge>
      {open && (
        <div className="card stats-pop stack-sm" onClick={(ev) => ev.stopPropagation()}>
          {!stats && !failed && <div className="small muted row"><Spinner small /> Đang tải…</div>}
          {failed && <div className="small muted">Chưa lấy được thống kê.</div>}
          {stats && (stats.taken > 0 ? (
            <>
              <div className="row between"><b className="small">Phổ điểm (thang 10)</b><span className="xs muted">{stats.taken} lượt làm</span></div>
              <div className="row" style={{ alignItems: 'flex-end', height: 76, gap: 4 }}>
                {stats.distribution.map((d, i) => (
                  <div key={d.label} className="grow" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, minWidth: 0 }}>
                    <span className="xs">{d.count}</span>
                    <div
                      title={`${d.label}: ${d.count}/${stats.taken}`}
                      style={{ width: '100%', maxWidth: 28, height: Math.max(2, Math.round((d.count / max) * 42)), background: BAND_COLORS[i % BAND_COLORS.length], borderRadius: '4px 4px 2px 2px' }}
                    />
                    <span className="xs muted" style={{ whiteSpace: 'nowrap' }}>{d.label}</span>
                  </div>
                ))}
              </div>
              <div className="row-wrap xs muted">
                <span>Trung bình: <b>{stats.average}</b></span>
                <span>Cao nhất: <b>{stats.max}</b></span>
                <span>Thấp nhất: <b>{stats.min}</b></span>
              </div>
              {stats.percentiles.length > 0 && (
                <div className="stack-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                  {stats.percentiles.map((p) => (
                    <div key={p.p} className="row between xs">
                      <span>Top {p.p}%</span>
                      <span className="muted">≥ {p.at_least} điểm · {p.count} người</span>
                    </div>
                  ))}
                </div>
              )}
              {stats.mine && (
                <div className="xs" style={{ color: 'var(--primary)', fontWeight: 700 }}>
                  Bạn: {stats.mine.score10} điểm — top {stats.mine.top_percent}%
                </div>
              )}
            </>
          ) : <div className="small muted">Chưa có lượt làm bài nào.</div>)}
        </div>
      )}
    </span>
  );
}

export default function Exams() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState(null); // tên môn | NONE | ALL; null = chưa chọn (lấy tab đầu)
  const [filters, setFilters] = useState({ gradeLevel: '', assessmentType: '' });
  const [showAll, setShowAll] = useState(false); // "Xem toàn bộ kho đề": xem mọi đề đã xuất bản, không chỉ kho của mình
  const catalog = useSubjects();
  const { data: subjectCounts, loading: countsLoading } = useApi(showAll ? '/exams/subject-counts?public=1' : '/exams/subject-counts', [showAll]);
  const tabs = useMemo(() => buildSubjectTabs(subjectCounts, catalog, t('common.all')), [subjectCounts, catalog, t]);
  const current = tab && tabs.some((x) => x.key === tab) ? tab : tabs[0]?.key || null;
  const subjectParam = current && current !== ALL ? current : '';
  const [page, setPage] = useState(0);
  // Đổi bộ lọc (tìm kiếm / tab bộ môn / khối / loại kiểm tra / chế độ xem toàn bộ) thì quay về trang đầu.
  useEffect(() => { setPage(0); }, [status, search, current, filters.gradeLevel, filters.assessmentType, showAll]);
  const qs = new URLSearchParams({
    ...(showAll && { public: '1' }),
    ...(status && { status }), ...(search && { q: search }),
    ...(subjectParam && { subject: subjectParam }),
    ...(filters.gradeLevel && { gradeLevel: filters.gradeLevel }),
    ...(filters.assessmentType && { assessmentType: filters.assessmentType }),
    limit: PAGE,
    ...(page > 0 && { offset: page * PAGE }),
  }).toString();
  const { data, loading, error, reload } = useApi(`/exams${qs ? `?${qs}` : ''}`, [qs]);
  const items = data?.items || [];
  const total = data?.total ?? items.length;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const [info, setInfo] = useState(emptyExamInfo());
  const [assigning, setAssigning] = useState(null);
  const [copying, setCopying] = useState(null);
  const [menu, setMenu] = useState(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const nav = useNavigate();
  const toast = useToast();
  const errText = useErrorText();
  const confirm = useConfirm();
  const creating = params.get('new') === '1';

  const create = async () => {
    try {
      const e = await api.post('/exams', examInfoPayload(info));
      nav(`/exams/${e.id}?step=source`);
    } catch (e) {
      toast.error(errText(e));
    }
  };
  const duplicate = async (e) => {
    const r = await api.post(`/exams/${e.id}/duplicate`);
    toast.success(t('exams.duplicated'));
    nav(`/exams/${r.id}`);
  };
  const remove = async (e) => {
    if (!(await confirm({ message: t('exams.deleteConfirm'), danger: true }))) return;
    try {
      const r = await api.del(`/exams/${e.id}`);
      toast.success(r.archived ? t('exams.archivedMsg') : t('common.deleted'));
      reload();
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <div className="stack">
      <PageHead
        title={t('nav.examBank')}
        sub={t('exams.sub')}
        actions={can('exam.manage') && (
          <>
            <button className="btn btn-soft" onClick={() => setLibraryOpen(true)}><Search size={18} /> Tìm đề</button>
            <button className="btn btn-primary" onClick={() => nav('/exams/ai')}><Wand2 size={18} /> Ra đề</button>
          </>
        )}
      />
      <div className="chips">
        <button className="chip" onClick={() => nav('/questions')}><FileStack size={15} /> {t('nav.questionBank')}</button>
        {can('assignment.manage') && <button className="chip" onClick={() => nav('/assignments')}><Send size={15} /> {t('nav.assigned')}</button>}
      </div>
      {tabs.length > 0 && <SubjectTabs tabs={tabs} value={current} onChange={setTab} />}
      <form className="input-icon" onSubmit={(e) => { e.preventDefault(); setSearch(q); }}>
        <Search size={18} />
        <input className="input" placeholder={t('exams.search')} value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setSearch(q)} />
      </form>
      <div className="row row-wrap">
        <select className="select" style={{ flex: 1, minWidth: 150 }} value={filters.gradeLevel} onChange={(e) => setFilters({ ...filters, gradeLevel: e.target.value })} aria-label="Khối lớp">
          <option value="">Khối lớp: Tất cả</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => <option key={g} value={g}>Lớp {g}</option>)}
        </select>
        <select className="select" style={{ flex: 1, minWidth: 170 }} value={filters.assessmentType} onChange={(e) => setFilters({ ...filters, assessmentType: e.target.value })} aria-label="Loại kiểm tra">
          <option value="">Loại kiểm tra: Tất cả</option>
          {ASSESSMENT_TYPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <label className="check" style={{ flex: '1 1 100%' }} title="Xem toàn bộ đề đã xuất bản trong thư viện công khai">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Xem toàn bộ kho đề
        </label>
      </div>
      {!showAll && <div className="chips">
        {STATUSES.map((s) => (
          <button key={s} className={`chip ${status === s ? 'active' : ''}`} onClick={() => setParams(s ? { status: s } : {})}>{s ? t(`exam.status.${s}`) : t('common.all')}</button>
        ))}
      </div>}

      {loading || countsLoading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : items.length === 0 && shareCodeOf(search) && can('exam.manage') ? (
        <SharedExamCard code={shareCodeOf(search)} onCopied={(r) => nav(`/exams/${r.id}`)} />
      ) : items.length === 0 ? (
        <Empty icon={ClipboardList} title={t('exams.empty')} desc={t('exams.emptyDesc')} />
      ) : (
        <>
        <div className="grid-cards">
          {items.map((e) => (
            <div key={`${e.saved ? 's' : 'm'}-${e.id}`} className="card stack-sm clickable" style={e.saved ? { borderStyle: 'dashed' } : undefined} onClick={() => { if (showAll && !e.saved) return; nav(e.saved ? `/exams/shared/${e.share_code}` : `/exams/${e.id}`); }}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="bold">{e.title}</div>
                  <div className="small muted">{[e.subject, e.grade_level && `${t('common.grade')} ${e.grade_level}`].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                {!(showAll && !e.saved) && <div className="dropdown" onClick={(ev) => ev.stopPropagation()}>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setMenu(menu === e.id ? null : e.id)}><MoreVertical size={18} /></button>
                  {menu === e.id && (
                    <div className="menu" onMouseLeave={() => setMenu(null)}>
                      {e.status === 'published' && can('assignment.manage') && <button onClick={() => { setMenu(null); setAssigning(e); }}><Send size={16} /> {t('assignments.assign')}</button>}
                      {!e.saved && can('exam.manage') && <button onClick={() => { setMenu(null); duplicate(e); }}><Copy size={16} /> {t('exams.duplicate')}</button>}
                      {!e.saved && can('content.share') && <button onClick={() => { setMenu(null); setCopying(e); }}><FileStack size={16} /> {t('share.copyTo')}</button>}
                      {!e.saved && can('exam.manage') && <button onClick={() => { setMenu(null); remove(e); }} style={{ color: 'var(--red)' }}><Trash2 size={16} /> {t('common.delete')}</button>}
                      {e.saved && <button onClick={async () => { setMenu(null); await api.del(`/exams/saved/${e.id}`); toast.success('Đã bỏ lưu đề.'); reload(); }}><BookmarkX size={16} /> Bỏ lưu đề</button>}
                    </div>
                  )}
                </div>}
              </div>
              <div className="row-wrap">
                {e.saved ? <Badge tone="sky"><Bookmark size={12} /> Đã lưu</Badge> : <ExamStatusBadge status={e.status} />}
                <Badge tone="primary">{t(`exams.kind.${e.kind}`)}</Badge>
                {e.content_origin === 'AI' && <Badge tone="pink"><Sparkles size={12} /> Tạo bởi AI</Badge>}
                <Badge>{assessmentLabel(e.assessment_type)}</Badge>
                <Badge>{t('exams.nQuestions', { n: e.question_count })}</Badge>
                <Badge tone="orange">{t('questions.nPoints', { n: e.total_points })}</Badge>
                {e.assignment_count > 0 && <Badge tone="green">{t('exams.assignedN', { n: e.assignment_count })}</Badge>}
                {Number(e.taken_count) > 0 && <ExamStatsBadge examId={e.id} count={e.taken_count} />}
              </div>
              {showAll && !e.saved && (
                <AsyncButton className="btn btn-primary btn-sm" onClick={async (ev) => { ev.stopPropagation(); try { await api.post(`/exams/library/${e.id}/save`); toast.success('Đã lưu đề vào kho của bạn.'); reload(); } catch (err) { toast.error(errText(err)); } }}><Bookmark size={15} /> Lưu đề</AsyncButton>
              )}
              <div className="row between"><span className="xs muted">{e.created_by_name}</span><ShareCode code={e.share_code} compact /></div>
              {e.status === 'published' && can('assignment.manage') && !showAll && (
                <button className="btn btn-soft btn-sm" onClick={(ev) => { ev.stopPropagation(); setAssigning(e); }}><Send size={15} /> {t('assignments.assign')}</button>
              )}
            </div>
          ))}
        </div>
        {pages > 1 && (
          <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="small muted">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, total)} / {total} đề</span>
            <div className="row">
              <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Trước</button>
              <span className="small" style={{ padding: '0 10px' }}>Trang {page + 1}/{pages}</span>
              <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Sau ›</button>
            </div>
          </div>
        )}
        </>
      )}
      {can('exam.manage') && <button className="fab" onClick={() => { setInfo(emptyExamInfo()); setParams({ new: '1' }); }}><Plus size={26} /></button>}

      <Modal open={creating} onClose={() => setParams({})} title={t('exams.create')}>
        <ExamInfoForm value={info} onChange={setInfo} />
        <div className="modal-foot">
          <button className="btn" onClick={() => setParams({})}>{t('common.cancel')}</button>
          <AsyncButton className="btn btn-primary" onClick={create} disabled={!info.title.trim() || !info.subject}>{t('common.continue')}</AsyncButton>
        </div>
      </Modal>
      <ExamLibrarySearch open={libraryOpen} onClose={() => setLibraryOpen(false)} onSaved={reload} />
      <AssignModal open={!!assigning} examId={assigning?.id} onClose={() => setAssigning(null)} onDone={() => { setAssigning(null); reload(); nav('/assignments'); }} />
      <CopyToModal
        open={!!copying}
        onClose={() => setCopying(null)}
        onCopy={async (wsId) => {
          try {
            await api.post(`/exams/${copying.id}/copy-to`, { workspaceId: wsId });
            toast.success(t('share.copied'));
            setCopying(null);
          } catch (err) {
            toast.error(errText(err));
          }
        }}
      />
    </div>
  );
}
