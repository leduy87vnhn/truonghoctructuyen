import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Crown, KeyRound, Mail, MoreVertical, Pencil, RotateCcw, Search, ShieldCheck, Trash2, UserPlus, UsersRound } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { AsyncButton, Avatar, Badge, Empty, ErrorBox, Field, fmtDateTime, Modal, PageHead, Spinner, useApi, useConfirm, useErrorText, useToast } from '../../ui.jsx';
import { PLAN_LABEL, PlanBadge, PlanRemaining } from '../../components/PlanBadge.jsx';

const TYPES = ['teacher', 'student', 'parent'];
const STATUS_TONE = { active: 'green', pending: 'yellow', disabled: 'red' };
const PAGE = 30;

function UserForm({ open, onClose, user, onSaved }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errText = useErrorText();
  const orgs = useApi(open && !user ? '/admin/workspaces' : null, [open]);
  const [f, setF] = useState(null);
  const [key, setKey] = useState(null);
  const k = open ? user?.id || 'new' : null;
  if (k !== key) {
    setKey(k);
    if (open) {
      setF(user
        ? { fullName: user.full_name, email: user.email, accountType: user.account_type, status: user.status, isSystemAdmin: user.is_system_admin, phone: user.phone || '' }
        : { fullName: '', email: '', phone: '', accountType: 'teacher', isSystemAdmin: false, mode: 'email', password: '', mustChangePassword: true, organizationId: '', organizationRole: 'teacher', locale: 'vi' });
    }
  }
  if (!open || !f) return null;
  const set = (patch) => setF({ ...f, ...patch });

  const save = async () => {
    try {
      if (user) {
        const body = { fullName: f.fullName, email: f.email, accountType: f.accountType, isSystemAdmin: f.isSystemAdmin, phone: f.phone || null };
        if (f.status !== user.status && f.status !== 'pending') body.status = f.status;
        await api.patch(`/admin/users/${user.id}`, body);
        toast.success(t('common.saved'));
      } else {
        const body = { ...f, organizationId: f.organizationId || null, organizationRole: f.organizationId ? f.organizationRole : null, password: f.mode === 'password' ? f.password : undefined };
        const r = await api.post('/admin/users', body);
        toast.success(f.mode === 'email' ? (r.mail_sent ? t('admin.userCreatedMail') : t('admin.userCreatedMailFailed')) : t('admin.userCreated'));
      }
      onSaved();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={user ? t('admin.editUser') : t('admin.createUser')}>
      <div className="stack">
        <Field label={t('auth.fullName')}><input className="input" value={f.fullName} onChange={(e) => set({ fullName: e.target.value })} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Số điện thoại"><input className="input" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label={t('admin.accountType')}>
          <div className="chips">{TYPES.map((ty) => <button key={ty} className={`chip ${f.accountType === ty ? 'active' : ''}`} onClick={() => set({ accountType: ty })}>{t(`admin.type.${ty}`)}</button>)}</div>
        </Field>
        {user && (
          <Field label={t('admin.status')}>
            <select className="select" value={f.status} onChange={(e) => set({ status: e.target.value })}>
              {user.status === 'pending' && <option value="pending">{t('admin.statusLabel.pending')}</option>}
              <option value="active">{t('admin.statusLabel.active')}</option>
              <option value="disabled">{t('admin.statusLabel.disabled')}</option>
            </select>
          </Field>
        )}
        {f.accountType === 'teacher' && (
          <label className="check"><input type="checkbox" checked={f.isSystemAdmin} onChange={(e) => set({ isSystemAdmin: e.target.checked })} /> <ShieldCheck size={16} /> {t('admin.isSystemAdmin')}</label>
        )}
        {!user && (
          <>
            <Field label={t('admin.passwordMode')}>
              <div className="seg">
                <button className={f.mode === 'email' ? 'active' : ''} onClick={() => set({ mode: 'email' })}><Mail size={16} /> {t('admin.modeEmail')}</button>
                <button className={f.mode === 'password' ? 'active' : ''} onClick={() => set({ mode: 'password' })}><KeyRound size={16} /> {t('admin.modePassword')}</button>
              </div>
            </Field>
            {f.mode === 'email' ? <p className="xs muted">{t('admin.modeEmailHint')}</p> : (
              <>
                <Field label={t('admin.tempPassword')} hint={t('auth.passwordHint')}><input className="input" type="text" value={f.password} onChange={(e) => set({ password: e.target.value })} /></Field>
                <label className="check"><input type="checkbox" checked={f.mustChangePassword} onChange={(e) => set({ mustChangePassword: e.target.checked })} /> {t('admin.mustChange')}</label>
              </>
            )}
            {f.accountType === 'teacher' && (orgs.data || []).length > 0 && (
              <div className="grid-2">
                <Field label={t('admin.addToOrg')}>
                  <select className="select" value={f.organizationId} onChange={(e) => set({ organizationId: e.target.value })}>
                    <option value="">—</option>
                    {orgs.data.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </Field>
                {f.organizationId && (
                  <Field label={t('org.role')}>
                    <select className="select" value={f.organizationRole} onChange={(e) => set({ organizationRole: e.target.value })}>
                      {['org_admin', 'academic_manager', 'teacher', 'assistant'].map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
                    </select>
                  </Field>
                )}
              </div>
            )}
          </>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <AsyncButton className="btn btn-primary" onClick={save} disabled={!f.fullName.trim() || !f.email.includes('@') || (!user && f.phone && f.phone.trim().length < 9) || (!user && f.mode === 'password' && f.password.length < 12)}>{t('common.save')}</AsyncButton>
        </div>
      </div>
    </Modal>
  );
}

const PLANS = ['FREE', 'VIP', 'SUPER_VIP'];
const userPlan = (u) => ({ code: u.plan_code || 'FREE', starts_at: u.plan_starts_at, ends_at: u.plan_ends_at });
const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const addMonths = (n) => { const d = new Date(); d.setMonth(d.getMonth() + n); return ymd(d); };

/** Admin đặt thẳng hạng tài khoản + thời hạn (kể cả vĩnh viễn — chỉ admin đặt được). */
function PlanForm({ user, onClose, onSaved }) {
  const toast = useToast();
  const errText = useErrorText();
  const current = userPlan(user);
  const [f, setF] = useState(() => ({
    planCode: current.code,
    permanent: current.code !== 'FREE' && !current.ends_at,
    endsAt: current.ends_at ? ymd(current.ends_at) : addMonths(12),
    reason: '',
  }));
  const paid = f.planCode !== 'FREE';
  const today = ymd(new Date());
  const invalid = paid && !f.permanent && (!f.endsAt || f.endsAt < today);
  const save = async () => {
    try {
      await api.put(`/admin/users/${user.id}/plan`, { planCode: f.planCode, permanent: paid && f.permanent, endsAt: paid && !f.permanent ? f.endsAt : null, reason: f.reason || null });
      toast.success(`Đã đặt gói ${PLAN_LABEL[f.planCode]} cho ${user.email}.`);
      onSaved();
    } catch (e) {
      toast.error({ PLAN_END_IN_PAST: 'Ngày hết hạn phải sau hôm nay', PLAN_END_REQUIRED: 'Chọn ngày hết hạn hoặc vĩnh viễn' }[e.code] || errText(e));
    }
  };
  return (
    <Modal open onClose={onClose} title={`Gói tài khoản · ${user.full_name}`}>
      <div className="stack">
        <div className="small">Hiện tại: <PlanBadge plan={current} size="xs" /> <PlanRemaining plan={current} /></div>
        <Field label="Hạng tài khoản">
          <div className="seg">{PLANS.map((code) => <button key={code} className={f.planCode === code ? 'active' : ''} onClick={() => setF({ ...f, planCode: code })}>{PLAN_LABEL[code]}</button>)}</div>
        </Field>
        {paid && (
          <Field label="Thời hạn">
            <div className="stack-sm">
              <label className="check"><input type="radio" checked={!f.permanent} onChange={() => setF({ ...f, permanent: false })} /> Đến hết ngày</label>
              {!f.permanent && (
                <div className="row-wrap">
                  <input className="input" type="date" min={today} value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} style={{ maxWidth: 180 }} />
                  {[[1, '+1 tháng'], [3, '+3 tháng'], [6, '+6 tháng'], [12, '+1 năm']].map(([n, label]) => <button key={n} className="btn btn-sm btn-ghost" onClick={() => setF({ ...f, endsAt: addMonths(n) })}>{label}</button>)}
                </div>
              )}
              <label className="check"><input type="radio" checked={f.permanent} onChange={() => setF({ ...f, permanent: true })} /> <Crown size={15} /> Vĩnh viễn <span className="xs muted">(chỉ quản trị viên cấp được)</span></label>
            </div>
          </Field>
        )}
        {!paid && current.code !== 'FREE' && <div className="form-error">Gói {PLAN_LABEL[current.code]} hiện tại sẽ bị hủy ngay, tài khoản về Standard.</div>}
        <Field label="Ghi chú (lưu vào nhật ký)"><input className="input" value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="VD: tặng 3 tháng dùng thử" /></Field>
        <p className="xs muted">Lưu sẽ thay gói đang có (kể cả phần gia hạn chưa bắt đầu) bằng gói mới, có hiệu lực ngay.</p>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Hủy</button>
          <AsyncButton className="btn btn-primary" disabled={invalid} onClick={save}>Lưu gói</AsyncButton>
        </div>
      </div>
    </Modal>
  );
}

export default function AdminUsers() {
  const { t, i18n } = useTranslation();
  const { user: me } = useAuth();
  const [sp] = useSearchParams();
  // Nhận bộ lọc ban đầu từ URL (vd. /admin/users?type=teacher bấm từ thẻ thống kê ở trang Hệ thống).
  const [filters, setFilters] = useState({ q: '', type: TYPES.includes(sp.get('type')) ? sp.get('type') : '', status: '', plan: '' });
  const [planFor, setPlanFor] = useState(null);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const qs = new URLSearchParams({ ...(search && { q: search }), ...(filters.type && { type: filters.type }), ...(filters.status && { status: filters.status }), ...(filters.plan && { plan: filters.plan }), limit: PAGE, offset }).toString();
  const { data, loading, error, reload } = useApi(`/admin/users?${qs}`, [qs]);
  const [form, setForm] = useState(null);
  const [menu, setMenu] = useState(null);
  const [pwFor, setPwFor] = useState(null);
  const [pw, setPw] = useState({ password: '', mustChangePassword: true });
  const toast = useToast();
  const errText = useErrorText();
  const confirm = useConfirm();

  const act = async (fn, msg) => {
    try {
      await fn();
      if (msg) toast.success(msg);
      reload();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <div className="stack">
      <PageHead title={t('nav.users')} sub={data ? t('admin.totalUsers', { n: data.total }) : ''}
        actions={<button className="btn btn-primary" onClick={() => setForm('new')}><UserPlus size={18} /> {t('admin.createUser')}</button>} />
      <form className="input-icon" onSubmit={(e) => { e.preventDefault(); setOffset(0); setSearch(filters.q); }}>
        <Search size={18} />
        <input className="input" placeholder={t('admin.searchUsers')} value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} onBlur={() => { setOffset(0); setSearch(filters.q); }} />
      </form>
      <div className="chips">
        <button className={`chip ${!filters.type ? 'active' : ''}`} onClick={() => { setOffset(0); setFilters({ ...filters, type: '' }); }}>{t('common.all')}</button>
        {TYPES.map((ty) => <button key={ty} className={`chip ${filters.type === ty ? 'active' : ''}`} onClick={() => { setOffset(0); setFilters({ ...filters, type: ty }); }}>{t(`admin.type.${ty}`)}</button>)}
        <span style={{ width: 8 }} />
        {['pending', 'disabled'].map((s) => <button key={s} className={`chip ${filters.status === s ? 'active' : ''}`} onClick={() => { setOffset(0); setFilters({ ...filters, status: filters.status === s ? '' : s }); }}>{t(`admin.statusLabel.${s}`)}</button>)}
        <span style={{ width: 8 }} />
        {PLANS.map((code) => <button key={code} className={`chip ${filters.plan === code ? 'active' : ''}`} onClick={() => { setOffset(0); setFilters({ ...filters, plan: filters.plan === code ? '' : code }); }}>{PLAN_LABEL[code]}</button>)}
      </div>

      {loading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <Empty icon={UsersRound} title={t('admin.noUsers')} />
      ) : (
        <div className="card list" style={{ padding: '4px 12px' }}>
          {data.items.map((u) => (
            <div key={u.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <Avatar name={u.full_name} />
              <div className="grow">
                <div className="bold truncate">{u.full_name} {u.id === me.id && <span className="xs muted">({t('admin.you')})</span>}</div>
                <div className="small muted truncate">{u.email}</div>
                <div className="row-wrap mt-1">
                  <Badge tone={STATUS_TONE[u.status]}>{t(`admin.statusLabel.${u.status}`)}</Badge>
                  <Badge tone="primary">{t(`admin.type.${u.account_type}`)}</Badge>
                  <button type="button" title="Đổi gói tài khoản" onClick={() => setPlanFor(u)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}><PlanBadge plan={userPlan(u)} size="xs" /></button>
                  {u.is_system_admin && <Badge tone="pink"><ShieldCheck size={11} /> Admin</Badge>}
                  {u.must_change_password && <Badge tone="yellow">{t('admin.mustChangeBadge')}</Badge>}
                  {(u.organizations || []).map((o) => <Badge key={o.name}>{o.name}</Badge>)}
                </div>
                {u.plan_code && u.plan_code !== 'FREE' && <div className="mt-1"><PlanRemaining plan={userPlan(u)} /></div>}
                <div className="xs muted mt-1">Truy cập gần nhất: {u.last_seen_at ? fmtDateTime(u.last_seen_at, i18n.language) : '—'} · Số lần đăng nhập: {u.login_count ?? 0}</div>
              </div>
              <div className="dropdown">
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setMenu(menu === u.id ? null : u.id)}><MoreVertical size={18} /></button>
                {menu === u.id && (
                  <div className="menu" onMouseLeave={() => setMenu(null)}>
                    <button onClick={() => { setMenu(null); setForm(u); }}><Pencil size={16} /> {t('common.edit')}</button>
                    <button onClick={() => { setMenu(null); setPlanFor(u); }}><Crown size={16} /> Đổi gói tài khoản</button>
                    {u.status !== 'disabled' && <button onClick={() => { setMenu(null); act(() => api.post(`/admin/users/${u.id}/send-reset`), t('admin.resetSent')); }}><Mail size={16} /> {u.status === 'pending' ? t('admin.resendInvite') : t('admin.sendReset')}</button>}
                    <button onClick={() => { setMenu(null); setPw({ password: '', mustChangePassword: true }); setPwFor(u); }}><KeyRound size={16} /> {t('admin.setPassword')}</button>
                    {u.status !== 'disabled' && <button onClick={async () => {
                      setMenu(null);
                      if (await confirm({
                        title: 'Reset mật khẩu tạm thời',
                        message: `Đặt mật khẩu của ${u.email} về 123456789abc, đăng xuất các phiên cũ và buộc đổi mật khẩu khi đăng nhập tiếp?`,
                        danger: true,
                      })) {
                        act(() => api.post(`/admin/users/${u.id}/reset-default-password`), 'Đã reset mật khẩu về 123456789abc.');
                      }
                    }}><RotateCcw size={16} /> Reset về 123456789abc</button>}
                    {u.id !== me.id && (
                      <button style={{ color: 'var(--red)' }} onClick={async () => {
                        setMenu(null);
                        if (await confirm({ message: t('admin.deleteConfirm', { email: u.email }), danger: true })) act(() => api.del(`/admin/users/${u.id}`), t('common.deleted'));
                      }}><Trash2 size={16} /> {t('common.delete')}</button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {data && data.total > PAGE && (
        <div className="row between">
          <button className="btn btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('common.prev')}</button>
          <span className="small muted">{offset + 1}–{Math.min(offset + PAGE, data.total)} / {data.total}</span>
          <button className="btn btn-sm" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>{t('common.next')}</button>
        </div>
      )}

      {planFor && <PlanForm user={planFor} onClose={() => setPlanFor(null)} onSaved={() => { setPlanFor(null); reload(); }} />}
      <UserForm open={!!form} user={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />
      <Modal open={!!pwFor} onClose={() => setPwFor(null)} title={`${t('admin.setPassword')} · ${pwFor?.email}`}>
        <div className="stack">
          <Field label={t('auth.newPassword')} hint={t('auth.passwordHint')}><input className="input" type="text" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>
          <label className="check"><input type="checkbox" checked={pw.mustChangePassword} onChange={(e) => setPw({ ...pw, mustChangePassword: e.target.checked })} /> {t('admin.mustChange')}</label>
          <div className="modal-foot">
            <button className="btn" onClick={() => setPwFor(null)}>{t('common.cancel')}</button>
            <AsyncButton className="btn btn-primary" disabled={pw.password.length < 12} onClick={() => act(async () => { await api.post(`/admin/users/${pwFor.id}/set-password`, pw); setPwFor(null); }, t('common.saved'))}>{t('common.save')}</AsyncButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
