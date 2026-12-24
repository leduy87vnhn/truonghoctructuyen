import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { AsyncButton, ErrorBox, Field, Modal, Spinner, useErrorText, useToast } from '../ui.jsx';
import { NameSuggestInput } from '../NameSuggestInput.jsx';
import LearnerAssignment from './student/LearnerAssignment.jsx';

const keyFor = (token, id) => `tw.public-assignment.${token}.${id}`;

export default function PublicAssignment() {
  const { token } = useParams();
  const [meta, setMeta] = useState(null), [error, setError] = useState(null), [detail, setDetail] = useState(null), [identity, setIdentity] = useState({ studentId: '', name: '' }), [accessToken, setAccessToken] = useState(null);
  const toast = useToast(), errText = useErrorText();
  const loadMeta = async () => { try { setError(null); const m = await api.get(`/public-assignments/${token}`); setMeta(m); const mapped = m.mappedStudents || []; if (mapped.length === 1) await choose({ studentId: mapped[0].id }, m); } catch (e) { setError(e); } };
  useEffect(() => { loadMeta(); }, [token]);
  const choose = async (value = identity, currentMeta = meta) => {
    try {
      const studentId = value.studentId || undefined;
      const previous = studentId ? localStorage.getItem(keyFor(token, studentId)) : null;
      const r = await api.post(`/public-assignments/${token}/identity`, { studentId, name: studentId ? undefined : value.name, accessToken: previous || undefined });
      if (r.matchedExisting && !studentId) toast.info(`Đã tự tính vào hồ sơ có sẵn: ${r.detail?.student_name || ''}`.trim());
      setAccessToken(r.accessToken || null); setDetail(r.detail);
      if (r.accessToken) localStorage.setItem(keyFor(token, r.submissionId), r.accessToken);
      if (studentId && r.accessToken) localStorage.setItem(keyFor(token, studentId), r.accessToken);
    } catch (e) { toast.error(e.code === 'SUBMISSION_LOGIN_REQUIRED' ? 'Bài của học sinh này đã được khóa. Hãy đăng nhập đúng tài khoản để nộp lại.' : errText(e)); }
  };
  const item = useMemo(() => { const refresh = async () => { if (!detail) return; const q = accessToken ? `?accessToken=${encodeURIComponent(accessToken)}` : ''; setDetail(await api.get(`/public-assignments/${token}/submissions/${detail.submission_id}${q}`)); }; return { data: detail, loading: !detail, error: null, reload: refresh, reloadQuiet: refresh }; }, [detail, accessToken, token]);
  if (error) return <div className="auth-page"><div className="auth-card"><ErrorBox error={error} onRetry={loadMeta} /></div></div>;
  if (!meta) return <div className="auth-page"><Spinner /></div>;
  if (detail) return <LearnerAssignment item={item} back="/" who={detail.student_name} allowResubmit submitUrl={`/public-assignments/${token}/submissions/${detail.submission_id}/submit`} uploadUrl={`/public-assignments/${token}/submissions/${detail.submission_id}/files`} submitExtra={{ accessToken }} />;
  return <div className="auth-page"><div className="auth-card stack"><h1>{meta.assignment.title}</h1><p className="muted">Lớp {meta.assignment.class_name}</p>{meta.assignment.status === 'CLOSED' ? <div className="form-error">Giáo viên đã chốt điểm bài này nên không thể nộp bài nữa.</div> : meta.pastDue ? <div className="form-error">Bài tập đã quá hạn. Chỉ giáo viên mới có thể nộp bài.</div> : <><Field label="Chọn học sinh trong lớp"><select className="select" value={identity.studentId} onChange={(e) => setIdentity({ studentId: e.target.value, name: '' })}><option value="">— Chọn học sinh —</option>{meta.students.map((s) => <option key={s.id} value={s.id}>{s.full_name}{s.is_guest ? ' (dự thính)' : ''}</option>)}</select></Field><div className="center muted small">hoặc</div><Field label="Tên học sinh dự thính" hint="Gõ vài ký tự để tìm học sinh có sẵn trong lớp — chọn gợi ý thay vì gõ tên mới để tránh tạo hồ sơ trùng tên."><NameSuggestInput value={identity.name} onChange={(v) => setIdentity({ studentId: '', name: v })} onPick={(x) => setIdentity({ studentId: x.id, name: x.full_name })} placeholder="Nhập họ tên học sinh" fetchSuggestions={(q) => api.get(`/public-assignments/${token}/students/suggest?q=${encodeURIComponent(q)}`)} /></Field><AsyncButton className="btn btn-primary btn-block" disabled={!identity.studentId && identity.name.trim().length < 2} onClick={() => choose()}>Tiếp tục làm / nộp bài</AsyncButton></>}<p className="small center">Muốn lưu lịch sử trên tài khoản? <Link to={`/register?next=${encodeURIComponent(`/do-bai/${token}`)}`}>Đăng ký tài khoản</Link></p></div></div>;
}
