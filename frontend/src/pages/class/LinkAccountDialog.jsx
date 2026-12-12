import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { api } from '../../api.js';
import { AsyncButton, Field, Modal, useErrorText, useToast } from '../../ui.jsx';

const RELATIONSHIPS = ['Bố', 'Mẹ', 'Ông', 'Bà', 'Anh/Chị', 'Người giám hộ', 'Phụ huynh'];

/**
 * Gán tài khoản thật (tìm CHÍNH XÁC theo email / SĐT) vào hồ sơ của lớp:
 *  - mode 'student': hồ sơ học sinh ← tài khoản học sinh
 *  - mode 'guardian': phụ huynh của học sinh ← tài khoản phụ huynh; gán vào phụ huynh đã có tên, hoặc thêm phụ huynh mới.
 * Chủ tài khoản phải xác nhận thì liên kết mới có hiệu lực.
 */
export default function LinkAccountDialog({ cls, target, onClose, onDone }) {
  const { mode, student, guardians = [] } = target || {};
  const free = guardians.filter((g) => g.status === 'ACTIVE' && !g.has_account && !g.pending_link_id);
  const [f, setF] = useState({ contact: '', relationId: '', relationship: 'Mẹ', guardianName: '' });
  const toast = useToast();
  const errText = useErrorText();
  useEffect(() => { setF({ contact: '', relationId: free[0]?.id || '', relationship: 'Mẹ', guardianName: '' }); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    try {
      let r;
      if (mode === 'student') r = await api.post(`/classes/${cls.id}/students/${student.id}/link-account`, { contact: f.contact });
      else if (f.relationId) r = await api.post(`/classes/${cls.id}/guardians/${f.relationId}/link-account`, { contact: f.contact });
      else r = await api.post(`/classes/${cls.id}/students/${student.id}/guardians/link-account`, { contact: f.contact, relationship: f.relationship, guardianName: f.guardianName || null });
      toast.success(`Đã gửi lời mời tới ${r.account.full_name}. ${mode === 'student' ? 'Học sinh' : 'Phụ huynh'} cần xác nhận thì liên kết mới có hiệu lực.`);
      onDone();
    } catch (e) { toast.error(errText(e)); }
  };

  const isStudent = mode === 'student';
  return (
    <Modal open={!!target} onClose={onClose} title={isStudent ? 'Gán tài khoản học sinh' : 'Gán tài khoản phụ huynh'}>
      {target && (
        <div className="stack">
          <p className="small">
            {isStudent
              ? <>Hồ sơ học sinh <b>{student.full_name}</b>{student.student_code ? ` (${student.student_code})` : ''}. Nhập <b>chính xác</b> email hoặc số điện thoại mà học sinh dùng để đăng nhập. Chỉ <b>tài khoản học sinh</b> mới gán được.</>
              : <>Phụ huynh của <b>{student.full_name}</b>. Nhập <b>chính xác</b> email hoặc số điện thoại mà phụ huynh dùng để đăng nhập. Chỉ <b>tài khoản phụ huynh</b> mới gán được.</>}
            {' '}Chủ tài khoản nhận thông báo và bấm <b>Đồng ý</b> thì mới nhận được bài tập, điểm và thông báo của lớp.
          </p>
          {!isStudent && (
            <Field label="Gán vào">
              <select className="select" value={f.relationId} onChange={(e) => setF({ ...f, relationId: e.target.value })}>
                {free.map((g) => <option key={g.id} value={g.id}>Phụ huynh đã có: {g.guardian_name}{g.relationship ? ` (${g.relationship})` : ''}</option>)}
                <option value="">+ Thêm phụ huynh mới cho học sinh</option>
              </select>
            </Field>
          )}
          {!isStudent && !f.relationId && (
            <div className="grid-2">
              <Field label="Quan hệ với học sinh">
                <select className="select" value={f.relationship} onChange={(e) => setF({ ...f, relationship: e.target.value })}>
                  {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
              <Field label="Tên phụ huynh" hint="Bỏ trống thì dùng tên trong tài khoản."><input className="input" value={f.guardianName} onChange={(e) => setF({ ...f, guardianName: e.target.value })} /></Field>
            </div>
          )}
          <Field label="Email hoặc số điện thoại đăng nhập" required>
            <input className="input" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder="vd: me.an@gmail.com hoặc 0912345678" autoFocus />
          </Field>
          <div className="modal-foot">
            <button className="btn" onClick={onClose}>Huỷ</button>
            <AsyncButton className="btn btn-primary" onClick={send} disabled={f.contact.trim().length < 3}><Link2 size={16} /> Gửi lời mời liên kết</AsyncButton>
          </div>
        </div>
      )}
    </Modal>
  );
}
