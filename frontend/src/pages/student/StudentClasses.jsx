import { useState } from 'react';
import { LogIn, UserCheck, Users } from 'lucide-react';
import { api } from '../../api.js';
import { AsyncButton, Empty, ErrorBox, Field, PageHead, Spinner, useApi, useErrorText, useToast } from '../../ui.jsx';

const JOIN_ERRORS = {
  CLASS_CODE_INVALID: 'Mã lớp không đúng hoặc lớp đã đóng.',
  STUDENT_CODE_INVALID: 'Mã học sinh không có trong lớp hoặc đã được tài khoản khác dùng. Hỏi lại giáo viên.',
};

/** Lời mời của giáo viên gán tài khoản này vào hồ sơ học sinh của lớp — học sinh xác nhận. */
function LinkRequests({ onChanged }) {
  const list = useApi('/v1/portal/link-requests');
  const toast = useToast();
  const errText = useErrorText();
  if (!list.data?.length) return null;
  const decide = async (id, decision) => {
    try {
      await api.post(`/v1/portal/link-requests/${id}/decision`, { decision });
      toast.success(decision === 'accept' ? 'Đã xác nhận. Em đã vào lớp.' : 'Đã từ chối lời mời.');
      list.reload(); onChanged();
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div className="card stack-sm" style={{ borderColor: 'var(--primary)' }}>
      <b className="row"><UserCheck size={18} /> Lời mời vào lớp</b>
      {list.data.map((x) => (
        <div className="card-flat stack-sm" key={x.id}>
          <div className="small">Giáo viên <b>{x.teacher_name || ''}</b> ({x.workspace_name}) muốn gán tài khoản của em vào hồ sơ học sinh <b>{x.student_name}</b>{x.student_code ? ` (${x.student_code})` : ''}{x.classes ? <> — lớp <b>{x.classes}</b></> : null}.</div>
          <div className="xs muted">Chỉ đồng ý nếu đúng là em. Sau khi đồng ý, em sẽ nhận bài tập, điểm và thông báo của lớp.</div>
          <div className="row-wrap">
            <AsyncButton className="btn btn-primary btn-sm" onClick={() => decide(x.id, 'accept')}>Đồng ý</AsyncButton>
            <AsyncButton className="btn btn-sm" onClick={() => decide(x.id, 'reject')}>Không phải em</AsyncButton>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function StudentClasses() {
  const classes = useApi('/v1/portal/classes');
  const [f, setF] = useState({ code: '', studentCode: '' });
  const toast = useToast();
  const errText = useErrorText();
  const join = async () => {
    try {
      const r = await api.post('/student/join', { code: f.code.trim(), studentCode: f.studentCode.trim() || null });
      toast.success(`Đã vào lớp ${r.class_name}${r.student_code ? ` (mã HS ${r.student_code})` : ''}.`);
      setF({ code: '', studentCode: '' });
      classes.reload();
    } catch (e) { toast.error(JOIN_ERRORS[e.code] || errText(e)); }
  };
  return (
    <div className="stack">
      <PageHead title="Lớp của tôi" />
      <LinkRequests onChanged={classes.reload} />
      <div className="card stack-sm">
        <b className="row"><LogIn size={18} /> Vào lớp bằng mã lớp</b>
        <div className="grid-2">
          <Field label="Mã lớp" required><input className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="VD: AB12CD" /></Field>
          <Field label="Mã học sinh" hint="Nếu giáo viên đã có tên em trong danh sách lớp, nhập mã học sinh giáo viên cấp để nhận đúng hồ sơ."><input className="input" value={f.studentCode} onChange={(e) => setF({ ...f, studentCode: e.target.value })} placeholder="VD: HS012" /></Field>
        </div>
        <AsyncButton className="btn btn-primary" onClick={join} disabled={f.code.trim().length < 4}>Vào lớp</AsyncButton>
      </div>
      {classes.loading ? <Spinner /> : classes.error ? <ErrorBox error={classes.error} onRetry={classes.reload} /> : !classes.data?.length ? <Empty icon={Users} title="Chưa tham gia lớp" /> : (
        <div className="grid-cards">{classes.data.map((x) => (
          <div className="card" key={x.id}><b>{x.name}</b><div className="small muted">{x.subject ? `${x.subject} · ` : ''}{x.workspace_name}</div><div className="xs muted">Mã học sinh: {x.student_code}{x.teachers ? ` · GV: ${x.teachers}` : ''}</div></div>
        ))}</div>
      )}
    </div>
  );
}
