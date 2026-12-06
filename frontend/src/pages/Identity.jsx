import { useMemo, useState } from 'react';
import { Copy, Link2, Plus, UsersRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { AsyncButton, Badge, Empty, ErrorBox, Field, Modal, PageHead, Spinner, Tabs, useApi, useErrorText, useToast } from '../ui.jsx';

export default function Identity() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('persons');
  const persons = useApi('/identity/persons');
  const students = useApi('/students');
  const relations = useApi('/identity/guardian-relations');
  const links = useApi('/identity/link-requests?status=PENDING');
  const merges = useApi(isAdmin ? '/identity/merge-requests' : null);
  const [personForm, setPersonForm] = useState(null);
  const [relationForm, setRelationForm] = useState(null);
  const [invite, setInvite] = useState(null);
  const toast = useToast();
  const errText = useErrorText();
  const guardians = useMemo(() => (persons.data || []).filter(x => x.is_guardian), [persons.data]);

  const createPerson = async () => {
    try {
      await api.post('/identity/persons', { name: personForm.name, birthDate: personForm.birthDate || null, profileType: personForm.profileType, contacts: personForm.contact ? [{ kind: personForm.contact.includes('@') ? 'email' : 'phone', value: personForm.contact }] : [] });
      setPersonForm(null); persons.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const createRelation = async () => {
    try { await api.post('/identity/guardian-relations', relationForm); setRelationForm(null); relations.reload(); }
    catch (e) { toast.error(errText(e)); }
  };
  const decide = async (url, item, decision, reload) => {
    try { await api.post(url, { decision, reason: decision === 'reject' ? 'Không đủ căn cứ để duyệt' : '', version: Number(item.row_version) }); reload(); }
    catch (e) { toast.error(errText(e)); }
  };
  const sendInvite = async p => {
    const contact = prompt('Nhập email hoặc số điện thoại đã khai báo cho hồ sơ');
    if (!contact) return;
    try { const x = await api.post('/identity/invitations', { personId: p.id, purpose: 'ACCOUNT_LINK', contact }); setInvite(x.token); }
    catch (e) { toast.error(errText(e)); }
  };
  const tabs = [{ key: 'persons', label: 'Person' }, { key: 'guardians', label: 'Giám hộ' }, { key: 'links', label: 'Liên kết tài khoản' }, ...(isAdmin ? [{ key: 'merges', label: 'Hợp nhất' }] : [])];

  return <div className="stack">
    <PageHead title="Danh tính và quan hệ" sub="Person là nguồn danh tính; User chỉ là tài khoản đăng nhập." actions={tab === 'persons' ? <button className="btn btn-primary" onClick={() => setPersonForm({ name: '', birthDate: '', profileType: 'GUARDIAN', contact: '' })}><Plus size={16}/> Tạo Person</button> : tab === 'guardians' ? <button className="btn btn-primary" disabled={!students.data?.length || !guardians.length} onClick={() => setRelationForm({ studentId: students.data[0].id, guardianPersonId: guardians[0].id, relationship: 'Phụ huynh', canViewGrades: true, canSubmit: true, canNotify: true })}><Plus size={16}/> Thêm quan hệ</button> : null}/>
    <Tabs value={tab} onChange={setTab} tabs={tabs}/>
    {tab === 'persons' && (persons.loading ? <Spinner/> : persons.error ? <ErrorBox error={persons.error}/> : !persons.data?.length ? <Empty icon={UsersRound} title="Chưa có Person"/> : <div className="card list">{persons.data.map(p => <div className="list-item" key={p.id}><div className="grow"><b>{p.full_name}</b><div className="xs muted">{p.contacts.map(x => x.value).join(' · ') || 'Chưa có liên hệ'}</div></div>{p.is_guardian && <Badge>Giám hộ</Badge>}{p.has_account ? <Badge tone="green">Có tài khoản</Badge> : <button className="btn btn-sm" onClick={() => sendInvite(p)}><Link2 size={14}/> Mời liên kết</button>}</div>)}</div>)}
    {tab === 'guardians' && (relations.loading ? <Spinner/> : <div className="card list">{(relations.data || []).map(x => <div className="list-item" key={x.id}><div className="grow"><b>{x.guardian_name} → {x.student_name}</b><div className="xs muted">{x.relationship} · điểm {x.can_view_grades ? '✓' : '×'} · nộp bài {x.can_submit ? '✓' : '×'} · thông báo {x.can_notify ? '✓' : '×'}</div></div><Badge>{x.status}</Badge>{x.status === 'PENDING' && <><button className="btn btn-primary btn-sm" onClick={() => decide(`/identity/guardian-relations/${x.id}/decision`, x, 'approve', relations.reload)}>Duyệt</button><button className="btn btn-danger btn-sm" onClick={() => decide(`/identity/guardian-relations/${x.id}/decision`, x, 'reject', relations.reload)}>Từ chối</button></>}</div>)}</div>)}
    {tab === 'links' && (links.loading ? <Spinner/> : <div className="card list">{(links.data || []).map(x => <div className="list-item" key={x.id}><div className="grow"><b>{x.requester_name} → {x.full_name}</b></div><button className="btn btn-primary btn-sm" onClick={() => decide(`/identity/link-requests/${x.id}/decision`, x, 'approve', () => { links.reload(); persons.reload(); })}>Duyệt</button><button className="btn btn-danger btn-sm" onClick={() => decide(`/identity/link-requests/${x.id}/decision`, x, 'reject', links.reload)}>Từ chối</button></div>)}</div>)}
    {tab === 'merges' && (merges.loading ? <Spinner/> : <div className="card list">{(merges.data || []).map(x => <div className="list-item" key={x.id}><div className="grow"><b>{x.source_name} → {x.target_name}</b><div className="xs muted">{JSON.stringify(x.conflict_summary)}</div></div><Badge>{x.status}</Badge>{x.status === 'PENDING' && <><button className="btn btn-primary btn-sm" onClick={() => decide(`/identity/merge-requests/${x.id}/decision`, x, 'approve', merges.reload)}>Hợp nhất</button><button className="btn btn-danger btn-sm" onClick={() => decide(`/identity/merge-requests/${x.id}/decision`, x, 'reject', merges.reload)}>Từ chối</button></>}</div>)}</div>)}
    <Modal open={!!personForm} onClose={() => setPersonForm(null)} title="Tạo Person">{personForm && <div className="stack"><Field label="Họ tên"><input className="input" value={personForm.name} onChange={e => setPersonForm({ ...personForm, name: e.target.value })}/></Field><Field label="Ngày sinh"><input className="input" type="date" value={personForm.birthDate} onChange={e => setPersonForm({ ...personForm, birthDate: e.target.value })}/></Field><Field label="Loại hồ sơ"><select className="select" value={personForm.profileType} onChange={e => setPersonForm({ ...personForm, profileType: e.target.value })}><option value="GUARDIAN">Phụ huynh</option><option value="TEACHER">Giáo viên</option></select></Field><Field label="Email/điện thoại"><input className="input" value={personForm.contact} onChange={e => setPersonForm({ ...personForm, contact: e.target.value })}/></Field><AsyncButton className="btn btn-primary" onClick={createPerson} disabled={!personForm.name.trim()}>Lưu</AsyncButton></div>}</Modal>
    <Modal open={!!relationForm} onClose={() => setRelationForm(null)} title="Quan hệ giám hộ">{relationForm && <div className="stack"><Field label="Học sinh"><select className="select" value={relationForm.studentId} onChange={e => setRelationForm({ ...relationForm, studentId: e.target.value })}>{(students.data || []).map(x => <option key={x.id} value={x.id}>{x.full_name} · {x.student_code}</option>)}</select></Field><Field label="Người giám hộ"><select className="select" value={relationForm.guardianPersonId} onChange={e => setRelationForm({ ...relationForm, guardianPersonId: e.target.value })}>{guardians.map(x => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select></Field><Field label="Quan hệ"><input className="input" value={relationForm.relationship} onChange={e => setRelationForm({ ...relationForm, relationship: e.target.value })}/></Field>{[['canViewGrades', 'Xem điểm'], ['canSubmit', 'Nộp bài'], ['canNotify', 'Nhận thông báo']].map(([k, l]) => <label className="check" key={k}><input type="checkbox" checked={relationForm[k]} onChange={e => setRelationForm({ ...relationForm, [k]: e.target.checked })}/>{l}</label>)}<AsyncButton className="btn btn-primary" onClick={createRelation}>Tạo quan hệ chờ duyệt</AsyncButton></div>}</Modal>
    <Modal open={!!invite} onClose={() => setInvite(null)} title="Mã mời liên kết"><div className="stack"><input className="input" readOnly value={invite || ''}/><button className="btn" onClick={() => { navigator.clipboard?.writeText(invite); toast.success('Đã sao chép'); }}><Copy size={15}/> Sao chép</button></div></Modal>
  </div>;
}
