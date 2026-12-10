import { useMemo, useRef, useState } from 'react';
import { Check, Download, FileSpreadsheet, Link2, Plus, Upload, UsersRound, X } from 'lucide-react';
import { api, download } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { AsyncButton, Badge, Empty, ErrorBox, Field, Modal, Spinner, useApi, useErrorText, useToast } from '../../ui.jsx';

const ERROR_TEXT = {
  GUARDIAN_NAME_REQUIRED: 'Thiếu họ tên phụ huynh',
  STUDENT_NOT_IN_CLASS: 'Không tìm thấy học sinh trong lớp (kiểm tra Mã HS / họ tên)',
  PHONE_INVALID: 'Số điện thoại không hợp lệ',
  EMAIL_INVALID: 'Email không hợp lệ',
};
const SOURCE = { IMPORT: 'Nhập file', MANUAL: 'Thêm tay', JOIN_CODE: 'Vào lớp bằng mã' };

function ImportModal({ cls, open, onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const fileRef = useRef(null);
  const toast = useToast();
  const errText = useErrorText();
  const reset = () => { setFile(null); setPreview(null); };
  const send = async (f, commit) => {
    const fd = new FormData();
    fd.append('file', f);
    if (commit) fd.append('commit', 'true');
    return api.upload(`/classes/${cls.id}/guardians/import`, fd);
  };
  const choose = async (f) => {
    setFile(f);
    try { setPreview(await send(f, false)); } catch (e) { toast.error(errText(e)); setFile(null); }
  };
  const commit = async () => {
    try {
      const r = await send(file, true);
      toast.success(`Đã nhập ${r.linked} phụ huynh (${r.created} hồ sơ mới).`);
      reset();
      onDone();
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <Modal open={open} onClose={() => { reset(); onClose(); }} title="Nhập danh sách phụ huynh" size="lg">
      {!preview ? (
        <div className="stack">
          <p className="small muted">
            Mỗi dòng là một phụ huynh của một học sinh trong lớp. Bắt buộc có <b>Họ tên phụ huynh</b> và <b>Mã HS</b> (hoặc Họ tên học sinh).
            Nên có số điện thoại hoặc email để liên kết với tài khoản phụ huynh sau này. File mẫu đã điền sẵn danh sách học sinh của lớp.
          </p>
          <button className="btn btn-soft" onClick={() => download(`/classes/${cls.id}/guardians-template`, 'mau-danh-sach-phu-huynh.xlsx')}>
            <Download size={18} /> Tải file mẫu (kèm danh sách học sinh)
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" hidden onChange={(e) => { if (e.target.files[0]) choose(e.target.files[0]); e.target.value = ''; }} />
          <button className="btn btn-primary btn-lg" onClick={() => fileRef.current.click()}><Upload size={18} /> Chọn file Excel / CSV</button>
        </div>
      ) : (
        <div className="stack">
          <div className="row between">
            <b>Xem trước {preview.total} dòng</b>
            <Badge tone={preview.invalid ? 'red' : 'green'}>{preview.invalid ? `${preview.invalid} dòng lỗi` : 'Hợp lệ'}</Badge>
          </div>
          <div className="table-wrap" style={{ maxHeight: 380, overflow: 'auto' }}>
            <table className="table">
              <thead><tr><th>#</th><th>Học sinh</th><th>Phụ huynh</th><th>Quan hệ</th><th>Liên hệ</th><th /></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.rowNo}>
                    <td>{r.rowNo}</td>
                    <td>{r.matchedStudent || r.student_name || '—'} <span className="xs muted">{r.student_code}</span></td>
                    <td>{r.guardian_name || '—'}</td>
                    <td>{r.relationship}</td>
                    <td className="small">{[r.phone, r.email].filter(Boolean).join(' · ') || '—'}</td>
                    <td>{r.errors.length ? <span className="xs" style={{ color: 'var(--red)' }}>{r.errors.map((e) => ERROR_TEXT[e] || e).join('; ')}</span> : <Check size={16} color="var(--green)" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="modal-foot">
            <button className="btn" onClick={reset}>Chọn file khác</button>
            <AsyncButton className="btn btn-primary" onClick={commit} disabled={preview.invalid > 0}>Xác nhận nhập và gán với học sinh</AsyncButton>
          </div>
        </div>
      )}
    </Modal>
  );
}

function GuardianForm({ cls, students, open, onClose, onSaved }) {
  const [f, setF] = useState({ studentId: '', fullName: '', relationship: 'Mẹ', phone: '', email: '' });
  const toast = useToast();
  const errText = useErrorText();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      await api.post(`/classes/${cls.id}/guardians`, { ...f, phone: f.phone || null, email: f.email || null });
      toast.success('Đã thêm phụ huynh.');
      setF({ studentId: '', fullName: '', relationship: 'Mẹ', phone: '', email: '' });
      onSaved();
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Thêm phụ huynh">
      <div className="stack">
        <Field label="Học sinh" required>
          <select className="select" value={f.studentId} onChange={set('studentId')}>
            <option value="">— Chọn học sinh —</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} · {s.student_code}</option>)}
          </select>
        </Field>
        <Field label="Họ tên phụ huynh" required><input className="input" value={f.fullName} onChange={set('fullName')} /></Field>
        <Field label="Quan hệ" required>
          <select className="select" value={f.relationship} onChange={set('relationship')}>
            {['Mẹ', 'Bố', 'Ông', 'Bà', 'Người giám hộ'].map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
        <div className="grid-2">
          <Field label="Số điện thoại"><input className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>Hủy</button>
        <AsyncButton className="btn btn-primary" onClick={save} disabled={!f.studentId || !f.fullName.trim()}>Lưu</AsyncButton>
      </div>
    </Modal>
  );
}

function LinkAccountModal({ cls, relation, onClose, onDone }) {
  const [contact, setContact] = useState('');
  const toast = useToast();
  const errText = useErrorText();
  const send = async () => {
    try {
      const r = await api.post(`/classes/${cls.id}/guardians/${relation.id}/link-account`, { contact });
      toast.success(`Đã gửi yêu cầu liên kết tới ${r.account.full_name}. Phụ huynh cần xác nhận.`);
      setContact('');
      onDone();
    } catch (e) {
      toast.error(e.code === 'PARENT_ACCOUNT_NOT_FOUND' ? 'Không có tài khoản phụ huynh nào dùng email / SĐT này.' : errText(e));
    }
  };
  return (
    <Modal open={!!relation} onClose={onClose} title="Liên kết với tài khoản phụ huynh">
      {relation && (
        <div className="stack">
          <p className="small">
            Hồ sơ <b>{relation.guardian_name}</b> (phụ huynh của {relation.student_name}). Nhập email hoặc số điện thoại mà phụ huynh đã dùng để đăng ký tài khoản.
            Phụ huynh sẽ nhận thông báo và xác nhận thì liên kết mới có hiệu lực.
          </p>
          <Field label="Email hoặc số điện thoại tài khoản" required>
            <input className="input" value={contact} onChange={(e) => setContact(e.target.value)} placeholder={relation.email || relation.phone || ''} />
          </Field>
          <div className="modal-foot">
            <button className="btn" onClick={onClose}>Hủy</button>
            <AsyncButton className="btn btn-primary" onClick={send} disabled={contact.trim().length < 3}><Link2 size={16} /> Gửi yêu cầu liên kết</AsyncButton>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function ClassGuardians({ cls }) {
  const { can } = useAuth();
  const list = useApi(`/classes/${cls.id}/guardians`);
  const students = useApi(`/classes/${cls.id}/students`);
  const [importOpen, setImportOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [linking, setLinking] = useState(null);
  const [q, setQ] = useState('');
  const toast = useToast();
  const errText = useErrorText();
  const canEdit = cls.can_manage && can('student.manage');
  const rows = list.data || [];
  const pending = rows.filter((x) => x.status === 'PENDING');
  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    return rows.filter((x) => x.status === 'ACTIVE' && (!k || `${x.student_name} ${x.student_code} ${x.guardian_name} ${x.phone || ''} ${x.email || ''}`.toLowerCase().includes(k)));
  }, [rows, q]);
  const withoutGuardian = (students.data || []).filter((s) => !rows.some((r) => r.student_id === s.id && r.status === 'ACTIVE')).length;
  const decide = async (rel, decision) => {
    try { await api.post(`/classes/${cls.id}/guardians/${rel.id}/decision`, { decision }); toast.success(decision === 'approve' ? 'Đã duyệt.' : 'Đã từ chối.'); list.reload(); }
    catch (e) { toast.error(errText(e)); }
  };

  return (
    <div className="stack">
      {canEdit && (
        <div className="row-wrap">
          <button className="btn btn-primary" onClick={() => setFormOpen(true)}><Plus size={18} /> Thêm phụ huynh</button>
          <button className="btn" onClick={() => setImportOpen(true)}><FileSpreadsheet size={18} /> Nhập từ Excel</button>
        </div>
      )}
      {pending.length > 0 && (
        <div className="card stack-sm">
          <b>Yêu cầu chờ duyệt ({pending.length})</b>
          {pending.map((x) => (
            <div className="list-item" key={x.id}>
              <div className="grow">
                <div className="bold">{x.account_name || x.guardian_name} → {x.student_name} <span className="xs muted">{x.student_code}</span></div>
                <div className="xs muted">{x.relationship} · {SOURCE[x.source] || x.source}</div>
              </div>
              {canEdit && <>
                <AsyncButton className="btn btn-primary btn-sm" onClick={() => decide(x, 'approve')}><Check size={15} /> Duyệt</AsyncButton>
                <AsyncButton className="btn btn-danger btn-sm" onClick={() => decide(x, 'reject')}><X size={15} /> Từ chối</AsyncButton>
              </>}
            </div>
          ))}
        </div>
      )}
      <div className="row between">
        <input className="input" style={{ maxWidth: 320 }} placeholder="Tìm học sinh, phụ huynh, SĐT…" value={q} onChange={(e) => setQ(e.target.value)} />
        {students.data && <span className="small muted">{withoutGuardian > 0 ? `${withoutGuardian} học sinh chưa có phụ huynh` : 'Mọi học sinh đã có phụ huynh'}</span>}
      </div>
      {list.loading ? <Spinner /> : list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : !filtered.length ? (
        <Empty icon={UsersRound} title="Chưa có phụ huynh" desc="Nhập danh sách từ Excel hoặc thêm tay. Phụ huynh cũng có thể tự vào lớp bằng mã lớp và mã học sinh của con." />
      ) : (
        <div className="card list" style={{ padding: '4px 12px' }}>
          {filtered.map((x) => (
            <div className="list-item" key={x.id}>
              <div className="grow">
                <div className="bold">{x.guardian_name} <span className="small muted">({x.relationship})</span></div>
                <div className="small muted">Học sinh: {x.student_name} · {x.student_code}</div>
                <div className="xs muted">{[x.phone, x.email].filter(Boolean).join(' · ') || 'Chưa có liên hệ'} · {SOURCE[x.source] || x.source}</div>
              </div>
              {x.has_account ? <Badge tone="green">Có tài khoản</Badge> : x.pending_link_id ? <Badge tone="yellow">Chờ phụ huynh xác nhận</Badge> : canEdit && (
                <button className="btn btn-sm" onClick={() => setLinking(x)}><Link2 size={14} /> Liên kết tài khoản</button>
              )}
            </div>
          ))}
        </div>
      )}
      <ImportModal cls={cls} open={importOpen} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); list.reload(); }} />
      <GuardianForm cls={cls} students={students.data || []} open={formOpen} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); list.reload(); }} />
      <LinkAccountModal cls={cls} relation={linking} onClose={() => setLinking(null)} onDone={() => { setLinking(null); list.reload(); }} />
    </div>
  );
}
