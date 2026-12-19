import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { BookOpen, Camera, ExternalLink, FileText, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { api, download } from '../api.js';
import { PageHead, Spinner, useErrorText, useToast } from '../ui.jsx';
import { useAuth } from '../auth.jsx';
import SelfGrade from './SelfGrade.jsx';
import IntroVideoButton from '../components/IntroVideo.jsx';

const SUGGESTIONS = ['Làm thế nào để tạo lớp học?', 'Cách giao bài và xem bài nộp?', 'Làm sao mời học sinh vào lớp?', 'Cách sử dụng phòng chat lớp học?'];

function GuideChat() {
  const [sessionId, setSessionId] = useState(null);
  const [turns, setTurns] = useState([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const errorText = useErrorText();
  const endRef = useRef(null);
  const sessionStartedRef = useRef(false);

  useEffect(() => {
    if (sessionStartedRef.current) return;
    sessionStartedRef.current = true;
    api.post('/web-assistant/sessions', {})
      .then((session) => setSessionId(session.id))
      .catch((e) => {
        sessionStartedRef.current = false;
        toast.error(errorText(e));
      });
  }, [errorText, toast]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, loading]);

  const send = async (event, suggestedQuestion) => {
    event?.preventDefault();
    const text = (suggestedQuestion ?? question).trim();
    if (!text || loading || !sessionId) return;
    setLoading(true);
    try {
      const result = await api.post(`/web-assistant/sessions/${sessionId}/turns`, {
        request_id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, question: text, route_key: '',
      });
      setTurns((current) => [...current, { ...result, question: text, helpful: null }]);
      setQuestion('');
    } catch (e) { toast.error(errorText(e)); } finally { setLoading(false); }
  };

  const feedback = async (id, helpful) => {
    try {
      await api.post(`/web-assistant/turns/${id}/feedback`, { helpful });
      setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, helpful } : turn));
    } catch (e) { toast.error(errorText(e)); }
  };

  return <div className="stack">
    <section className="card stack" style={{ maxWidth: 900, width: '100%', margin: '0 auto', minHeight: 520 }}>
      {!turns.length && <div className="stack" style={{ textAlign: 'center', padding: '28px 12px' }}>
        <Sparkles size={36} style={{ margin: '0 auto' }} /><b>Tôi có thể hướng dẫn sử dụng, tra cứu tài liệu và trả lời các câu hỏi khác</b>
        <div className="muted small">Câu hỏi về cách dùng website được trả lời theo tài liệu hướng dẫn, kèm nguồn tham khảo.</div>
        <div style={{ display: 'flex', justifyContent: 'center' }}><IntroVideoButton variant="card" label="Xem video giới thiệu" sub="Tổng quan các tính năng chính trong 2 phút" /></div>
        <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>{SUGGESTIONS.map((item) => <button key={item} className="btn btn-soft btn-sm" disabled={!sessionId || loading} onClick={(e) => send(e, item)}>{item}</button>)}</div>
      </div>}
      {turns.map((turn) => <div className="stack-sm" key={turn.id}>
        <div style={{ alignSelf: 'flex-end', maxWidth: '80%', background: 'var(--primary-soft)', padding: 12, borderRadius: 12 }}>{turn.question}</div>
        <div style={{ maxWidth: '90%', background: 'var(--surface-2)', padding: 12, borderRadius: 12 }}>
          <div className="markdown"><ReactMarkdown>{String(turn.answer || '')}</ReactMarkdown></div>
          {!!turn.references?.length && <div className="stack-sm" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <b className="small"><FileText size={15} style={{ verticalAlign: 'text-bottom' }} /> Tham khảo trong tài liệu</b>
            {turn.references.map((reference) => <div className="row small" key={reference.articleVersionId} style={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <span><b>[{reference.index}] {reference.title}</b><br /><span className="xs muted">{reference.documentTitle} · {reference.referenceLabel || `Slide ${reference.slideNumber}`}</span></span>
              <span className="row" style={{ flexShrink: 0 }}>
                {reference.routeKey && <a className="btn btn-soft btn-xs" href={reference.routeKey}>Mở tính năng <ExternalLink size={12} /></a>}
                {reference.documentUrl?.startsWith('/knowledge/')
                  ? <button className="btn btn-ghost btn-xs" onClick={() => download(reference.documentUrl, reference.documentTitle || 'tai-lieu')}>Tải tài liệu</button>
                  : reference.documentUrl && <a className="btn btn-ghost btn-xs" href={reference.documentUrl} target="_blank" rel="noreferrer">Xem tài liệu</a>}
                {reference.officialSourceUrl && <a className="btn btn-ghost btn-xs" href={reference.officialSourceUrl} target="_blank" rel="noreferrer">Nguồn chính thức</a>}
              </span>
            </div>)}
          </div>}
          <div className="row" style={{ marginTop: 8 }}><span className="xs muted">Câu trả lời này có hữu ích không?</span><button className={`btn btn-ghost btn-xs ${turn.helpful === true ? 'active' : ''}`} onClick={() => feedback(turn.id, true)}><ThumbsUp size={14} /></button><button className={`btn btn-ghost btn-xs ${turn.helpful === false ? 'active' : ''}`} onClick={() => feedback(turn.id, false)}><ThumbsDown size={14} /></button></div>
        </div>
      </div>)}
      {loading && <div className="row small muted"><Spinner small /> Đang tìm trong tài liệu hướng dẫn…</div>}
      <div ref={endRef} />
      <form className="row" onSubmit={send} style={{ marginTop: 'auto' }}><input className="input grow" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ví dụ: Làm thế nào để tạo bài kiểm tra?" disabled={!sessionId || loading} /><button className="btn btn-primary btn-icon" disabled={!sessionId || loading || !question.trim()}><Send size={18} /></button></form>
    </section>
  </div>;
}

/** Trang "Trợ lý": chấm bài tự do (chụp ảnh bài làm) và hướng dẫn sử dụng / tra cứu tài liệu. */
export default function AssistantPage() {
  const { isStudent, isParent } = useAuth();
  const [tab, setTab] = useState('grade');
  return (
    <div className="stack">
      <PageHead title={<span className="row"><Sparkles /> Trợ lý</span>} sub={isStudent || isParent ? 'Chụp bài làm để AI chấm thử và chỉ ra lỗi sai, hoặc hỏi cách sử dụng website.' : 'Chấm thử bài làm bằng ảnh, hỏi cách sử dụng website hoặc tra cứu tài liệu đã được quản trị viên công bố.'} />
      <div className="tabs" style={{ alignSelf: 'flex-start', maxWidth: '100%', overflowX: 'auto' }}>
        <button className={`tab ${tab === 'grade' ? 'active' : ''}`} style={{ whiteSpace: 'nowrap' }} onClick={() => setTab('grade')}><Camera size={16} /> Chấm bài tự do</button>
        <button className={`tab ${tab === 'guide' ? 'active' : ''}`} style={{ whiteSpace: 'nowrap' }} onClick={() => setTab('guide')}><BookOpen size={16} /> Hướng dẫn &amp; tra cứu</button>
      </div>
      {tab === 'grade' ? <SelfGrade /> : <GuideChat />}
    </div>
  );
}
