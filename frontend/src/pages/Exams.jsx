import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bookmark, BookmarkX, ClipboardList, Copy, Download, FileStack, Hash, MoreVertical, Plus, Search, Send, Share2, Trash2, Wand2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import SubjectGradeFields from '../components/SubjectGradeFields.jsx';
import { AsyncButton, Badge, Empty, ErrorBox, ExamStatusBadge, Field, Modal, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../ui.jsx';
import AssignModal from './AssignModal.jsx';
import { CopyToModal } from './Questions.jsx';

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
      <Field label={t('common.description')}><textarea className="textarea" style={{ minHeight: 70 }} value={f.description} onChange={set('description')} /></Field>
    </div>
  );
}

export const emptyExamInfo = () => ({ title: '', kind: 'exercise', subject: '', gradeLevel: '', durationMinutes: '', description: '' });
export const examInfoPayload = (f) => ({
  title: f.title,
  kind: f.kind,
  subject: f.subject || null,
  gradeLevel: f.gradeLevel || null,
  durationMinutes: f.durationMinutes ? Number(f.durationMinutes) : null,
  description: f.description || null,
});

const STATUSES = ['', 'draft', 'pending_review', 'published'];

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
          {data.questions.map((q) => <li key={q.id} className="pre-wrap">{q.content}</li>)}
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

export default function Exams() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ ...(status && { status }), ...(search && { q: search }) }).toString();
  const { data, loading, error, reload } = useApi(`/exams${qs ? `?${qs}` : ''}`, [qs]);
  const [info, setInfo] = useState(emptyExamInfo());
  const [assigning, setAssigning] = useState(null);
  const [copying, setCopying] = useState(null);
  const [menu, setMenu] = useState(null);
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
            {can('ai.use') && <button className="btn btn-gradient" onClick={() => nav('/exams/ai')}><Wand2 size={18} /> {t('exams.createWithAI')}</button>}
            <button className="btn btn-primary" onClick={() => { setInfo(emptyExamInfo()); setParams({ new: '1' }); }}><Plus size={18} /> {t('exams.create')}</button>
          </>
        )}
      />
      <div className="chips">
        <button className="chip" onClick={() => nav('/questions')}><FileStack size={15} /> {t('nav.questionBank')}</button>
        {can('assignment.manage') && <button className="chip" onClick={() => nav('/assignments')}><Send size={15} /> {t('nav.assigned')}</button>}
      </div>
      <form className="input-icon" onSubmit={(e) => { e.preventDefault(); setSearch(q); }}>
        <Search size={18} />
        <input className="input" placeholder={t('exams.search')} value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setSearch(q)} />
      </form>
      <div className="chips">
        {STATUSES.map((s) => (
          <button key={s} className={`chip ${status === s ? 'active' : ''}`} onClick={() => setParams(s ? { status: s } : {})}>{s ? t(`exam.status.${s}`) : t('common.all')}</button>
        ))}
      </div>

      {loading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.length === 0 && shareCodeOf(search) && can('exam.manage') ? (
        <SharedExamCard code={shareCodeOf(search)} onCopied={(r) => nav(`/exams/${r.id}`)} />
      ) : data.length === 0 ? (
        <Empty icon={ClipboardList} title={t('exams.empty')} desc={t('exams.emptyDesc')} />
      ) : (
        <div className="grid-cards">
          {data.map((e) => (
            <div key={`${e.saved ? 's' : 'm'}-${e.id}`} className="card stack-sm clickable" style={e.saved ? { borderStyle: 'dashed' } : undefined} onClick={() => nav(e.saved ? `/exams/shared/${e.share_code}` : `/exams/${e.id}`)}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="bold">{e.title}</div>
                  <div className="small muted">{[e.subject, e.grade_level && `${t('common.grade')} ${e.grade_level}`].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                <div className="dropdown" onClick={(ev) => ev.stopPropagation()}>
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
                </div>
              </div>
              <div className="row-wrap">
                {e.saved ? <Badge tone="sky"><Bookmark size={12} /> Đã lưu</Badge> : <ExamStatusBadge status={e.status} />}
                <Badge tone="primary">{t(`exams.kind.${e.kind}`)}</Badge>
                <Badge>{t('exams.nQuestions', { n: e.question_count })}</Badge>
                <Badge tone="orange">{t('questions.nPoints', { n: e.total_points })}</Badge>
                {e.assignment_count > 0 && <Badge tone="green">{t('exams.assignedN', { n: e.assignment_count })}</Badge>}
              </div>
              <div className="row between"><span className="xs muted">{e.created_by_name}</span><ShareCode code={e.share_code} compact /></div>
              {e.status === 'published' && can('assignment.manage') && (
                <button className="btn btn-soft btn-sm" onClick={(ev) => { ev.stopPropagation(); setAssigning(e); }}><Send size={15} /> {t('assignments.assign')}</button>
              )}
            </div>
          ))}
        </div>
      )}
      {can('exam.manage') && <button className="fab" onClick={() => { setInfo(emptyExamInfo()); setParams({ new: '1' }); }}><Plus size={26} /></button>}

      <Modal open={creating} onClose={() => setParams({})} title={t('exams.create')}>
        <ExamInfoForm value={info} onChange={setInfo} />
        <div className="modal-foot">
          <button className="btn" onClick={() => setParams({})}>{t('common.cancel')}</button>
          <AsyncButton className="btn btn-primary" onClick={create} disabled={!info.title.trim() || !info.subject}>{t('common.continue')}</AsyncButton>
        </div>
      </Modal>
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
