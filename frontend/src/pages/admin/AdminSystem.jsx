import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, BookOpen, MessageCircle, Building2, CalendarRange, ChevronDown, ChevronUp, Cpu, Download, Eye, Gauge, Globe, Mail, MonitorSmartphone, Plus, Save, ScrollText, Send, Settings2, ShieldCheck, Smartphone, Trash2, Upload, UsersRound, Video } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { IntroVideoPlayer, refreshIntroVideo } from '../../components/IntroVideo.jsx';
import { AsyncButton, Badge, ErrorBox, Field, fmtDate, fmtDateTime, Modal, PageHead, Spinner, StatCard, Tabs, useApi, useErrorText, useToast } from '../../ui.jsx';

function MailPanel({ stats }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const logs = useApi('/admin/email-logs');
  const broadcasts = useApi('/admin/email-broadcasts');
  const [broadcast, setBroadcast] = useState({ title: '', body: '', audience: 'all', confirmed: false });
  const audience = useApi(`/admin/email-broadcasts/audience-count?audience=${broadcast.audience}`, [broadcast.audience]);
  const [to, setTo] = useState(user.email);
  const toast = useToast();
  const errText = useErrorText();
  const test = async () => {
    try {
      const r = await api.post('/admin/test-email', { to });
      toast.success(r.configured ? t('admin.testSent') : t('admin.testLogged'));
      logs.reload();
    } catch (e) {
      toast.error(errText(e));
      logs.reload();
    }
  };
  const sendBroadcast = async () => {
    try {
      const r = await api.post('/admin/email-broadcasts', broadcast);
      toast.success(`Đã xếp hàng gửi email tới ${r.recipient_count} người dùng.`);
      setBroadcast({ title: '', body: '', audience: 'all', confirmed: false });
      broadcasts.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div className="stack">
      <div className="card stack-sm">
        <h3 className="row"><Mail size={18} /> {t('admin.mailServer')}</h3>
        {stats.mail.configured ? (
          <div className="small"><Badge tone="green">{stats.mail.provider === 'ses' ? 'SES' : 'SMTP'}</Badge> {stats.mail.host} · {stats.mail.from}</div>
        ) : (
          <div className="form-error">{t('admin.mailNotConfigured')}</div>
        )}
        <div className="small muted">{t('admin.verification')}: <b>{stats.require_email_verification ? t('common.on') : t('common.off')}</b></div>
        <div className="row">
          <input className="input grow" type="email" value={to} onChange={(e) => setTo(e.target.value)} />
          <AsyncButton className="btn btn-primary" onClick={test}><Send size={16} /> {t('admin.sendTest')}</AsyncButton>
        </div>
      </div>
      <div className="card stack">
        <h3 className="row"><UsersRound size={18} /> Gửi email toàn hệ thống</h3>
        <p className="small muted">Email được đưa vào hàng đợi và tuân theo hạn mức CAMPAIGN. Khi hết hạn mức ngày, các email còn lại sẽ tiếp tục vào ngày kế tiếp. Người nhận đồng thời thấy thông báo trong website.</p>
        <Field label="Nhóm người nhận"><select className="select" value={broadcast.audience} onChange={(e) => setBroadcast({ ...broadcast, audience: e.target.value, confirmed: false })}><option value="all">Tất cả người dùng</option><option value="teacher">Giáo viên</option><option value="student">Học sinh</option><option value="parent">Phụ huynh</option></select></Field>
        <div className="small"><b>{audience.data?.count ?? '…'}</b> tài khoản đang hoạt động và đã xác minh email sẽ nhận thông báo.</div>
        <Field label="Tiêu đề"><input className="input" maxLength={200} value={broadcast.title} onChange={(e) => setBroadcast({ ...broadcast, title: e.target.value, confirmed: false })} /></Field>
        <Field label="Nội dung"><textarea className="textarea" rows={8} maxLength={10000} value={broadcast.body} onChange={(e) => setBroadcast({ ...broadcast, body: e.target.value, confirmed: false })} /></Field>
        <label className="row small"><input type="checkbox" checked={broadcast.confirmed} onChange={(e) => setBroadcast({ ...broadcast, confirmed: e.target.checked })} /> Tôi đã kiểm tra nội dung và xác nhận gửi tới {audience.data?.count ?? 0} người dùng.</label>
        <AsyncButton className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={!broadcast.confirmed || !broadcast.title.trim() || !broadcast.body.trim() || !audience.data?.count} onClick={sendBroadcast}><Send size={16} /> Xếp hàng gửi email</AsyncButton>
      </div>
      <div className="card">
        <h3 className="mb-2">Lịch sử gửi toàn hệ thống</h3>
        {broadcasts.loading ? <Spinner /> : !(broadcasts.data || []).length ? <p className="small muted">—</p> : <div className="list">{broadcasts.data.map((b) => <div className="list-item" key={b.id}><div className="grow"><div className="small bold">{b.title}</div><div className="xs muted">{fmtDateTime(b.created_at, i18n.language)} · {b.created_by_name} · {b.recipient_count} người nhận</div></div><div className="xs" style={{ textAlign: 'right' }}><div style={{ color: 'var(--green)' }}>Đã gửi: {b.sent_count}</div><div className="muted">Chờ: {b.pending_count}</div>{b.failed_count > 0 && <div style={{ color: 'var(--red)' }}>Lỗi: {b.failed_count}</div>}</div></div>)}</div>}
      </div>
      <div className="card">
        <h3 className="mb-2">{t('admin.emailLogs')}</h3>
        {logs.loading ? <Spinner /> : (logs.data || []).length === 0 ? <p className="small muted">—</p> : (
          <div className="list">
            {logs.data.map((l) => (
              <div key={l.id} className="list-item">
                <div className="grow">
                  <div className="small bold truncate">{l.subject}</div>
                  <div className="xs muted truncate">{l.to_email} · {fmtDateTime(l.created_at, i18n.language)}</div>
                  {l.error && <div className="xs" style={{ color: 'var(--red)' }}>{l.error}</div>}
                </div>
                <Badge tone={{ sent: 'green', logged: 'gray', failed: 'red' }[l.status]}>{t(`admin.mailStatus.${l.status}`)}</Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function SmsPanel() {
  const status = useApi('/admin/sms-status');
  const { user } = useAuth();
  const [to,setTo]=useState(user.phone||'');
  const toast=useToast(),errText=useErrorText();
  const test=async()=>{try{const r=await api.post('/admin/test-sms',{to});toast.success(r.status==='sent'?'Nhà cung cấp đã nhận SMS thử.':r.status==='dry_run'?'Đã kiểm thử dry-run, không gửi SMS thật.':'SMS đang tắt, không gửi thật.');}catch(e){toast.error(errText(e));}};
  const update=async(enabled,dryRun)=>{try{await api.put('/admin/sms-settings',{enabled,dryRun});toast.success('Đã cập nhật trạng thái SMS.');status.reload();}catch(e){toast.error(errText(e));}};
  if(status.loading)return <Spinner/>;
  return <div className="stack"><div className="card stack"><h3 className="row"><Smartphone size={18}/> Cấu hình SMS</h3><div className="small"><Badge tone={status.data?.sends?'green':'gray'}>{status.data?.status}</Badge> Nhà cung cấp: {status.data?.provider} · Sender: {status.data?.sender}</div>{!status.data?.environmentEnabled&&<div className="form-error">ENV đang khóa SMS. Cần cấu hình provider và đặt SMS_ENABLED=true trên server trước khi Dev Admin có thể bật.</div>}<div className="row-wrap"><AsyncButton className="btn btn-soft" disabled={!status.data?.environmentEnabled} onClick={()=>update(true,true)}>Bật ở chế độ dry-run</AsyncButton><AsyncButton className="btn btn-primary" disabled={!status.data?.environmentEnabled||!status.data?.endpointConfigured} onClick={()=>update(true,false)}>Bật gửi thật</AsyncButton><AsyncButton className="btn btn-danger" onClick={()=>update(false,true)}>Tắt SMS</AsyncButton></div></div><div className="card stack"><h3>Kiểm thử SMS</h3><p className="small muted">Số điện thoại thử không được lưu. Lệnh thử vẫn tuân theo trạng thái, dry-run và hạn mức category TEST.</p><div className="row"><input className="input grow" type="tel" placeholder="+84901234567" value={to} onChange={e=>setTo(e.target.value)}/><AsyncButton className="btn btn-primary" disabled={to.trim().length<8} onClick={test}><Send size={16}/> Gửi thử SMS</AsyncButton></div></div></div>;
}

const DEFAULT_CATEGORIES={EMAIL:['VERIFY_EMAIL','RESET_PASSWORD','SET_PASSWORD','CHANGE_PASSWORD','PASSWORD_CHANGED','WORKSPACE_INVITE','CAMPAIGN','TEST'],SMS:['VERIFY_PHONE','SECURITY','CAMPAIGN','TEST'],OPENAI:['GRADING_TEXT','GRADING_VISION','QUESTION_GENERATION','EXAM_GENERATION','ASSISTANT']};
// ===== Lưu tất cả: sửa nhiều dòng rồi lưu một lần =====
const DIRTY_ROW = { background: 'var(--yellow-50)' };
/** Cảnh báo khi đóng/tải lại trang mà còn thay đổi chưa lưu. */
function useUnsavedGuard(dirtyCount, onDirtyChange) {
  useEffect(() => {
    onDirtyChange?.(dirtyCount);
    if (!dirtyCount) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyCount, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(0), [onDirtyChange]);
}
/** Thanh "Lưu tất cả" dùng chung cho các bảng cấu hình. */
function SaveAllBar({ count, invalid, onSave, onReset }) {
  return (
    <div className="row between" style={{ position: 'sticky', top: 0, zIndex: 2, padding: '10px 14px', borderRadius: 12, background: count ? 'var(--yellow-50)' : 'var(--card, #fff)', border: '1px solid var(--line, #e5e7eb)' }}>
      <span className="small">{count ? <><b>{count}</b> thay đổi chưa lưu{invalid ? <span style={{ color: 'var(--red)' }}> · {invalid} dòng không hợp lệ</span> : null}</> : <span className="muted">Không có thay đổi</span>}</span>
      <div className="row">
        <button className="btn btn-sm" disabled={!count} onClick={onReset}>Hoàn tác</button>
        <AsyncButton className="btn btn-primary btn-sm" disabled={!count || invalid > 0} onClick={onSave}><Save size={15} /> Lưu tất cả{count ? ` (${count})` : ''}</AsyncButton>
      </div>
    </div>
  );
}

const limitKey = (x) => `${x.channel}:${x.category}`;
function LimitsPanel({ onDirtyChange }){
  const data=useApi('/admin/daily-limits');const toast=useToast(),errText=useErrorText();
  const [drafts,setDrafts]=useState({});
  const [channel,setChannel]=useState('EMAIL'),[category,setCategory]=useState('VERIFY_EMAIL'),[dailyLimit,setDailyLimit]=useState(0);
  const rows=data.data?.limits||[];
  const maxOf=(ch)=>data.data?.environmentMaximums?.[ch]||0;
  const invalidValue=(ch,v)=>{const n=Number(v);const max=maxOf(ch);return v===''||!Number.isInteger(n)||n<0||(max>0&&(n===0||n>max));};
  const changed=rows.filter(x=>limitKey(x) in drafts&&String(drafts[limitKey(x)])!==String(x.daily_limit));
  const invalid=changed.filter(x=>invalidValue(x.channel,drafts[limitKey(x)])).length;
  useUnsavedGuard(changed.length,onDirtyChange);
  const saveAll=async()=>{try{const r=await api.put('/admin/daily-limits/bulk',{limits:changed.map(x=>({channel:x.channel,category:x.category,dailyLimit:Number(drafts[limitKey(x)]),enabled:x.enabled!==false}))});toast.success(`Đã lưu ${r.saved} hạn mức.`);setDrafts({});data.reload();}catch(e){toast.error(errText(e));}};
  const add=async()=>{try{await api.put('/admin/daily-limits',{channel,category,dailyLimit:Number(dailyLimit),enabled:true});toast.success('Đã lưu hạn mức.');data.reload();}catch(e){toast.error(errText(e));}};
  if(data.loading)return <Spinner/>;
  if(data.error)return <ErrorBox error={data.error} onRetry={data.reload}/>;
  const max=maxOf(channel);
  return <div className="stack">
    <div className="card stack"><h3 className="row"><Gauge size={18}/> Hạn mức chi phí hằng ngày</h3><p className="small muted">0 nghĩa là không giới hạn. Hạn mức Dev Admin không thể vượt trần ENV. Sửa trực tiếp trong bảng rồi bấm <b>Lưu tất cả</b>; dùng ô dưới đây để thêm loại chưa có trong bảng.</p><div className="grid-3"><Field label="Kênh"><select className="select" value={channel} onChange={e=>{setChannel(e.target.value);setCategory(DEFAULT_CATEGORIES[e.target.value][0]);}}><option>EMAIL</option><option>SMS</option><option>OPENAI</option></select></Field><Field label="Loại thông báo/tác vụ"><input className="input" list={`categories-${channel}`} value={category} onChange={e=>setCategory(e.target.value.toUpperCase())}/><datalist id={`categories-${channel}`}>{DEFAULT_CATEGORIES[channel].map(x=><option key={x} value={x}/>)}</datalist></Field><Field label={`Giới hạn/ngày (trần ENV: ${max||'∞'})`}><input className="input" type="number" min="0" max={max||undefined} value={dailyLimit} onChange={e=>setDailyLimit(e.target.value)}/></Field></div><AsyncButton className="btn btn-soft" style={{alignSelf:'flex-start'}} disabled={!category||invalidValue(channel,dailyLimit)} onClick={add}><Plus size={15}/> Thêm hạn mức</AsyncButton></div>
    {rows.length>0&&<SaveAllBar count={changed.length} invalid={invalid} onSave={saveAll} onReset={()=>setDrafts({})}/>}
    <div className="card table-wrap"><table><thead><tr><th>Kênh</th><th>Loại</th><th>Đã dùng hôm nay</th><th>Admin đặt (0 = ∞)</th><th>Trần ENV</th><th>Hiệu lực</th></tr></thead><tbody>{rows.map(x=>{const k=limitKey(x);const v=k in drafts?drafts[k]:String(x.daily_limit);const dirty=String(v)!==String(x.daily_limit);const bad=dirty&&invalidValue(x.channel,v);return <tr key={k} style={dirty?DIRTY_ROW:undefined}><td>{x.channel}</td><td>{x.category}</td><td>{x.used}</td><td><input className="input" style={{maxWidth:140,...(bad?{borderColor:'var(--red)'}:{})}} type="number" min="0" max={x.environmentMaximum||undefined} value={v} onChange={e=>setDrafts({...drafts,[k]:e.target.value})} title={bad?`Phải là số nguyên ${x.environmentMaximum?`từ 1 đến ${x.environmentMaximum}`:'≥ 0'}`:undefined}/></td><td>{x.environmentMaximum||'∞'}</td><td>{x.effectiveLimit||'∞'}</td></tr>;})}</tbody></table></div>
  </div>;
}

function OrgPanel() {
  const { t } = useTranslation();
  const { refresh } = useAuth();
  const orgs = useApi('/admin/workspaces');
  const [form, setForm] = useState(null);
  const [users, setUsers] = useState([]);
  const toast = useToast();
  const errText = useErrorText();
  const open = async () => {
    setForm({ name: '', orgKind: 'school', adminUserId: '' });
    const r = await api.get('/admin/users?type=teacher&status=active&limit=200');
    setUsers(r.items);
  };
  const create = async () => {
    try {
      await api.post('/admin/workspaces', form);
      toast.success(t('workspace.created'));
      setForm(null);
      orgs.reload();
      refresh();
    } catch (e) {
      toast.error(errText(e));
    }
  };
  return (
    <div className="stack">
      <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={open}><Plus size={18} /> {t('workspace.createOrg')}</button>
      {orgs.loading ? <Spinner /> : orgs.error ? <ErrorBox error={orgs.error} /> : (
        <div className="card list" style={{ padding: '4px 12px' }}>
          {orgs.data.length === 0 && <p className="small muted" style={{ padding: 12 }}>{t('workspace.none')}</p>}
          {orgs.data.map((o) => (
            <div key={o.id} className="list-item">
              <div className="stat-ic tone-primary"><Building2 size={18} /></div>
              <div className="grow">
                <div className="bold">{o.name}</div>
                <div className="xs muted">{t(`workspace.kind.${o.org_kind}`)} · {o.owner_name} ({o.owner_email})</div>
                <div className="xs muted">{t('org.teachers')}: {o.staff_count} · {t('org.classes')}: {o.class_count} · {t('org.students')}: {o.student_count}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={t('workspace.createOrg')}>
        {form && (
          <div className="stack">
            <Field label={t('workspace.orgName')}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div className="seg">
              <button className={form.orgKind === 'school' ? 'active' : ''} onClick={() => setForm({ ...form, orgKind: 'school' })}>{t('workspace.kind.school')}</button>
              <button className={form.orgKind === 'center' ? 'active' : ''} onClick={() => setForm({ ...form, orgKind: 'center' })}>{t('workspace.kind.center')}</button>
            </div>
            <Field label={t('admin.orgAdmin')} hint={t('admin.orgAdminHint')}>
              <select className="select" value={form.adminUserId} onChange={(e) => setForm({ ...form, adminUserId: e.target.value })}>
                <option value="">—</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>)}
              </select>
            </Field>
            <div className="modal-foot">
              <button className="btn" onClick={() => setForm(null)}>{t('common.cancel')}</button>
              <AsyncButton className="btn btn-primary" onClick={create} disabled={form.name.trim().length < 2 || !form.adminUserId}>{t('common.create')}</AsyncButton>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function AuditPanel() {
  const { i18n } = useTranslation();
  const { data, loading } = useApi('/admin/audit-logs');
  if (loading) return <Spinner />;
  return (
    <div className="card list" style={{ padding: '4px 12px' }}>
      {(data || []).map((a) => (
        <div key={a.id} className="list-item">
          <div className="grow">
            <div className="small"><b>{a.action}</b> {a.entity && <span className="muted">· {a.entity}</span>}</div>
            <div className="xs muted">{a.user_name || '—'} · {fmtDateTime(a.created_at, i18n.language)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function AuthPolicyPanel() {
  const policy = useApi('/admin/auth-policy');
  const [mode, setMode] = useState('EMAIL_ONLY');
  const [reason, setReason] = useState('Cập nhật chính sách xác thực');
  const toast = useToast();
  const errText = useErrorText();
  const activeMode = policy.data?.active?.value?.mode;
  const publish = async () => {
    try {
      await api.post('/admin/auth-policy/validate', { mode });
      await api.post('/admin/auth-policy/publish', { mode, reason });
      toast.success('Đã kích hoạt chính sách xác thực mới');
      policy.reload();
    } catch (e) {
      toast.error(errText(e));
    }
  };
  if (policy.loading) return <Spinner />;
  if (policy.error) return <ErrorBox error={policy.error} onRetry={policy.reload} />;
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between">
          <div><h3 className="row"><ShieldCheck size={18} /> Xác thực tài khoản</h3><p className="small muted mt-1">Email và số điện thoại luôn bắt buộc khi đăng ký.</p></div>
          <Badge tone="green">v{policy.data?.active?.version} · {activeMode}</Badge>
        </div>
        <Field label="Điều kiện kích hoạt tài khoản">
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="EMAIL_ONLY">Chỉ xác thực email</option>
            <option value="PHONE_ONLY">Chỉ xác thực điện thoại</option>
            <option value="EMAIL_AND_PHONE">Xác thực email và điện thoại</option>
            <option value="EMAIL_OR_PHONE">Xác thực email hoặc điện thoại</option>
          </select>
        </Field>
        {mode.includes('PHONE') && <div className="form-error">Chế độ dùng điện thoại chỉ có thể kích hoạt khi SMS provider đã sẵn sàng.</div>}
        <Field label="Lý do thay đổi"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}><AsyncButton className="btn btn-primary" onClick={publish} disabled={mode === activeMode || reason.trim().length < 3}>Kiểm tra & kích hoạt</AsyncButton></div>
      </div>
      <div className="card">
        <h3 className="mb-2">Lịch sử phiên bản</h3>
        <div className="list">{policy.data.versions.map((v) => <div className="list-item" key={v.id}><div className="grow"><b>v{v.version} · {v.value.mode}</b><div className="xs muted">{v.reason}</div></div><Badge tone={v.status === 'active' ? 'green' : 'gray'}>{v.status}</Badge></div>)}</div>
      </div>
    </div>
  );
}

function SchoolVerificationPanel() {
  const queue = useApi('/schools/admin/verifications?status=SUBMITTED');
  const toast = useToast(); const errText = useErrorText();
  const decide = async (item, action) => {
    const reason = action === 'approve' ? 'Đã kiểm tra hồ sơ và thẩm quyền' : window.prompt(action === 'reject' ? 'Lý do từ chối' : 'Nội dung cần bổ sung');
    if (action !== 'approve' && !reason) return;
    try { await api.post(`/schools/admin/verifications/${item.id}/decision`, { action, reason, version: Number(item.row_version) }); toast.success('Đã xử lý yêu cầu'); queue.reload(); }
    catch (e) { toast.error(errText(e)); }
  };
  if (queue.loading) return <Spinner/>; if (queue.error) return <ErrorBox error={queue.error} onRetry={queue.reload}/>;
  return <div className="card list" style={{padding:'4px 12px'}}>{!queue.data?.length?<p className="small muted" style={{padding:12}}>Không có yêu cầu đang chờ.</p>:queue.data.map(v=><div className="list-item" key={v.id}><div className="grow"><div className="bold">{v.school_name}</div><div className="small muted">{v.address}</div><div className="xs muted">{v.requester_name} · {v.claimed_position}</div></div><div className="row-wrap"><button className="btn btn-sm" onClick={()=>decide(v,'request_info')}>Yêu cầu bổ sung</button><button className="btn btn-sm" onClick={()=>decide(v,'reject')}>Từ chối</button><button className="btn btn-primary btn-sm" onClick={()=>decide(v,'approve')}>Duyệt</button></div></div>)}</div>;
}

function KnowledgePanel() {
  const docs = useApi('/admin/knowledge/documents');
  const [form, setForm] = useState({ title: '', category: 'EDUCATION', issuer: '', document_number: '', effective_date: '', source_url: '', file: null });
  const toast = useToast(); const errText = useErrorText();
  const upload = async () => {
    try {
      const data = new FormData();
      Object.entries(form).forEach(([key, value]) => { if (value) data.append(key, value); });
      await api.upload('/admin/knowledge/documents', data);
      toast.success('Đã xử lý tài liệu. Hãy kiểm tra thông tin rồi xuất bản để AI sử dụng.');
      setForm({ title: '', category: 'EDUCATION', issuer: '', document_number: '', effective_date: '', source_url: '', file: null });
      docs.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const action = async (doc, name) => { try { if (name === 'delete') await api.del(`/admin/knowledge/documents/${doc.id}`); else await api.post(`/admin/knowledge/documents/${doc.id}/${name}`); docs.reload(); } catch (e) { toast.error(errText(e)); } };
  if (docs.loading) return <Spinner />;
  return <div className="stack">
    <div className="card stack"><h3 className="row"><BookOpen size={18} /> Thêm tài liệu tra cứu cho AI Chat</h3><p className="small muted">Hỗ trợ PDF có lớp chữ, DOCX và TXT. Tài liệu mới ở trạng thái nháp và chỉ được AI sử dụng sau khi Dev Admin xuất bản.</p>
      <div className="grid-3"><Field label="Tên tài liệu"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></Field><Field label="Phân loại"><select className="select" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}><option value="EDUCATION">Giáo dục</option><option value="LEGAL">Văn bản pháp luật</option><option value="OTHER">Khác</option></select></Field><Field label="Cơ quan ban hành"><input className="input" value={form.issuer} onChange={e => setForm({ ...form, issuer: e.target.value })} /></Field><Field label="Số/ký hiệu văn bản"><input className="input" value={form.document_number} onChange={e => setForm({ ...form, document_number: e.target.value })} /></Field><Field label="Ngày hiệu lực"><input className="input" type="date" value={form.effective_date} onChange={e => setForm({ ...form, effective_date: e.target.value })} /></Field><Field label="URL nguồn chính thức"><input className="input" type="url" value={form.source_url} onChange={e => setForm({ ...form, source_url: e.target.value })} /></Field></div>
      <Field label="Tệp tài liệu"><input className="input" type="file" accept=".pdf,.docx,.txt" onChange={e => setForm({ ...form, file: e.target.files?.[0] || null })} /></Field><AsyncButton className="btn btn-primary" disabled={!form.title.trim() || !form.file} onClick={upload}><Plus size={16} /> Tải lên và xử lý</AsyncButton>
    </div>
    <div className="card table-wrap"><table><thead><tr><th>Tài liệu</th><th>Loại</th><th>Nguồn</th><th>Đoạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>{(docs.data || []).map(doc => <tr key={doc.id}><td><b>{doc.title}</b><div className="xs muted">{doc.original_name}</div></td><td>{doc.category === 'LEGAL' ? 'Pháp luật' : doc.category === 'EDUCATION' ? 'Giáo dục' : 'Khác'}</td><td>{doc.document_number || '—'}<div className="xs muted">{doc.issuer}</div></td><td>{doc.chunk_count}</td><td><Badge tone={doc.status === 'PUBLISHED' ? 'green' : 'gray'}>{doc.status === 'PUBLISHED' ? 'Đã xuất bản' : 'Bản nháp'}</Badge></td><td><div className="row-wrap">{doc.status === 'PUBLISHED' ? <button className="btn btn-soft btn-xs" onClick={() => action(doc, 'unpublish')}>Gỡ xuất bản</button> : <button className="btn btn-primary btn-xs" onClick={() => action(doc, 'publish')}>Xuất bản</button>}<button className="btn btn-ghost btn-xs" onClick={() => action(doc, 'delete')}><Trash2 size={13} /></button></div></td></tr>)}</tbody></table></div>
  </div>;
}


// ===== Năm học & học kỳ (chỉ quản trị hệ thống) =====
const blankYear = () => {
  const y = new Date().getMonth() >= 7 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  return { id: null, code: `${y}-${y + 1}`, startDate: `${y}-09-05`, endDate: `${y + 1}-05-31`, terms: [
    { code: 'HK1', name: 'Học kỳ I', startDate: `${y}-09-05`, endDate: `${y + 1}-01-15` },
    { code: 'HK2', name: 'Học kỳ II', startDate: `${y + 1}-01-16`, endDate: `${y + 1}-05-31` },
  ] };
};
const d10 = (v) => String(v || '').slice(0, 10);
const YEAR_ERRORS = { TERM_OUTSIDE_YEAR: 'Học kỳ phải nằm trong năm học', TERM_OVERLAP: 'Các học kỳ bị chồng lấn ngày', TERM_CODE_DUPLICATE: 'Mã học kỳ bị trùng', ACADEMIC_YEAR_EXISTS: 'Mã năm học đã tồn tại', YEAR_RANGE_INVALID: 'Ngày kết thúc phải sau ngày bắt đầu', TERM_IN_USE: 'Học kỳ đã có bài giao / điểm, không thể xóa' };

function AcademicYearPanel() {
  const years = useApi('/admin/academic-years');
  const [form, setForm] = useState(null);
  const toast = useToast();
  const errText = useErrorText();
  const today = new Date().toISOString().slice(0, 10);
  const setTerm = (i, k, v) => setForm({ ...form, terms: form.terms.map((t, j) => (j === i ? { ...t, [k]: v } : t)) });
  const save = async () => {
    const body = { code: form.code, startDate: form.startDate, endDate: form.endDate, terms: form.terms };
    try {
      if (form.id) await api.put(`/admin/academic-years/${form.id}`, body);
      else {
        const r = await api.post('/admin/academic-years', body);
        if (r.attached_classes) toast.info(`Đã gắn ${r.attached_classes} lớp chưa có năm học vào năm học này.`);
      }
      toast.success('Đã lưu năm học.');
      setForm(null);
      years.reload();
    } catch (e) { toast.error(YEAR_ERRORS[e.code] || errText(e)); }
  };
  if (years.loading) return <Spinner />;
  if (years.error) return <ErrorBox error={years.error} onRetry={years.reload} />;
  return <div className="stack">
    <div className="card stack-sm">
      <div className="row between">
        <h3 className="row"><CalendarRange size={18} /> Năm học & học kỳ</h3>
        <button className="btn btn-primary btn-sm" onClick={() => setForm(blankYear())}><Plus size={15} /> Tạo năm học</button>
      </div>
      <p className="small muted">Năm học dùng chung cho mọi lớp không gắn với trường. Lớp mới tự gắn vào năm học đang diễn ra; bài giao và bảng điểm ghi theo học kỳ hiện hành. Giáo viên không tự tạo năm học / học kỳ.</p>
      {!years.data.length ? <div className="form-error">Chưa có năm học nào. Giáo viên sẽ không giao bài và ghi điểm được cho đến khi bạn tạo năm học hiện hành.</div> : (
        <div className="table-wrap"><table className="table"><thead><tr><th>Năm học</th><th>Thời gian</th><th>Học kỳ</th><th>Lớp</th><th /></tr></thead><tbody>
          {years.data.map((y) => {
            const current = d10(y.start_date) <= today && d10(y.end_date) >= today;
            return <tr key={y.id}>
              <td><b>{y.code}</b> {current && <Badge tone="green">Hiện hành</Badge>}</td>
              <td className="small">{fmtDate(y.start_date)} – {fmtDate(y.end_date)}</td>
              <td className="small">{y.terms.map((t) => `${t.name} (${fmtDate(t.start_date)} – ${fmtDate(t.end_date)})`).join(' · ')}</td>
              <td>{y.class_count}</td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => setForm({ id: y.id, code: y.code, startDate: d10(y.start_date), endDate: d10(y.end_date), terms: y.terms.map((t) => ({ code: t.code, name: t.name, startDate: d10(t.start_date), endDate: d10(t.end_date) })) })}>Sửa</button></td>
            </tr>;
          })}
        </tbody></table></div>
      )}
    </div>
    <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Sửa năm học' : 'Tạo năm học'} size="lg">{form && <div className="stack">
      <div className="grid-3">
        <Field label="Mã năm học" required><input className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="2026-2027" /></Field>
        <Field label="Bắt đầu" required><input className="input" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
        <Field label="Kết thúc" required><input className="input" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
      </div>
      <b>Học kỳ</b>
      {form.terms.map((t, i) => <div className="grid-4 card-flat" style={{ padding: 10 }} key={i}>
        <Field label="Mã" required><input className="input" value={t.code} onChange={(e) => setTerm(i, 'code', e.target.value)} /></Field>
        <Field label="Tên" required><input className="input" value={t.name} onChange={(e) => setTerm(i, 'name', e.target.value)} /></Field>
        <Field label="Bắt đầu" required><input className="input" type="date" value={t.startDate} onChange={(e) => setTerm(i, 'startDate', e.target.value)} /></Field>
        <Field label="Kết thúc" required><div className="row"><input className="input" type="date" value={t.endDate} onChange={(e) => setTerm(i, 'endDate', e.target.value)} />{form.terms.length > 1 && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setForm({ ...form, terms: form.terms.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>}</div></Field>
      </div>)}
      {form.terms.length < 6 && <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setForm({ ...form, terms: [...form.terms, { code: `HK${form.terms.length + 1}`, name: `Học kỳ ${form.terms.length + 1}`, startDate: form.endDate, endDate: form.endDate }] })}><Plus size={15} /> Thêm học kỳ</button>}
      <div className="modal-foot"><button className="btn" onClick={() => setForm(null)}>Hủy</button><AsyncButton className="btn btn-primary" onClick={save} disabled={!form.code.trim() || form.terms.some((t) => !t.code.trim() || !t.name.trim())}>Lưu</AsyncButton></div>
    </div>}</Modal>
  </div>;
}

const AI_LABELS={WEB_ASSISTANT:'AI Chat / RAG',QUESTION_GENERATION:'Sinh câu hỏi',EXAM_GENERATION:'Sinh đề kiểm tra',ASSIST_TEXT:'Trợ lý soạn bài',GRADE_TEXT:'Chấm bài văn bản',GRADE_VISION:'Chấm bài từ ảnh'};
const PLAN_LABELS={FREE:'Standard',VIP:'Plus',SUPER_VIP:'Pro'};
const routeOf=(cur)=>({provider:cur?.provider||'DISABLED',quota:String(Number(cur?.quota_units||0)),fbProvider:cur?.fallback_provider||'DISABLED',fbQuota:String(Number(cur?.fallback_quota_units||0))});
const sameRoute=(a,b)=>a.provider===b.provider&&Number(a.quota)===Number(b.quota)&&a.fbProvider===b.fbProvider&&Number(a.fbQuota)===Number(b.fbQuota)&&a.quota!==''&&a.fbQuota!=='';
const badQuota=(q)=>q===''||!Number.isInteger(Number(q))||Number(q)<0;
const totalQuota=(v)=>(v.provider==='DISABLED'?0:Number(v.quota)||0)+(v.fbProvider==='DISABLED'?0:Number(v.fbQuota)||0);
const NOWRAP={whiteSpace:'nowrap'};

/** Chọn provider cho một tầng. */
function ProviderSelect({ value, onChange, providers }) {
  return (
    <select className="select" style={{ minWidth: 225 }} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="DISABLED">⛔ Không dùng</option>
      <option value="OPENAI" disabled={!providers.openai.enabled}>★ OpenAI — cao cấp{providers.openai.enabled ? '' : ' (chưa cấu hình)'}</option>
      <option value="LOCAL" disabled={!providers.local.enabled}>✓ AI Local{providers.local.enabled ? '' : ' (chưa cấu hình)'}</option>
    </select>
  );
}

/**
 * Định tuyến AI hai tầng cho từng gói × module: dùng tầng 1 trước, hết lượt tầng 1 thì chuyển sang tầng 2.
 * Ví dụ: tầng 1 OpenAI 20 lượt (mất phí), tầng 2 AI Local 200 lượt. Model luôn theo cấu hình máy chủ (ENV).
 */
function AiRoutingPanel({ onDirtyChange }){
  const data=useApi('/admin/ai-routing');const toast=useToast(),errText=useErrorText();
  const [drafts,setDrafts]=useState({});
  const plans=['FREE','VIP','SUPER_VIP'];
  const rows=data.data?plans.flatMap(plan=>data.data.capabilities.map(capability=>{const key=`${plan}:${capability}`;const original=routeOf(data.data.routes.find(x=>x.plan_code===plan&&x.capability===capability));return {key,plan,capability,original,value:drafts[key]||original};})):[];
  const changed=rows.filter(r=>!sameRoute(r.value,r.original));
  const invalid=changed.filter(r=>badQuota(r.value.quota)||badQuota(r.value.fbQuota)).length;
  useUnsavedGuard(changed.length,onDirtyChange);
  const set=(r,patch)=>setDrafts({...drafts,[r.key]:{...r.value,...patch}});
  const saveAll=async()=>{try{const res=await api.put('/admin/ai-routing/bulk',{routes:changed.map(r=>({planCode:r.plan,capability:r.capability,provider:r.value.provider,quotaUnits:Number(r.value.quota),fallbackProvider:r.value.fbProvider,fallbackQuotaUnits:Number(r.value.fbQuota)}))});toast.success(`Đã lưu ${res.saved} dòng định tuyến AI.`);setDrafts({});data.reload();}catch(e){toast.error(errText(e));}};
  if(data.loading)return <Spinner/>;if(data.error)return <ErrorBox error={data.error} onRetry={data.reload}/>;
  const {providers}=data.data;
  const quotaInput=(r,k,off)=><input className="input" disabled={off} style={{width:110,...(badQuota(r.value[k])?{borderColor:'var(--red)'}:{})}} type="number" min="0" value={off?'':r.value[k]} placeholder={off?'—':'0'} onChange={e=>set(r,{[k]:e.target.value})}/>;
  return <div className="stack">
    <div className="card stack-sm">
      <h3 className="row"><Cpu size={18}/> Định tuyến AI theo gói tài khoản</h3>
      <p className="small muted">Mỗi module có <b>2 tầng</b>. Hệ thống dùng <b>tầng 1</b> trước; khi hết số lượt tầng 1 trong tháng thì tự chuyển sang <b>tầng 2</b>. Ví dụ: tầng 1 = <b>★ OpenAI</b> 20 lượt (mất phí), tầng 2 = <b>✓ AI Local</b> 200 lượt (đỡ tốn kém). Chọn <b>⛔ Không dùng</b> ở cả 2 tầng để khóa module với gói đó — trang Gói tài khoản sẽ hiện ✗.</p>
      <p className="small muted">Người dùng chỉ thấy <b>tổng số lượt</b> của 2 tầng; nhãn <b>“Cao cấp”</b> hiện theo tầng 1. Model AI luôn theo cấu hình máy chủ (OpenAI: <code>{providers.openai.defaultModel}</code>, AI Local: <code>{providers.local.defaultModel}</code>).</p>
      <div className="small">AI Local: <Badge tone={providers.local.enabled?'green':'red'}>{providers.local.enabled?'Sẵn sàng':'Chưa cấu hình'}</Badge> · OpenAI: <Badge tone={providers.openai.enabled?'green':'red'}>{providers.openai.enabled?'Sẵn sàng':'Chưa cấu hình'}</Badge></div>
    </div>
    <SaveAllBar count={changed.length} invalid={invalid} onSave={saveAll} onReset={()=>setDrafts({})}/>
    <div className="card table-wrap" style={{padding:0}}>
      <table style={{minWidth:980}}>
        <thead>
          <tr><th rowSpan={2} style={NOWRAP}>Gói</th><th rowSpan={2} style={NOWRAP}>Module</th><th colSpan={2} style={{...NOWRAP,textAlign:'center',background:'var(--primary-50)'}}>Tầng 1 — dùng trước</th><th colSpan={2} style={{...NOWRAP,textAlign:'center',background:'var(--sky-50)'}}>Tầng 2 — khi hết lượt tầng 1</th><th rowSpan={2} style={{...NOWRAP,textAlign:'right'}}>Tổng / tháng</th></tr>
          <tr><th style={NOWRAP}>Provider</th><th style={NOWRAP}>Lượt/tháng</th><th style={NOWRAP}>Provider</th><th style={NOWRAP}>Lượt/tháng</th></tr>
        </thead>
        <tbody>{rows.map(r=>{const dirty=!sameRoute(r.value,r.original);const off1=r.value.provider==='DISABLED';const off2=r.value.fbProvider==='DISABLED';const total=totalQuota(r.value);return <tr key={r.key} style={dirty?DIRTY_ROW:(off1&&off2)?{opacity:.7}:undefined}>
          <td style={NOWRAP}><b>{PLAN_LABELS[r.plan]}</b></td>
          <td style={NOWRAP}>{AI_LABELS[r.capability]||r.capability}</td>
          <td><ProviderSelect value={r.value.provider} providers={providers} onChange={v=>set(r,{provider:v})}/></td>
          <td>{quotaInput(r,'quota',off1)}</td>
          <td><ProviderSelect value={r.value.fbProvider} providers={providers} onChange={v=>set(r,{fbProvider:v})}/></td>
          <td>{quotaInput(r,'fbQuota',off2)}</td>
          <td style={{...NOWRAP,textAlign:'right'}}>{off1&&off2?<Badge tone="gray">✗ Khóa</Badge>:<b>{total}</b>}</td>
        </tr>;})}</tbody>
      </table>
    </div>
    {changed.length>0&&<div className="row" style={{justifyContent:'flex-end'}}><AsyncButton className="btn btn-primary" disabled={invalid>0} onClick={saveAll}><Save size={16}/> Lưu tất cả ({changed.length})</AsyncButton></div>}
  </div>;
}

/** Quản trị chọn loại thông báo nào gửi qua kênh nào. Web luôn bật; mặc định chỉ web. */
function NotificationChannelsPanel({ onDirtyChange }) {
  const data = useApi('/admin/notification-channels');
  const toast = useToast(), errText = useErrorText();
  const [drafts, setDrafts] = useState({});
  const rows = (data.data?.policies || []).map((p) => ({ ...p, value: drafts[p.event_type] || { email: p.email, sms: p.sms, web_push: p.web_push } }));
  const same = (r) => r.value.email === r.email && r.value.sms === r.sms && r.value.web_push === r.web_push;
  const changed = rows.filter((r) => !same(r));
  useUnsavedGuard(changed.length, onDirtyChange);
  const set = (r, k, v) => setDrafts({ ...drafts, [r.event_type]: { ...r.value, [k]: v } });
  const saveAll = async () => {
    try {
      const res = await api.put('/admin/notification-channels', { policies: changed.map((r) => ({ eventType: r.event_type, email: r.value.email, sms: r.value.sms, webPush: r.value.web_push })) });
      toast.success(`Đã lưu ${res.saved} loại thông báo.`); setDrafts({}); data.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  if (data.loading) return <Spinner />;
  if (data.error) return <ErrorBox error={data.error} onRetry={data.reload} />;
  const pv = data.data.providers;
  const Cell = ({ r, k, ready }) => (
    <td style={{ textAlign: 'center' }}>
      <input type="checkbox" style={{ width: 18, height: 18, accentColor: 'var(--primary)' }} checked={!!r.value[k]} onChange={(e) => set(r, k, e.target.checked)} title={ready ? '' : 'Kênh chưa được cấu hình — bật trước, sẽ gửi khi cấu hình xong'} />
    </td>
  );
  const head = (label, ready) => <th style={{ textAlign: 'center' }}>{label}<div className="xs" style={{ fontWeight: 400 }}><Badge tone={ready ? 'green' : 'gray'}>{ready ? 'Sẵn sàng' : 'Chưa cấu hình'}</Badge></div></th>;
  return (
    <div className="stack">
      <div className="card stack-sm">
        <h3 className="row"><Bell size={18} /> Kênh gửi thông báo</h3>
        <p className="small muted">Mọi thông báo luôn hiện <b>trên web</b> (chuông thông báo). Tick thêm kênh cho từng loại nếu muốn gửi kèm <b>email</b>, <b>SMS</b> hoặc <b>thông báo đẩy</b> của trình duyệt. Mặc định chỉ gửi trên web. Email chỉ gửi tới địa chỉ đã xác minh; SMS chỉ gửi tới số điện thoại đã xác minh. Mỗi email/SMS tính vào hạn mức ở tab <b>Hạn mức</b>.</p>
      </div>
      <SaveAllBar count={changed.length} onSave={saveAll} onReset={() => setDrafts({})} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th style={{ minWidth: 200 }}>Loại thông báo</th><th style={NOWRAP}>Người nhận</th><th style={{ textAlign: 'center' }}>Web</th>{head('Email', pv.email)}{head('SMS', pv.sms)}{head('Đẩy trình duyệt', pv.web_push)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.event_type} style={same(r) ? undefined : DIRTY_ROW}>
                <td><b>{r.label}</b><div className="xs muted">{r.event_type}</div></td>
                <td className="small" style={NOWRAP}>{String(r.audience || '').split(',').map((g) => g.trim()).filter(Boolean).map((g, i) => <div key={i}>{g.charAt(0).toUpperCase() + g.slice(1)}</div>)}</td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" checked disabled style={{ width: 18, height: 18 }} title="Luôn bật" /></td>
                <Cell r={r} k="email" ready={pv.email} />
                <Cell r={r} k="sms" ready={pv.sms} />
                <Cell r={r} k="web_push" ready={pv.web_push} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {changed.length > 0 && <div className="row" style={{ justifyContent: 'flex-end' }}><AsyncButton className="btn btn-primary" onClick={saveAll}><Save size={16} /> Lưu tất cả ({changed.length})</AsyncButton></div>}
    </div>
  );
}

const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
const VIDEO_ERRORS = {
  VIDEO_FILE_NOT_FOUND: 'Không tìm thấy file video này trên server. File có thể đã bị xóa hoặc đổi tên — hãy chọn lại file bên dưới.',
  VIDEO_LINK_INVALID: 'Link phải là địa chỉ https hợp lệ (YouTube, Google Drive, Vimeo hoặc file .mp4)',
  VIDEO_TYPE_NOT_ALLOWED: 'Chỉ nhận file video .mp4 hoặc .webm',
  FILE_TOO_LARGE: 'File video vượt quá dung lượng cho phép',
  VIDEO_SOURCE_MISSING: 'Có dòng nguồn chưa chọn loại (Video trên server hoặc Link ngoài).',
  VIDEO_FILE_MISSING: 'Có dòng nguồn "Video trên server" chưa chọn file.',
};

/** Khớp form với cấu hình server; cấu hình cũ (1 lựa chọn source/file/url) tự chuyển thành chuỗi 1 nguồn. */
function formFromConfig(cfg, files) {
  const list = files || [];
  const srcs = Array.isArray(cfg.sources) && cfg.sources.length
    ? cfg.sources
    : (cfg.source === 'off' ? [] : [{ source: cfg.source, file: cfg.file, url: cfg.url }]);
  return {
    sources: srcs.map((s) => ({
      source: s.source === 'link' ? 'link' : 'server',
      // File đã lưu không còn trên server thì giữ nguyên tên để còn báo lỗi, không đổi file khác mất lựa chọn.
      file: s.source === 'link' ? '' : (list.some((x) => x.name === s.file) ? s.file : s.file || list[0]?.name || ''),
      url: s.url || '',
    })),
    title: cfg.title || '',
  };
}
const formEquals = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Safari iPhone/iPad: trình tải xuống của Safari hay báo "tải không thành công" ở gần cuối với video lớn
// (server đã gửi đủ byte), còn tải cả file một lần bằng fetch thì bị đứt giữa chừng. Nên trên iOS tải
// từng đoạn nhỏ (HTTP Range, đoạn lỗi tự thử lại), ghép thành file rồi mở bảng Chia sẻ để lưu.
const IS_IOS = typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const CHUNK_BYTES = 4 * 1048576;

async function fetchVideoInChunks(url, type, onProgress, signal) {
  const parts = [];
  let pos = 0, total = null;
  while (total === null || pos < total) {
    let buf = null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${pos}-${pos + CHUNK_BYTES - 1}` }, cache: 'no-store', signal });
        if (r.status === 200) { // server bỏ qua Range: nhận nguyên file
          buf = await r.arrayBuffer(); parts.length = 0; pos = 0; total = buf.byteLength; break;
        }
        if (r.status !== 206) throw Object.assign(new Error(`HTTP ${r.status}`), { fatal: r.status === 404 });
        total = Number(String(r.headers.get('Content-Range') || '').split('/')[1]) || null;
        buf = await r.arrayBuffer();
        if (!buf.byteLength) throw new Error('Đoạn rỗng');
        break;
      } catch (e) {
        if (signal?.aborted || e.fatal || attempt >= 5) throw e;
        await new Promise((res) => setTimeout(res, 1000 * attempt));
      }
    }
    parts.push(buf);
    pos += buf.byteLength;
    if (total === null) total = pos; // không có Content-Range: coi như đã đủ
    onProgress(pos, total);
  }
  return new File(parts, url.split('/').pop().split('?')[0], { type });
}

const RETENTION_OPTIONS = [[0, 'Không tự xóa'], [7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày'], [180, '6 tháng'], [365, '1 năm']];
/** Cấu hình Tin nhắn: cho gửi ảnh/video không (tốn dung lượng), dung lượng tối đa, số ngày tự xóa tin. */
function ChatSettingsPanel({ onDirtyChange }) {
  const data = useApi('/admin/chat/settings');
  const toast = useToast(), errText = useErrorText();
  const [form, setForm] = useState(null);
  const s = data.data?.settings;
  useEffect(() => { if (s) setForm({ imageEnabled: s.imageEnabled, videoEnabled: s.videoEnabled, maxImageMb: s.maxImageMb, maxVideoMb: s.maxVideoMb, retentionDays: s.retentionDays }); }, [data.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!(form && s && Object.keys(form).some((k) => form[k] !== s[k]));
  useUnsavedGuard(dirty ? 1 : 0, onDirtyChange);
  if (data.loading || !form) return data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : <Spinner />;
  const { limits, usage } = data.data;
  const custom = !RETENTION_OPTIONS.some(([v]) => v === form.retentionDays);
  const num = (k, max) => <input className="input" type="number" min={1} max={max} value={form[k]} onChange={(e) => setForm({ ...form, [k]: Math.max(1, Math.min(max, Number(e.target.value) || 1)) })} style={{ maxWidth: 120 }} />;
  const save = async () => {
    if (form.retentionDays > 0 && form.retentionDays < (s.retentionDays || Infinity) && !window.confirm(`Tin nhắn, ảnh và video cũ hơn ${form.retentionDays} ngày sẽ bị XÓA VĨNH VIỄN trong vòng 1 giờ tới. Tiếp tục?`)) return;
    try { await api.put('/admin/chat/settings', form); toast.success('Đã lưu cấu hình tin nhắn.'); data.reload(); }
    catch (e) { toast.error(errText(e)); }
  };
  return <div className="card stack">
    <h3 className="row"><MessageCircle size={18} /> Cộng đồng</h3>
    <div className="small muted">Hiện có {usage.messages.toLocaleString('vi-VN')} tin nhắn · {usage.images} ảnh · {usage.videos} video · file chiếm {fmtSize(usage.bytes || 0)}{usage.oldest ? ` · tin cũ nhất ${fmtDateTime(usage.oldest)}` : ''}.</div>
    <div className="grid-2">
      <div className="card-flat stack-sm" style={{ padding: 12 }}>
        <label className="row" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={form.imageEnabled} onChange={(e) => setForm({ ...form, imageEnabled: e.target.checked })} /> <b>Cho phép gửi ảnh</b></label>
        <span className="xs muted">Ảnh được nén còn tối đa 1600px (định dạng WEBP) trước khi lưu.</span>
        <Field label="Dung lượng tối đa mỗi ảnh (MB)">{num('maxImageMb', limits.maxImageMb)}</Field>
      </div>
      <div className="card-flat stack-sm" style={{ padding: 12 }}>
        <label className="row" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={form.videoEnabled} onChange={(e) => setForm({ ...form, videoEnabled: e.target.checked })} /> <b>Cho phép gửi video</b></label>
        <span className="xs muted">Video lưu nguyên bản nên tốn dung lượng và băng thông hơn ảnh nhiều.</span>
        <Field label="Dung lượng tối đa mỗi video (MB)">{num('maxVideoMb', limits.maxVideoMb)}</Field>
      </div>
    </div>
    <Field label="Tự xóa tin nhắn sau" hint="Áp dụng cho mọi phòng chat, gồm cả ảnh/video đính kèm. Tin đang bị báo cáo vi phạm được giữ tới khi xử lý xong.">
      <div className="row-wrap">
        <select className="select" style={{ maxWidth: 200 }} value={custom ? 'custom' : form.retentionDays} onChange={(e) => setForm({ ...form, retentionDays: e.target.value === 'custom' ? 60 : Number(e.target.value) })}>
          {RETENTION_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          <option value="custom">Số ngày khác…</option>
        </select>
        {custom && <><input className="input" type="number" min={1} max={limits.retentionDays} value={form.retentionDays} onChange={(e) => setForm({ ...form, retentionDays: Math.max(1, Math.min(limits.retentionDays, Number(e.target.value) || 1)) })} style={{ maxWidth: 110 }} /> <span className="small">ngày</span></>}
      </div>
    </Field>
    <div className="row" style={{ justifyContent: 'flex-end' }}><AsyncButton className="btn btn-primary" disabled={!dirty} onClick={save}><Save size={16} /> Lưu</AsyncButton></div>
  </div>;
}

/** Một dòng file video trên server + nút tải về máy. */
function VideoDownloadRow({ file: f, showing }) {
  const toast = useToast(), errText = useErrorText();
  const [state, setState] = useState(null); // { pct } khi đang tải; { file } khi xong (iOS)
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);
  const type = /\.webm$/i.test(f.name) ? 'video/webm' : 'video/mp4';
  /** Máy tính / Android: để trình duyệt tự tải bằng link ký số (có tiến trình trong mục tải xuống). */
  const browserDownload = async () => {
    try {
      const { url } = await api.post(`/admin/intro-video/files/${encodeURIComponent(f.name)}/link`);
      const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      toast.info('Trình duyệt đang tải video, xem tiến trình ở mục tải xuống');
    } catch (e) { toast.error(VIDEO_ERRORS[e.code] || errText(e)); }
  };
  const iosDownload = async () => {
    const ctrl = new AbortController(); abort.current = ctrl;
    setState({ pct: 0 });
    try {
      const file = await fetchVideoInChunks(`/api/media/${encodeURIComponent(f.name)}`, type, (done, total) => setState({ pct: Math.floor((done / total) * 100) }), ctrl.signal);
      setState({ file });
      toast.success('Đã tải xong. Bấm "Lưu video" để lưu vào máy.');
    } catch (e) {
      setState(null);
      if (!ctrl.signal.aborted) toast.error(`Tải video không thành công (${e.message}). Kiểm tra mạng rồi bấm tải lại.`);
    }
  };
  /** Phải gọi ngay trong lần bấm của người dùng thì Safari mới cho mở bảng Chia sẻ. */
  const save = async () => {
    const file = state.file;
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: f.name }); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  return <div className="row between card-flat" style={{ padding: '8px 12px', flexWrap: 'wrap', gap: 8 }}>
    <span className="small"><Video size={15} style={{ verticalAlign: 'text-bottom' }} /> {f.name} <span className="muted">· {fmtSize(f.size)}{showing ? ' · đang hiển thị' : ''}</span></span>
    {!IS_IOS && <AsyncButton className="btn btn-soft btn-sm" onClick={browserDownload}><Download size={15} /> Tải về máy</AsyncButton>}
    {IS_IOS && !state && <button type="button" className="btn btn-soft btn-sm" onClick={iosDownload}><Download size={15} /> Tải về máy</button>}
    {IS_IOS && state && state.pct != null && <span className="row" style={{ gap: 8 }}>
      <progress max={100} value={state.pct} style={{ width: 110 }} /> <span className="xs">{state.pct}%</span>
      <button type="button" className="btn btn-ghost btn-xs" onClick={() => abort.current?.abort()}>Hủy</button>
    </span>}
    {IS_IOS && state?.file && <button type="button" className="btn btn-primary btn-sm" onClick={save}><Download size={15} /> Lưu video</button>}
  </div>;
}

/** Chọn video giới thiệu hiển thị ở trang tổng quan, đăng nhập, đăng ký và trợ lý hướng dẫn.
 * Quản trị liệt kê các nguồn theo thứ tự ƯU TIÊN: khi nguồn cao hơn lỗi (file mất, link hỏng)
 * thì người dùng tự động được xem nguồn ưu tiên thấp hơn kế tiếp. */
function IntroVideoPanel({ onDirtyChange }) {
  const data = useApi('/admin/intro-video');
  const toast = useToast(), errText = useErrorText();
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const fileInput = useRef(null);
  const fileInputFor = useRef(null); // index dòng đang chờ chọn file
  const maxMb = data.data?.max_video_mb || 200;
  const cfg = data.data?.config;
  useEffect(() => {
    if (!cfg || form) return;
    setForm(formFromConfig(cfg, data.data.files));
  }, [data.data, cfg, form]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!(form && cfg && !formEquals(form, formFromConfig(cfg, data.data.files)));
  useUnsavedGuard(dirty ? 1 : 0, onDirtyChange);
  if (data.loading || !form) return data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : <Spinner />;
  const { files, media_dir: mediaDir, current } = data.data;
  const save = async () => {
    try {
      await api.put('/admin/intro-video', { sources: form.sources, title: form.title });
      toast.success('Đã lưu video giới thiệu.');
      data.reload();
      refreshIntroVideo();
    } catch (e) { toast.error(VIDEO_ERRORS[e.code] || errText(e)); }
  };
  /** Tải video từ máy lên thư mục media của server rồi chọn luôn, khỏi phải scp. */
  const upload = async (file, i) => {
    if (!file) return;
    if (file.size > maxMb * 1048576) { toast.error(`File vượt quá ${maxMb} MB. Hãy nén lại hoặc dùng link ngoài.`); return; }
    try {
      const r = await api.upload('/admin/intro-video/upload', Object.assign(new FormData(), { file }));
      setForm((f) => { const sources = [...f.sources]; sources[i] = { ...sources[i], source: 'server', file: r.file }; return { ...f, sources }; });
      toast.success(`Đã tải lên ${r.file} (${fmtSize(r.size)}). Bấm Lưu để áp dụng.`);
      data.reload();
    } catch (e) { toast.error(VIDEO_ERRORS[e.code] || errText(e)); }
  };
  const move = (i, dir) => setForm((f) => {
    const sources = [...f.sources];
    const j = i + dir;
    [sources[i], sources[j]] = [sources[j], sources[i]];
    return { ...f, sources };
  });
  const setSource = (i, patch) => setForm((f) => { const sources = [...f.sources]; sources[i] = { ...sources[i], ...patch }; return { ...f, sources }; });
  return <div className="stack">
    <div className="card stack">
      <h3 className="row"><Video size={18} /> Video giới thiệu website</h3>
      <p className="small muted">Video hiện ở đầu trang <b>Tổng quan</b> (cạnh lời chào), trang <b>đăng nhập</b>, <b>đăng ký</b>, trang <b>Hướng dẫn &amp; Tra cứu</b> và trang chủ của học sinh, phụ huynh.</p>
      <p className="small muted">Liệt kê các nguồn theo <b>thứ tự ưu tiên</b> (từ cao xuống thấp): khi nguồn đang dùng lỗi — file không còn trên server, link hỏng — hệ thống tự động chuyển sang nguồn kế tiếp; tất cả đều lỗi thì ẩn nút video.</p>
      <div className="small">Đang hiển thị: {current ? <><Badge tone="green">{current.source === 'server' ? 'Video trên server' : 'Link ngoài'}</Badge> {current.fallback_from && <span className="muted xs"> · nguồn ưu tiên cao hơn bị lỗi nên đã tự chuyển nguồn</span>} <button className="btn btn-ghost btn-xs" onClick={() => (current.kind === 'external' ? window.open(current.url, '_blank', 'noopener') : setPreview(current))}>Xem thử</button></> : <Badge tone="gray">Không hiển thị</Badge>}</div>
      <div className="stack-sm">
        {form.sources.map((s, i) => <div key={i} className="card-flat stack-sm" style={{ padding: 12, borderColor: i === 0 && current ? 'var(--primary)' : undefined }}>
          <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="row" style={{ gap: 8 }}><b className="xs muted">Ưu tiên {i + 1}</b>
              <select className="select" style={{ maxWidth: 220 }} value={s.source} onChange={(e) => setSource(i, { source: e.target.value })}>
                <option value="server">Video trên server</option>
                <option value="link">Link ngoài (YouTube, Drive, Vimeo, .mp4)</option>
              </select>
            </span>
            <span className="row" style={{ gap: 4 }}>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Lên ưu tiên"><ChevronUp size={16} /></button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i === form.sources.length - 1} onClick={() => move(i, 1)} aria-label="Xuống ưu tiên"><ChevronDown size={16} /></button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={form.sources.length <= 1} onClick={() => setForm((f) => ({ ...f, sources: f.sources.filter((_, k) => k !== i) }))} aria-label="Bỏ nguồn này"><Trash2 size={16} /></button>
            </span>
          </div>
          {s.source === 'server' && <>
            {files.length ? <select className="select" value={s.file} onChange={(e) => setSource(i, { file: e.target.value })}>
              {files.map((f) => <option key={f.name} value={f.name}>{f.name} · {fmtSize(f.size)} · {fmtDateTime(f.modified_at)}</option>)}
              {s.file && !files.some((f) => f.name === s.file) && <option value={s.file}>{s.file} — không còn trên server</option>}
            </select> : <div className="form-error">Chưa có file .mp4/.webm nào trong thư mục video của server.</div>}
            {s.file && !files.some((f) => f.name === s.file) && <div className="form-error mt-1">File này không còn trên server. Khi hiển thị, hệ thống tự bỏ qua và dùng nguồn ưu tiên kế tiếp; hãy đổi file khác hoặc tải lên.</div>}
            <div className="row-wrap">
              <AsyncButton className="btn btn-soft btn-sm" onClick={() => { fileInputFor.current = i; fileInput.current?.click(); }}><Upload size={15} /> Tải video từ máy lên</AsyncButton>
              <span className="xs muted">Hoặc chép file .mp4/.webm vào <code>{mediaDir}</code> (vd. bằng scp) rồi tải lại trang này.</span>
            </div>
          </>}
          {s.source === 'link' && <input className="input" type="url" placeholder="https://www.youtube.com/watch?v=…" value={s.url} onChange={(e) => setSource(i, { url: e.target.value })} />}
        </div>)}
        <div className="row-wrap">
          <AsyncButton className="btn btn-soft btn-sm" disabled={form.sources.length >= 4} onClick={() => setForm((f) => ({ ...f, sources: [...f.sources, { source: 'server', file: files[0]?.name || '', url: '' }] }))}><Plus size={15} /> Thêm nguồn ưu tiên thấp hơn</AsyncButton>
          {!form.sources.length && <AsyncButton className="btn btn-soft btn-sm" onClick={() => setForm((f) => ({ ...f, sources: [{ source: 'server', file: files[0]?.name || '', url: '' }] }))}><Plus size={15} /> Bật lại hiển thị video</AsyncButton>}
        </div>
        <input ref={fileInput} hidden type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; upload(f, fileInputFor.current); }} />
      </div>
      {files.length > 0 && <div className="stack-sm">
        <b className="small">Tải video trên server về máy</b>
        {files.map((f) => <VideoDownloadRow key={f.name} file={f} showing={current?.source === 'server' && current.url.includes(`/${encodeURIComponent(f.name)}?`)} />)}
        {IS_IOS && <span className="xs muted">Trên iPhone/iPad: video được tải từng đoạn ngay trong trang (mất mạng giữa chừng sẽ tự thử lại), xong bấm <b>Lưu video</b> rồi chọn <b>Lưu video</b> (vào Ảnh) hoặc <b>Lưu vào Tệp</b>.</span>}
      </div>}
      {form.sources.length > 0 && <Field label="Tiêu đề cửa sổ video (không bắt buộc)"><input className="input" maxLength={200} placeholder="Video giới thiệu Teacher Assistant" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>}
      <div className="row" style={{ justifyContent: 'flex-end' }}><AsyncButton className="btn btn-primary" disabled={!dirty || form.sources.some((s) => s.source === 'server' && !s.file) || form.sources.some((s) => s.source === 'link' && !s.url.trim())} onClick={save}><Save size={16} /> Lưu</AsyncButton></div>
    </div>
    {preview && <IntroVideoPlayer video={preview} onClose={() => setPreview(null)} />}
  </div>;
}

function ScreenVisibilityPanel() {
  const data = useApi('/admin/screen-visibility');
  const { refresh } = useAuth();
  const toast = useToast(), errText = useErrorText();
  const [drafts, setDrafts] = useState({});
  const screens = data.data?.screens || [];
  const configurable = screens.filter((screen) => screen.configurable);
  const changed = configurable.filter((screen) => screen.key in drafts && drafts[screen.key] !== screen.visible);
  const groups = [...new Set(screens.map((screen) => screen.group))];
  const save = async () => {
    try {
      await api.put('/admin/screen-visibility', { screens: changed.map((screen) => ({ key: screen.key, visible: drafts[screen.key] })) });
      toast.success(`Đã lưu ${changed.length} thay đổi hiển thị.`);
      setDrafts({});
      data.reload();
      await refresh();
    } catch (e) { toast.error(errText(e)); }
  };
  if (data.loading) return <Spinner />;
  if (data.error) return <ErrorBox error={data.error} onRetry={data.reload} />;
  return <div className="stack">
    <div className="card stack-sm">
      <h3 className="row"><Eye size={18} /> Màn hình người dùng</h3>
      <p className="small muted">Ẩn hoặc hiện các màn hình đối với tài khoản thông thường. Quản trị viên hệ thống luôn nhìn thấy mọi màn hình để có thể cấu hình lại. Các màn hình quản trị là màn hình hệ thống cố định và chỉ dành cho quản trị viên.</p>
    </div>
    <SaveAllBar count={changed.length} onSave={save} onReset={() => setDrafts({})} />
    {groups.map((group) => <div className="card table-wrap" key={group}>
      <h3 className="mb-2">{group}</h3>
      <table><thead><tr><th>Màn hình</th><th>Đường dẫn</th><th style={{ textAlign: 'center' }}>Hiển thị</th></tr></thead><tbody>
        {screens.filter((screen) => screen.group === group).map((screen) => {
          const visible = screen.key in drafts ? drafts[screen.key] : screen.visible;
          return <tr key={screen.key} style={screen.key in drafts && drafts[screen.key] !== screen.visible ? DIRTY_ROW : undefined}>
            <td><b>{screen.label}</b><div className="xs muted">{screen.key}</div></td>
            <td className="small">{screen.paths.join(', ')}</td>
            <td style={{ textAlign: 'center' }}>{screen.configurable
              ? <input type="checkbox" checked={visible} onChange={(e) => setDrafts({ ...drafts, [screen.key]: e.target.checked })} style={{ width: 18, height: 18, accentColor: 'var(--primary)' }} />
              : <Badge tone="gray">Chỉ admin</Badge>}</td>
          </tr>;
        })}
      </tbody></table>
    </div>)}
  </div>;
}

/** Panel cho admin: tải file APK ứng dụng di động (nếu đã có trên server). */
function MobileAppPanel() {
  const apkUrl = '/lop-hoc-truc-tuyen.apk';
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState(null); // null = chưa kiểm tra

  const check = async () => {
    setChecking(true);
    try {
      const res = await fetch(apkUrl, { method: 'HEAD' });
      setAvailable(res.ok);
    } catch { setAvailable(false); }
    finally { setChecking(false); }
  };

  useEffect(() => { check(); }, []);

  return (
    <div className="stack">
      <div className="card stack">
        <h3 className="row"><MonitorSmartphone size={18} /> Ứng dụng di động (Android)</h3>
        <p className="small muted">
          Tải và cài đặt ứng dụng Lớp Học Trực Tuyến trên điện thoại Android.
          Ứng dụng được đóng gói từ giao diện web hiện tại, bao gồm đầy đủ tính năng:
          quản lý lớp học, tạo đề, chấm bài AI, giao bài, xem điểm…
        </p>
        {available === false && (
          <div className="form-error">
            File APK chưa được tải lên server. Đưa file <code>lop-hoc-truc-tuyen.apk</code> vào thư mục <code>frontend/public/</code> rồi build lại.
          </div>
        )}
        {available === true && (
          <div className="row-wrap">
            <a className="btn btn-primary" href={apkUrl} download><Download size={16} /> Tải APK (Android 7.0+)</a>
          </div>
        )}
        {available === null && <Spinner small />}
        <div className="small muted mt-1">
          <b>Hướng dẫn cài đặt:</b> Sau khi tải file APK về điện thoại, mở file và chọn "Cài đặt"
          (có thể cần cho phép "Cài từ nguồn không xác định" trong Cài đặt → Bảo mật).
        </div>
      </div>
    </div>
  );
}

/** Panel thống kê lượt truy cập website (trang chủ). Số liệu từ /admin/stats/visits. */
function VisitsPanel() {
  const [days, setDays] = useState(30);
  const { data, loading, error, reload } = useApi(`/admin/stats/visits?days=${days}`);
  const s = data?.summary;
  const series = data?.series || [];
  const maxVisits = Math.max(1, ...series.map((d) => d.visits));
  const delta = s ? s.today - s.yesterday : 0;

  return (
    <div className="stack">
      <div className="card stack">
        <h3 className="row"><Globe size={18} /> Lượt truy cập website</h3>
        <p className="small muted">
          Đếm theo thiết bị ẩn danh: mỗi thiết bị tối đa 1 lượt/ngày khi thống kê theo ngày,
          bot và trình duyệt tự động bị bỏ qua. Nếu đang đăng nhập, lượt được tính là
          "thành viên"; nếu không thì tính là "khách vãng lai". Số liệu có thể lệch 1–2 ngày
          so với Google Analytics.
        </p>
        <div className="row-wrap">
          <span className="small muted">Khoảng thời gian:</span>
          {[7, 30, 90].map((d) => (
            <button key={d} className={`btn btn-sm ${days === d ? 'btn-primary' : 'btn-soft'}`} onClick={() => setDays(d)}>
              {d} ngày
            </button>
          ))}
          <AsyncButton className="btn btn-soft btn-sm" onClick={reload}>Làm mới</AsyncButton>
        </div>
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && <Spinner />}
      {s && (
        <div className="grid-2 grid-4">
          <StatCard icon={Globe} value={s.today} label="Hôm nay" tone="primary"
            title={delta === 0 ? 'Bằng hôm qua' : delta > 0 ? `+${delta} so với hôm qua` : `${delta} so với hôm qua`} />
          <StatCard icon={Globe} value={s.yesterday} label="Hôm qua" tone="sky" />
          <StatCard icon={Globe} value={s.last7} label="7 ngày gần nhất" tone="green" />
          <StatCard icon={Globe} value={s.last30} label="30 ngày gần nhất" tone="orange" />
          <StatCard icon={UsersRound} value={s.uniqueVisitors} label={`Khách riêng (${data.days} ngày)`} tone="sky" />
          <StatCard icon={Gauge} value={s.totalVisits} label="Tổng lượt ghi nhận" tone="primary" />
        </div>
      )}
      {s && (
        <div className="grid-2 grid-4">
          <StatCard icon={UsersRound} value={s.todayMembers} label="Thành viên hôm nay" tone="green"
            title={`Hôm qua: ${s.yesterdayMembers} · 7 ngày: ${s.last7Members} · 30 ngày: ${s.last30Members}`} />
          <StatCard icon={UsersRound} value={s.memberVisitors} label={`Thành viên riêng (${data.days} ngày)`} tone="sky" />
          <StatCard icon={Globe} value={s.todayGuests} label="Khách vãng lai hôm nay" tone="orange"
            title={`7 ngày: ${s.last7Guests} · 30 ngày: ${s.last30Guests}`} />
          <StatCard icon={Gauge} value={`${s.memberVisits} / ${s.guestVisits}`} label={`Lượt: thành viên / khách (${data.days} ngày)`} tone="primary" />
        </div>
      )}
      {data?.videoViews && (
        <div className="card stack">
          <h3 className="row"><Video size={18} /> Lượt xem video</h3>
          <div className="grid-2 grid-4">
            <StatCard icon={Video} value={data.videoViews.today} label="Hôm nay" tone="green" />
            <StatCard icon={Video} value={data.videoViews.period} label={`Trong ${data.days} ngày`} tone="primary" />
            <StatCard icon={Video} value={data.videoViews.total} label="Tổng lượt xem" tone="sky" />
          </div>
          <p className="small muted">Mỗi lần click mở video được tính một lượt riêng; không cộng vào số lượt truy cập website.</p>
        </div>
      )}
      {data && (
        <>
          <div className="card stack">
            <h3>Truy cập {data.days} ngày gần nhất</h3>
            <div className="row" style={{ alignItems: 'flex-end', gap: 3, overflowX: 'auto' }}>
              {series.map((d) => (
                <div key={d.day} title={`${fmtDate(d.day)}: ${d.visitors} khách · ${d.memberVisits} lượt thành viên · ${d.guestVisits} lượt khách vãng lai`}
                  style={{ flex: 1, minWidth: 6, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: 80 }}>
                  <div style={{ height: Math.max(2, Math.round((d.visits / maxVisits) * 80)), background: 'var(--primary, #4f7cff)', borderRadius: 2 }} />
                </div>
              ))}
            </div>
            <div className="row small muted" style={{ justifyContent: 'space-between' }}>
              <span>{series[0] ? fmtDate(series[0].day) : ''}</span>
              <span>Hôm nay</span>
            </div>
          </div>
          {data.topPaths?.length > 0 && (
            <div className="card table-wrap">
              <table>
                <thead><tr><th>Trang</th><th>Khách riêng</th><th>Thành viên</th><th>Lượt</th></tr></thead>
                <tbody>
                  {data.topPaths.map((p) => (
                    <tr key={p.path}><td><code>{p.path}</code></td><td>{p.visitors}</td><td>{p.members}</td><td>{p.visits}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function AdminSystem() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { data, loading, error, reload } = useApi('/admin/stats');
  const [tab, setTab] = useState('mail');
  const [unsaved, setUnsaved] = useState(0);
  const onDirtyChange = useCallback((n) => setUnsaved(n), []);
  const changeTab = (next) => {
    if (next === tab) return;
    if (unsaved && !window.confirm(`Còn ${unsaved} thay đổi chưa lưu. Rời tab này và bỏ các thay đổi?`)) return;
    setUnsaved(0);
    setTab(next);
  };
  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div className="stack">
      <PageHead title={t('nav.system')} sub={t('admin.systemSub')} />
      <div className="grid-2 grid-4">
        <StatCard icon={UsersRound} value={data.users} label={t('admin.users')} tone="primary" onClick={() => nav('/admin/users')} title="Xem danh sách người dùng" />
        <StatCard icon={UsersRound} value={data.teachers} label={t('admin.type.teacher')} tone="sky" onClick={() => nav('/admin/users?type=teacher')} title="Xem danh sách giáo viên" />
        <StatCard icon={UsersRound} value={data.students} label={t('admin.type.student')} tone="green" onClick={() => nav('/admin/users?type=student')} title="Xem danh sách học sinh" />
        <StatCard icon={Building2} value={data.organizations} label={t('admin.organizations')} tone="orange" onClick={() => changeTab('orgs')} title="Xem danh sách tổ chức" />
      </div>
      {data.mail_failed_7d > 0 && <div className="form-error">{t('admin.mailFailed', { n: data.mail_failed_7d })}</div>}
      <Tabs value={tab} onChange={changeTab} tabs={[
        { key: 'mail', label: 'Email', icon: Mail },
        { key: 'sms', label: 'SMS', icon: Smartphone },
        { key: 'notify', label: 'Kênh thông báo', icon: Bell },
        { key: 'screens', label: 'Màn hình', icon: Eye },
        { key: 'visits', label: 'Lượt truy cập', icon: Globe },
        { key: 'chat', label: 'Cộng đồng', icon: MessageCircle },
        { key: 'intro-video', label: 'Video giới thiệu', icon: Video },
        { key: 'mobile-app', label: 'Ứng dụng di động', icon: MonitorSmartphone },
        { key: 'limits', label: 'Hạn mức', icon: Gauge },
        { key: 'auth', label: 'Xác thực', icon: Settings2 },
        { key: 'schools', label: 'Duyệt trường', icon: ShieldCheck },
        { key: 'knowledge', label: 'Tài liệu AI', icon: BookOpen },
        { key: 'ai-routing', label: 'Định tuyến AI', icon: Cpu },
        { key: 'academic-years', label: 'Năm học', icon: CalendarRange },
        { key: 'orgs', label: t('admin.organizations'), icon: Building2 },
        { key: 'audit', label: t('admin.audit'), icon: ScrollText },
      ]} />
      {tab === 'mail' && <MailPanel stats={data} />}
      {tab === 'sms' && <SmsPanel />}
      {tab === 'notify' && <NotificationChannelsPanel onDirtyChange={onDirtyChange} />}
      {tab === 'screens' && <ScreenVisibilityPanel />}
      {tab === 'visits' && <VisitsPanel />}
      {tab === 'chat' && <ChatSettingsPanel onDirtyChange={onDirtyChange} />}
      {tab === 'intro-video' && <IntroVideoPanel onDirtyChange={onDirtyChange} />}
      {tab === 'mobile-app' && <MobileAppPanel />}
      {tab === 'limits' && <LimitsPanel onDirtyChange={onDirtyChange} />}
      {tab === 'auth' && <AuthPolicyPanel />}
      {tab === 'schools' && <SchoolVerificationPanel />}
      {tab === 'knowledge' && <KnowledgePanel />}
      {tab === 'ai-routing' && <AiRoutingPanel onDirtyChange={onDirtyChange} />}
      {tab === 'academic-years' && <AcademicYearPanel />}
      {tab === 'orgs' && <OrgPanel />}
      {tab === 'audit' && <AuditPanel />}
    </div>
  );
}
