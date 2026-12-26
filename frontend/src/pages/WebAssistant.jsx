import { useCallback, useEffect, useRef, useState } from 'react';
import { Send, Loader, ThumbsUp, ThumbsDown, Maximize2, X } from 'lucide-react';
import { api } from '../api.js';
import { useToast, useErrorText, Spinner } from '../ui.jsx';

export default function WebAssistantWidget() {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [turns, setTurns] = useState([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const toast = useToast();
  const errorText = useErrorText();
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [turns]);

  const initSession = useCallback(async () => {
    try {
      const session = await api.post('/web-assistant/sessions', {});
      setSessionId(session.id);
      setTurns([]);
      setError(null);
    } catch (e) {
      setError(errorText(e));
      toast.error('Không thể khởi tạo phiên trợ giúp');
    }
  }, [errorText, toast]);

  useEffect(() => {
    if (open && !sessionId) {
      initSession();
    }
  }, [open, sessionId, initSession]);

  const handleSendQuestion = async (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || loading || !sessionId) return;

    setLoading(true);
    setError(null);
    try {
      const clientMsgId = `${Date.now()}-${Math.random()}`;
      const result = await api.post(`/web-assistant/sessions/${sessionId}/turns`, {
        request_id: clientMsgId,
        question: q,
        route_key: '', // có thể lấy từ hiện tại route nếu cần
      });
      setTurns((prev) => [
        ...prev,
        {
          id: result.id,
          request_id: result.request_id,
          question: q,
          answer: result.answer,
          created_at: result.created_at,
          helpful: null,
        },
      ]);
      setQuestion('');
    } catch (e) {
      setError(errorText(e));
      toast.error('Gửi câu hỏi thất bại');
    } finally {
      setLoading(false);
    }
  };

  const handleFeedback = async (turnId, helpful) => {
    try {
      await api.post(`/web-assistant/turns/${turnId}/feedback`, { helpful });
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, helpful } : t))
      );
      toast.success(helpful ? 'Cảm ơn phản hồi hữu ích!' : 'Cảm ơn phản hồi!');
    } catch (e) {
      toast.error('Không thể ghi nhận phản hồi');
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="wa-fab"
        title="Mở Hướng dẫn & Tra cứu"
        aria-label="Mở Hướng dẫn & Tra cứu"
      >
        <span style={{ fontSize: 20 }}>?</span>
      </button>
    );
  }

  return (
    <div className="wa-panel">
      <div className="wa-header">
        <div>
          <div className="bold small">Hướng dẫn &amp; Tra cứu</div>
          <div className="xs muted">Hỏi cách sử dụng và tra cứu tài liệu</div>
        </div>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          onClick={() => setOpen(false)}
          title="Đóng"
        >
          <X size={18} />
        </button>
      </div>

      <div className="wa-messages">
        {!turns.length && !error && (
          <div className="wa-empty">
            <div className="bold small">Xin chào! 👋</div>
            <div className="small muted">
              Hỏi tôi bất cứ điều gì về cách sử dụng ứng dụng này.
            </div>
          </div>
        )}
        {error && (
          <div className="wa-error">
            <div className="small muted">{error}</div>
          </div>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className="wa-turn">
            <div className="wa-message user">
              <div className="small">{turn.question}</div>
            </div>
            <div className="wa-message assistant">
              <div className="small">{turn.answer}</div>
              <div className="wa-feedback">
                <button
                  className={`btn btn-ghost btn-xs ${
                    turn.helpful === true ? 'active' : ''
                  }`}
                  onClick={() => handleFeedback(turn.id, true)}
                  title="Hữu ích"
                >
                  <ThumbsUp size={14} />
                </button>
                <button
                  className={`btn btn-ghost btn-xs ${
                    turn.helpful === false ? 'active' : ''
                  }`}
                  onClick={() => handleFeedback(turn.id, false)}
                  title="Không hữu ích"
                >
                  <ThumbsDown size={14} />
                </button>
              </div>
            </div>
          </div>
        ))}
        {loading && (
          <div className="wa-message assistant">
            <div className="row small">
              <Spinner small /> Đang tìm câu trả lời…
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className="wa-input-box" onSubmit={handleSendQuestion}>
        <input
          type="text"
          className="input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Nhập câu hỏi…"
          disabled={loading}
          autoFocus
        />
        <button
          type="submit"
          className="btn btn-primary btn-icon btn-sm"
          disabled={loading || !question.trim()}
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
