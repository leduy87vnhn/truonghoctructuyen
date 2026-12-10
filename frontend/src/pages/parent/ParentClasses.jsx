import { useState } from 'react';
import { Check, KeyRound, Link2, LogIn, Users, X } from 'lucide-react';
import { api } from '../../api.js';
import { AsyncButton, Badge, Empty, ErrorBox, Field, PageHead, Spinner, useApi, useErrorText, useToast } from '../../ui.jsx';
import { ChildSelect, useChild } from './ParentHome.jsx';

const JOIN_ERRORS = { CLASS_CODE_INVALID: 'Mã lớp không đúng hoặc lớp đã đóng.', STUDENT_CODE_INVALID: 'Không có học sinh mang mã này trong lớp. Hỏi giáo viên mã học sinh của con.' };

/** Phụ huynh vào lớp bằng mã lớp + mã học sinh của con; xác nhận liên kết giáo viên gửi; nhập mã mời. */
export function ParentJoinCard({ onDone }) {
  const [f, setF] = useState({ code: '', studentCode: '', relationship: 'Mẹ' });
  const [token, setToken] = useState('');
  const links = useApi('/parent/link-requests');
  const joins = useApi('/parent/join-requests');
  const toast = useToast();
  const errText = useErrorText();
  const join = async () => {
    try {
      const r = await api.post('/parent/join', f);
      toast.success(r.status === 'ACTIVE' ? `Đã liên kết với ${r.student_name}.` : `Đã gửi yêu cầu làm phụ huynh của ${r.student_name} (lớp ${r.class_name}). Chờ giáo viên duyệt.`);
      setF({ code: '', studentCode: '', relationship: f.relationship });
      joins.reload(); onDone?.();
    } catch (e) { toast.error(JOIN_ERRORS[e.code] || errText(e)); }
  };
  const decide = async (x, decision) => {
    try { await api.post(`/parent/link-requests/${x.id}/decision`, { decision }); toast.success(decision === 'accept' ? 'Đã liên kết tài khoản.' : 'Đã từ chối.'); links.reload(); onDone?.(); }
    catch (e) { toast.error(errText(e)); }
  };
  const useInvite = async () => {
    try {
      const r = await api.post('/parent/link-invitations', { token: token.trim() });
      toast.success(r.status === 'APPROVED' ? 'Đã liên kết tài khoản.' : 'Đã gửi yêu cầu, chờ giáo viên duyệt.');
      setToken(''); onDone?.();
    } catch (e) { toast.error(e.code === 'INVITATION_INVALID' ? 'Mã mời không đúng hoặc đã hết hạn.' : errText(e)); }
  };
  return (
    <div className="stack">
      {links.data?.length > 0 && (
        <div className="card stack-sm" style={{ borderLeft: '4px solid var(--primary)' }}>
          <b className="row"><Link2 size={18} /> Giáo viên đề nghị liên kết tài khoản</b>
          {links.data.map((x) => (
            <div className="list-item" key={x.id}>
              <div className="grow">
                <div className="bold">Hồ sơ phụ huynh "{x.guardian_name}"</div>
                <div className="small muted">Con: {x.children || '—'} · {x.teacher_name ? `GV ${x.teacher_name} · ` : ''}{x.workspace_name}</div>
              </div>
              <AsyncButton className="btn btn-primary btn-sm" onClick={() => decide(x, 'accept')}><Check size={15} /> Xác nhận</AsyncButton>
              <AsyncButton className="btn btn-sm" onClick={() => decide(x, 'reject')}><X size={15} /> Không phải tôi</AsyncButton>
            </div>
          ))}
        </div>
      )}
      <div className="card stack-sm">
        <b className="row"><LogIn size={18} /> Vào lớp của con bằng mã lớp</b>
        <div className="grid-3">
          <Field label="Mã lớp" required><input className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="VD: AB12CD" /></Field>
          <Field label="Mã học sinh của con" required><input className="input" value={f.studentCode} onChange={(e) => setF({ ...f, studentCode: e.target.value })} placeholder="VD: HS012" /></Field>
          <Field label="Quan hệ" required>
            <select className="select" value={f.relationship} onChange={(e) => setF({ ...f, relationship: e.target.value })}>{['Mẹ', 'Bố', 'Ông', 'Bà', 'Người giám hộ'].map((x) => <option key={x}>{x}</option>)}</select>
          </Field>
        </div>
        <AsyncButton className="btn btn-primary" onClick={join} disabled={f.code.trim().length < 4 || !f.studentCode.trim()}>Gửi yêu cầu</AsyncButton>
        {joins.data?.length > 0 && <div className="stack-sm">{joins.data.map((x) => (
          <div className="row between small" key={x.id}><span>{x.student_name} ({x.student_code}) · {x.class_names}</span><Badge tone="yellow">Chờ giáo viên duyệt</Badge></div>
        ))}</div>}
      </div>
      <details className="card">
        <summary className="row small" style={{ cursor: 'pointer' }}><KeyRound size={16} /> Tôi có mã mời liên kết từ giáo viên</summary>
        <div className="row" style={{ marginTop: 10 }}>
          <input className="input grow" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Dán mã mời" />
          <AsyncButton className="btn" onClick={useInvite} disabled={token.trim().length < 20}>Liên kết</AsyncButton>
        </div>
      </details>
    </div>
  );
}

export default function ParentClasses() {
  const { children, id, setId } = useChild();
  const classes = useApi(id ? `/parent/children/${id}/classes` : null, [id]);
  return (
    <div className="stack">
      <PageHead title="Lớp của con" />
      <ChildSelect {...{ children, id, setId }} />
      {children.loading || classes.loading ? <Spinner /> : children.error || classes.error ? <ErrorBox error={children.error || classes.error} /> : !classes.data?.length ? (
        children.data?.length ? <Empty icon={Users} title="Chưa tham gia lớp" /> : null
      ) : (
        <div className="grid-cards">{classes.data.map((x) => (
          <div className="card" key={x.id}><b>{x.name}</b><div className="small muted">{x.subject ? `${x.subject} · ` : ''}{x.workspace_name}</div>{x.teachers && <div className="xs muted">GV: {x.teachers}</div>}</div>
        ))}</div>
      )}
      <ParentJoinCard onDone={children.reload} />
    </div>
  );
}
