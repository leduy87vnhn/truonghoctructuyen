import { useState } from 'react';
import { Building2, Plus, Search, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Badge, Empty, ErrorBox, Field, Modal, PageHead, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';

const LEVELS = [
  ['PRESCHOOL','Mầm non'],['PRIMARY','Tiểu học'],['LOWER_SECONDARY','THCS'],['UPPER_SECONDARY','THPT'],
  ['VOCATIONAL','Giáo dục nghề nghiệp'],['HIGHER_EDUCATION','Đại học/Cao đẳng'],['OTHER','Khác'],
];
const statusTone = { VERIFIED:'green', PENDING_VERIFICATION:'orange', REJECTED:'red', SUSPENDED:'red' };

export default function Schools() {
  const [q,setQ]=useState(''); const [search,setSearch]=useState(''); const [form,setForm]=useState(null); const [verify,setVerify]=useState(null);
  const list=useApi(`/schools${search ? `?q=${encodeURIComponent(search)}` : ''}`,[search]); const toast=useToast(); const errText=useErrorText();
  const create=async()=>{ try { await api.post('/schools',form); toast.success('Đã tạo hồ sơ trường chưa xác thực'); setForm(null); list.reload(); } catch(e){ toast.error(errText(e)); } };
  const requestVerification=async()=>{ try { const r=await api.post(`/schools/${verify.id}/verification-requests`,{claimedPosition:verify.position}); await api.post(`/schools/verification-requests/${r.id}/submit`); toast.success('Đã gửi yêu cầu xác thực'); setVerify(null); list.reload(); } catch(e){ toast.error(errText(e)); } };
  return <div className="stack">
    <PageHead title="Danh mục trường học" sub="Tra cứu trường dùng chung hoặc tạo hồ sơ trường chưa xác thực."
      actions={<button className="btn btn-primary" onClick={()=>setForm({name:'',phone:'',address:'',levels:['PRIMARY'],website:'',officialCode:''})}><Plus size={18}/> Tạo trường</button>}/>
    <form className="row" onSubmit={e=>{e.preventDefault();setSearch(q.trim());}}><input className="input grow" value={q} onChange={e=>setQ(e.target.value)} placeholder="Tên, địa chỉ hoặc số điện thoại trường"/><button className="btn"><Search size={17}/> Tìm</button></form>
    {list.loading?<Spinner/>:list.error?<ErrorBox error={list.error} onRetry={list.reload}/>:!list.data?.length?<Empty icon={Building2} title="Không tìm thấy trường" desc="Hãy kiểm tra từ khóa hoặc tạo hồ sơ mới."/>:
      <div className="grid-cards">{list.data.map(s=><div className="card stack-sm" key={s.id}><div className="row between"><div className="row"><Building2 size={20}/><b>{s.name}</b></div><Badge tone={statusTone[s.status]||'gray'}>{s.status}</Badge></div><div className="small muted">{s.address}</div><div className="small">{s.phone} · {(s.levels||[]).map(x=>LEVELS.find(l=>l[0]===x)?.[1]||x).join(', ')}</div>{!['VERIFIED','PENDING_VERIFICATION'].includes(s.status)&&<button className="btn btn-sm" onClick={()=>setVerify({...s,position:'PRINCIPAL'})}><ShieldCheck size={16}/> Yêu cầu xác thực</button>}</div>)}</div>}
    <Modal open={!!form} onClose={()=>setForm(null)} title="Tạo hồ sơ trường">{form&&<div className="stack">
      <Field label="Tên trường *"><input className="input" value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
      <Field label="Địa chỉ *"><textarea className="textarea" value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></Field>
      <Field label="Số điện thoại trường *"><input className="input" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
      <Field label="Cấp học *"><div className="row-wrap">{LEVELS.map(([v,l])=><label className="chip" key={v}><input type="checkbox" checked={form.levels.includes(v)} onChange={e=>setForm({...form,levels:e.target.checked?[...form.levels,v]:form.levels.filter(x=>x!==v)})}/>{l}</label>)}</div></Field>
      <div className="grid-2"><Field label="Website"><input className="input" value={form.website} onChange={e=>setForm({...form,website:e.target.value})}/></Field><Field label="Mã trường"><input className="input" value={form.officialCode} onChange={e=>setForm({...form,officialCode:e.target.value})}/></Field></div>
      <div className="modal-foot"><button className="btn" onClick={()=>setForm(null)}>Hủy</button><AsyncButton className="btn btn-primary" onClick={create} disabled={!form.name.trim()||!form.address.trim()||!form.phone.trim()||!form.levels.length}>Tạo trường</AsyncButton></div>
    </div>}</Modal>
    <Modal open={!!verify} onClose={()=>setVerify(null)} title="Yêu cầu xác thực trường">{verify&&<div className="stack"><p className="small">Bạn đang khai báo thẩm quyền tại <b>{verify.name}</b>. Khai báo này chưa cấp quyền cho đến khi Dev Admin duyệt độc lập.</p><Field label="Chức vụ"><select className="select" value={verify.position} onChange={e=>setVerify({...verify,position:e.target.value})}><option value="PRINCIPAL">Hiệu trưởng</option><option value="VICE_PRINCIPAL">Hiệu phó</option></select></Field><div className="form-error">Bản nền hiện ghi nhận yêu cầu; chức năng tải chứng cứ riêng tư sẽ được nối với kho tệp bảo mật trước production.</div><div className="modal-foot"><button className="btn" onClick={()=>setVerify(null)}>Hủy</button><AsyncButton className="btn btn-primary" onClick={requestVerification}>Gửi yêu cầu</AsyncButton></div></div>}</Modal>
  </div>;
}
