import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Users } from 'lucide-react';
import { api } from '../api.js';
import { ErrorBox, Field, Spinner } from '../ui.jsx';
import { NameSuggestInput } from '../NameSuggestInput.jsx';

const initial = { guardianName: '', studentName: '', email: '', phone: '', relationship: 'Phụ huynh' };

export default function JoinClass() {
  const { code } = useParams();
  const [cls, setCls] = useState(null);
  const [form, setForm] = useState(initial);
  const [matches, setMatches] = useState(null);
  const [choices, setChoices] = useState({ studentChoice: 'new', guardianChoice: 'new' });
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/class-join/${encodeURIComponent(code)}`).then(setCls).catch(setError); }, [code]);

  const suggestStudents = async (q) => {
    try {
      const r = await api.post('/class-join/suggest', { code, name: q });
      return r.students || [];
    } catch { return []; }
  };

  const preview = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const r = await api.post('/class-join/preview', { code, ...form });
      setMatches(r); setChoices({ studentChoice: r.students[0]?.id || 'new', guardianChoice: 'new' });
    } catch (x) { setError(x); } finally { setBusy(false); }
  };
  const submit = async () => {
    setBusy(true); setError(null);
    try { setDone(await api.post('/class-join/submit', { code, ...form, ...choices })); }
    catch (x) { setError(x); } finally { setBusy(false); }
  };

  if (!cls && !error) return <div className="auth-page"><Spinner /></div>;
  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 600 }}>
        <div className="auth-brand"><div className="logo-mark"><Users size={24} /></div><span>Lớp Học Trực Tuyến</span></div>
        {done ? <div className="stack center-text"><CheckCircle2 size={54} color="var(--success)" /><h1>Đã tham gia lớp</h1><p>Bạn đã liên kết <b>{done.guardianName}</b> với học sinh <b>{done.studentName}</b> trong lớp <b>{done.className}</b>.</p>{!done.linkedAccount && <p className="small muted">Email này chưa có tài khoản. Khi đăng ký bằng đúng email, giáo viên có thể liên kết tài khoản với hồ sơ phụ huynh.</p>}<Link className="btn btn-primary" to="/login">Đến trang đăng nhập</Link></div> : <>
          <h1>Tham gia lớp {cls?.name}</h1>
          <p className="muted">Nhập thông tin phụ huynh và học sinh. Số điện thoại không bắt buộc.</p>
          {!matches ? <form className="stack" onSubmit={preview}>
            <Field label="Tên phụ huynh" required><input className="input" required value={form.guardianName} onChange={e=>setForm({...form,guardianName:e.target.value})} /></Field>
            <Field label="Tên học sinh" required hint="Gõ vài ký tự để tìm học sinh có sẵn trong lớp — chọn gợi ý thay vì gõ tên mới để tránh tạo hồ sơ trùng tên."><NameSuggestInput value={form.studentName} onChange={(v)=>setForm({...form,studentName:v})} onPick={(x)=>setForm({...form,studentName:x.full_name})} fetchSuggestions={(q)=>suggestStudents(q)} /></Field>
            <Field label="Email" required><input className="input" type="email" required value={form.email} onChange={e=>setForm({...form,email:e.target.value})} /></Field>
            <Field label="Số điện thoại" hint="Không bắt buộc"><input className="input" type="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} /></Field>
            <Field label="Quan hệ"><select className="input" value={form.relationship} onChange={e=>setForm({...form,relationship:e.target.value})}><option>Phụ huynh</option><option>Bố</option><option>Mẹ</option><option>Người giám hộ</option></select></Field>
            <ErrorBox error={error} /><button className="btn btn-gradient btn-lg btn-block" disabled={busy}>{busy?<Spinner small/>:'Tiếp tục'}</button>
          </form> : <div className="stack">
            <p className="small">Tên gõ vào sẽ tự khớp học sinh có sẵn trong lớp nếu trùng tên (không phân biệt hoa thường, dấu, khoảng trắng) — chọn gợi ý để chắc chắn đúng người.</p>
            <Field label={`Học sinh: ${form.studentName}`}>
              <select className="input" value={choices.studentChoice} onChange={e=>setChoices({...choices,studentChoice:e.target.value})}>
                <option value="new">Tự khớp theo tên khi gửi{matches.students[0] ? ` — gợi ý khớp nhất: ${matches.students[0].full_name} · ${matches.students[0].student_code}` : ''}</option>{matches.students.map(x=><option key={x.id} value={x.id}>Dùng hồ sơ có sẵn: {x.full_name} · {x.student_code}</option>)}
              </select>
            </Field>
            <Field label={`Phụ huynh: ${form.guardianName}`}>
              <select className="input" value={choices.guardianChoice} onChange={e=>setChoices({...choices,guardianChoice:e.target.value})}>
                <option value="new">Tạo phụ huynh mới (dù trùng tên)</option>{matches.guardians.map(x=><option key={x.id} value={x.id}>Dùng hồ sơ phụ huynh có sẵn: {x.full_name}</option>)}
              </select>
            </Field>
            <ErrorBox error={error} />
            <div className="row between"><button className="btn" onClick={()=>setMatches(null)}>Quay lại</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy?<Spinner small/>:'Xác nhận tham gia'}</button></div>
          </div>}
        </>}
      </div>
    </div>
  );
}
