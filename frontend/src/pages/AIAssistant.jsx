import { useCallback, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { MessageSquarePlus, Send, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Empty, ErrorBox, Field, PageHead, Spinner, useConfirm, useErrorText, useToast } from '../ui.jsx';

const TASKS = [['DRAFT_TEACHING_PLAN', 'Soạn giáo án'], ['DRAFT_ASSIGNMENT', 'Soạn bài tập'], ['SUMMARIZE_CLASS', 'Phân tích lớp'], ['EXPLAIN_GRADEBOOK', 'Giải thích điểm']];

export default function AIAssistant() {
  const [threads, setThreads] = useState([]), [selected, setSelected] = useState(null), [thread, setThread] = useState(null), [prompt, setPrompt] = useState(''), [task, setTask] = useState(TASKS[0][0]), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const toast = useToast(), errorText = useErrorText(), confirm = useConfirm();
  const loadThreads = useCallback(async () => { try { const rows = await api.get('/v1/assistant/threads'); setThreads(rows); setSelected(v => v || rows[0]?.id || null); } catch (e) { setError(e); } }, []);
  const loadThread = useCallback(async () => { if (!selected) return setThread(null); try { setThread(await api.get(`/v1/assistant/threads/${selected}`)); } catch (e) { setError(e); } }, [selected]);
  useEffect(() => { loadThreads(); }, [loadThreads]);
  useEffect(() => { loadThread(); }, [loadThread]);
  useEffect(() => { if (!busy) return; const id = setInterval(loadThread, 1500); return () => clearInterval(id); }, [busy, loadThread]);
  useEffect(() => { if (!busy) return; const last = thread?.messages?.at(-1); if (last?.role === 'ASSISTANT' || last?.job_status === 'FAILED') setBusy(false); }, [busy, thread]);
  const create = async () => { try { const x = await api.post('/v1/assistant/threads', { title: `Trao đổi ${new Date().toLocaleString('vi-VN')}` }); setThreads(v => [x, ...v]); setSelected(x.id); } catch (e) { toast.error(errorText(e)); } };
  const remove = async () => { if (!selected || !await confirm({ title: 'Xóa hội thoại', message: 'Hội thoại và bản nháp liên quan sẽ bị xóa.', danger: true })) return; try { await api.del(`/v1/assistant/threads/${selected}`); const next = threads.filter(x => x.id !== selected); setThreads(next); setSelected(next[0]?.id || null); } catch (e) { toast.error(errorText(e)); } };
  const send = async () => { const content = prompt.trim(); if (!content || busy) return; try { let id = selected; if (!id) { const x = await api.post('/v1/assistant/threads', { title: content.slice(0, 80) }); id = x.id; setThreads(v => [x, ...v]); setSelected(id); } setPrompt(''); setBusy(true); await api.post(`/v1/assistant/threads/${id}/messages`, { content, task, context: {} }); setTimeout(loadThread, 100); } catch (e) { setBusy(false); toast.error(errorText(e)); } };
  return <div className="stack"><PageHead title={<span className="row"><Sparkles /> Trợ lý AI</span>} sub="AI chỉ tạo đề xuất; mọi thay đổi dữ liệu đều cần giáo viên xác nhận." actions={<button className="btn btn-primary" onClick={create}><MessageSquarePlus size={16} /> Hội thoại mới</button>} />
    {error && <ErrorBox error={error} onRetry={loadThreads} />}
    <div className="grid-2" style={{ gridTemplateColumns: '260px minmax(0,1fr)', alignItems: 'start' }}><aside className="card stack-sm">{threads.length ? threads.map(x => <button key={x.id} className={`btn btn-block ${selected === x.id ? 'btn-primary' : ''}`} onClick={() => setSelected(x.id)}>{x.title}</button>) : <Empty title="Chưa có hội thoại" />}</aside>
      <section className="stack"><div className="card stack" style={{ minHeight: 360 }}><div className="row between"><b>{thread?.title || 'Hội thoại mới'}</b>{selected && <button className="btn btn-ghost btn-sm" onClick={remove}><Trash2 size={15} /> Xóa</button>}</div>
        {!thread?.messages?.length && <Empty title="Nhập yêu cầu đầu tiên" />}{thread?.messages?.map(m => <div key={m.id} className="stack-sm" style={{ alignSelf: m.role === 'USER' ? 'flex-end' : 'stretch', maxWidth: '90%', background: m.role === 'USER' ? 'var(--primary-soft)' : 'var(--surface-2)', padding: 12, borderRadius: 12 }}><div className="xs muted">{m.role === 'USER' ? 'Bạn' : 'Trợ lý AI'}</div><div className="markdown"><ReactMarkdown>{m.content}</ReactMarkdown></div></div>)}
        {thread?.artifacts?.map(a => <Artifact key={a.id} artifact={a} reload={loadThread} />)}{busy && <div className="row small muted"><Spinner small /> Đang xử lý trong hàng đợi…</div>}</div>
        <div className="card stack-sm"><select className="select" value={task} onChange={e => setTask(e.target.value)}>{TASKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><div className="row"><textarea className="textarea grow" value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Mô tả yêu cầu…" /><button className="btn btn-primary btn-icon" disabled={busy || !prompt.trim()} onClick={send}><Send size={18} /></button></div></div>
      </section></div></div>;
}

function Artifact({ artifact, reload }) {
  const [payload, setPayload] = useState(JSON.stringify(artifact.payload, null, 2)), [request, setRequest] = useState(null);
  const toast = useToast(), errorText = useErrorText();
  const save = async () => { try { const next = await api.patch(`/v1/assistant/artifacts/${artifact.id}`, { payload: JSON.parse(payload), expectedHash: artifact.payload_hash }); setPayload(JSON.stringify(next.payload, null, 2)); toast.success('Đã lưu bản nháp.'); reload(); } catch (e) { toast.error(e instanceof SyntaxError ? 'JSON không hợp lệ.' : errorText(e)); } };
  const prepare = async () => { try { const action = artifact.kind === 'TEACHING_PLAN_DRAFT' ? 'CREATE_TEACHING_PLAN_DRAFT' : 'CREATE_ASSIGNMENT_DRAFT'; setRequest(await api.post(`/v1/assistant/artifacts/${artifact.id}/actions`, { action })); } catch (e) { toast.error(errorText(e)); } };
  const decide = async approved => { try { if (approved) await api.post(`/v1/assistant/actions/${request.id}/confirm`, { previewHash: request.previewHash }); else await api.post(`/v1/assistant/actions/${request.id}/reject`); toast.success(approved ? 'Đã tạo bản nháp chính thức.' : 'Đã hủy đề xuất.'); setRequest(null); reload(); } catch (e) { toast.error(errorText(e)); } };
  return <div className="ai-box stack"><b>Bản nháp AI · {artifact.kind}</b><Field label="Nội dung có thể chỉnh sửa"><textarea className="textarea" rows={10} value={payload} onChange={e => setPayload(e.target.value)} /></Field><div className="row"><AsyncButton className="btn btn-soft" onClick={save}>Lưu chỉnh sửa</AsyncButton>{!request ? <AsyncButton className="btn btn-primary" onClick={prepare}>Chuẩn bị tạo dữ liệu</AsyncButton> : <><AsyncButton className="btn btn-primary" onClick={() => decide(true)}>Xác nhận tạo</AsyncButton><AsyncButton className="btn btn-danger" onClick={() => decide(false)}>Từ chối</AsyncButton></>}</div>{request && <div className="small muted">Đã khóa theo mã xem trước {request.previewHash.slice(0, 12)}…; nếu nội dung thay đổi, xác nhận sẽ bị từ chối.</div>}</div>;
}
