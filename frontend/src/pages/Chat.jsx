import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Send, X, Bell, MessageCircle, User, Settings as SettingsIcon,
  Flag, Ban, Trash2, ChevronDown,
} from 'lucide-react';
import { api, store } from '../api.js';
import { useToast, useErrorText, Spinner, Avatar } from '../ui.jsx';

export default function ChatPage() {
  const { t } = useTranslation();
  const [rooms, setRooms] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [loading, setLoading] = useState(false);
  const [ws, setWs] = useState(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const toast = useToast();
  const errorText = useErrorText();
  const messagesEndRef = useRef(null);

  const upsertMessage = (incoming) => {
    const normalized = {
      ...incoming,
      id: incoming.id || incoming.event_id,
      created_at: incoming.created_at || incoming.timestamp,
    };
    setMessages((current) => {
      const index = current.findIndex((item) => item.id === normalized.id);
      if (index < 0) return [...current, normalized];
      const next = [...current];
      next[index] = { ...current[index], ...normalized };
      return next;
    });
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Load rooms on mount
  useEffect(() => {
    const loadRooms = async () => {
      try {
        const data = await api.get('/chat/rooms');
        setRooms(data || []);
        if (data?.length && !selectedRoom) {
          setSelectedRoom(data[0].id);
        }
      } catch (e) {
        toast.error('Lỗi tải danh sách phòng');
      }
    };
    loadRooms();
  }, [selectedRoom, toast]);

  // Load messages when room changes
  useEffect(() => {
    if (!selectedRoom) return;
    const loadMessages = async () => {
      try {
        setMessages([]);
        const data = await api.get(`/chat/rooms/${selectedRoom}/messages?limit=50`);
        setMessages((data || []).reverse());
      } catch (e) {
        console.error('Lỗi tải tin nhắn:', e);
      }
    };
    loadMessages();
  }, [selectedRoom]);

  // WebSocket connection
  useEffect(() => {
    if (!selectedRoom) return;

    const token = store.getToken();
    if (!token) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/chat?token=${encodeURIComponent(token)}`;

    let wsInstance;
    let retryTimer;
    let stopped = false;

    const connect = () => {
      setConnecting(true);
      wsInstance = new WebSocket(wsUrl);

    wsInstance.onopen = () => {
      setConnected(true);
      setConnecting(false);
      wsInstance.send(
        JSON.stringify({ type: 'subscribe', room_id: selectedRoom })
      );
    };

    wsInstance.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === 'subscribed') {
        // Successfully subscribed
      } else if (msg.type === 'message.created') {
        upsertMessage(msg);
      } else if (msg.type === 'message.hidden') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.message_id
              ? { ...m, status: 'HIDDEN', body_text: '[Tin nhắn đã bị ẩn]' }
              : m
          )
        );
      } else if (msg.type === 'read.updated') {
        // Handle read receipt
      } else if (msg.type === 'membership.revoked') {
        setSelectedRoom(null);
        toast.error('Bạn đã bị xóa khỏi phòng');
      } else if (msg.type === 'error') {
        console.error('WebSocket error:', msg.code, msg.message);
        setConnected(false);
      }
    };

    wsInstance.onerror = () => {
      setConnected(false);
      setConnecting(false);
    };

    wsInstance.onclose = () => {
      setConnected(false);
      setConnecting(false);
      if (!stopped) retryTimer = window.setTimeout(connect, 3000);
    };

    setWs(wsInstance);
    };

    connect();

    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      if (wsInstance?.readyState === WebSocket.OPEN) wsInstance.send(JSON.stringify({ type: 'unsubscribe', room_id: selectedRoom }));
      wsInstance?.close();
    };
  }, [selectedRoom, toast]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const text = messageText.trim();
    if (!text || loading || !selectedRoom) return;

    setLoading(true);
    try {
      const clientMsgId = `${Date.now()}-${Math.random()}`;
      const result = await api.post(`/chat/rooms/${selectedRoom}/messages`, {
        client_msg_id: clientMsgId,
        text,
      });

      upsertMessage(result);
      setMessageText('');

      // Update read marker
      await api.post(`/chat/rooms/${selectedRoom}/read`, { seq: result.seq }).catch(() => {});
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteMessage = async (messageId) => {
    if (!confirm('Xóa tin nhắn này?')) return;
    try {
      await api.del(`/chat/messages/${messageId}`);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, status: 'DELETED', body_text: '[Tin nhắn đã bị xóa]' }
            : m
        )
      );
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const handleReportMessage = async (messageId) => {
    const reason = prompt('Lý do báo cáo:');
    if (!reason) return;
    try {
      await api.post(`/chat/messages/${messageId}/report`, { reason });
      toast.success('Đã gửi báo cáo');
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const selectedRoomData = rooms.find((r) => r.id === selectedRoom);
  const roomLabel =
    selectedRoomData?.kind === 'SCHOOL'
      ? `[Trường] ${selectedRoomData?.display_name || 'Phòng trường học'}`
      : selectedRoomData?.kind === 'CLASS'
        ? `[Lớp] ${selectedRoomData?.display_name || 'Phòng lớp học'}`
        : '[Tin nhắn trực tiếp]';

  return (
    <div className="chat-page">
      <aside className="chat-sidebar">
        <div className="chat-header-side">
          <h3 className="bold">Tin nhắn</h3>
        </div>
        <div className="chat-rooms">
          {rooms.length ? (
            rooms.map((room) => (
              <button
                key={room.id}
                className={`chat-room-item ${
                  selectedRoom === room.id ? 'active' : ''
                }`}
                onClick={() => setSelectedRoom(room.id)}
              >
                <div className="chat-room-title">
                  {room.kind === 'SCHOOL'
                    ? '🏫'
                    : room.kind === 'CLASS'
                      ? '📚'
                      : '👤'}
                  {room.display_name || (room.kind === 'SCHOOL'
                    ? 'Trường'
                    : room.kind === 'CLASS'
                      ? 'Lớp'
                      : 'Tin nhắn riêng')}
                </div>
                {room.unread_count > 0 && (
                  <span className="badge-count">{room.unread_count}</span>
                )}
              </button>
            ))
          ) : (
            <div className="chat-empty">Chưa có phòng</div>
          )}
        </div>
      </aside>

      <main className="chat-main">
        {selectedRoom ? (
          <>
            <div className="chat-header">
              <div>
                <div className="bold">{roomLabel}</div>
                <div className={`xs ${connected ? 'text-success' : 'muted'}`}>
                  {connected ? '● Đã kết nối' : connecting ? '○ Đang kết nối…' : '○ Mất kết nối — đang thử lại'}
                </div>
              </div>
            </div>

            <div className="chat-messages">
              {messages.length === 0 && (
                <div className="chat-empty-state">
                  <MessageCircle size={32} />
                  <div className="small muted">Chưa có tin nhắn</div>
                </div>
              )}
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`chat-message ${
                    msg.status === 'HIDDEN' || msg.status === 'DELETED'
                      ? 'deleted'
                      : ''
                  }`}
                >
                  <div className="chat-message-header">
                    <strong className="small">{msg.sender_name}</strong>
                    <span className="xs muted">
                      {new Date(msg.created_at).toLocaleTimeString('vi-VN')}
                    </span>
                  </div>
                  <div className="chat-message-body">{msg.body_text}</div>
                  <div className="chat-message-actions">
                    {msg.status !== 'DELETED' && msg.status !== 'HIDDEN' && (
                      <>
                        <button
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleReportMessage(msg.id)}
                          title="Báo cáo"
                        >
                          <Flag size={14} />
                        </button>
                        {/* Chỉ cho xóa tin nhắn của mình */}
                        {/* {msg.sender_id === currentUserId && ( */}
                        <button
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleDeleteMessage(msg.id)}
                          title="Xóa"
                        >
                          <Trash2 size={14} />
                        </button>
                        {/* )} */}
                      </>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            <form className="chat-input-box" onSubmit={handleSendMessage}>
              <input
                type="text"
                className="input grow"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Nhập tin nhắn…"
                disabled={loading || !connected}
                autoFocus
              />
              <button
                type="submit"
                className="btn btn-primary btn-icon btn-sm"
                disabled={loading || !messageText.trim() || !connected}
              >
                <Send size={16} />
              </button>
            </form>
          </>
        ) : (
          <div className="chat-empty-state">
            <MessageCircle size={48} />
            <div>Chọn phòng để bắt đầu</div>
          </div>
        )}
      </main>
    </div>
  );
}
