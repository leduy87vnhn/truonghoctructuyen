// Tin nhắn (F10) — giao diện kiểu Zalo: danh sách hội thoại có tin cuối + số chưa xem, bong bóng chat,
// emoji/biểu tượng, gửi ảnh/video (khi quản trị cho phép), gắn thẻ @, tải 100 tin gần nhất và kéo lên để xem tin cũ.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  ArrowDown, AtSign, ChevronLeft, Flag, Image as ImageIcon, MessageCircle, MoreHorizontal, Search, Send,
  Smile, Trash2, Users, Video as VideoIcon, X,
} from 'lucide-react';
import { api, store } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Spinner, colorFor, initials, useErrorText, useToast } from '../ui.jsx';
import FriendsPanel from '../components/FriendsPanel.jsx';
import { CUSTOM_STICKERS, EMOJI_GROUPS, STICKERS, customSticker, isJumboEmoji, pushRecentEmoji, recentEmoji } from '../components/emojiData.js';

const PAGE = 100;
const GROUP_GAP_MS = 5 * 60 * 1000;
const ROOM_ICON = { CLASS: '📚', SCHOOL: '🏫', COMMUNITY: '🌐' };
const ROOM_FALLBACK = { CLASS: 'Lớp học', SCHOOL: 'Trường', COMMUNITY: 'Cộng đồng', DM: 'Tin nhắn riêng' };
const roomName = (r) => r?.display_name || ROOM_FALLBACK[r?.kind] || 'Hội thoại';

function ChatAvatar({ name, src, icon, size = 40 }) {
  const style = { width: size, height: size, fontSize: icon ? size * 0.5 : size * 0.38 };
  if (src) return <img className="zc-avatar" style={style} src={src} alt="" />;
  return <span className="zc-avatar" style={{ ...style, background: icon ? 'linear-gradient(135deg,#e7f0ff,#d4e4ff)' : colorFor(name) }}>{icon || initials(name)}</span>;
}

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function dayLabel(d) {
  const t = new Date(d), now = new Date();
  if (sameDay(t, now)) return 'Hôm nay';
  if (sameDay(t, new Date(now.getTime() - 864e5))) return 'Hôm qua';
  return t.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}
const timeOf = (d) => new Date(d).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function shortTime(d) {
  if (!d) return '';
  const t = new Date(d), diff = Date.now() - t.getTime();
  if (diff < 60000) return 'Vừa xong';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} phút`;
  if (sameDay(t, new Date())) return timeOf(t);
  if (diff < 7 * 864e5) return t.toLocaleDateString('vi-VN', { weekday: 'short' });
  return t.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
function preview(room, meId) {
  if (!room.last_seq) return 'Chưa có tin nhắn';
  const who = room.last_sender_id === meId ? 'Bạn: ' : room.kind !== 'DM' && room.last_sender_name ? `${room.last_sender_name.split(' ').pop()}: ` : '';
  const body = room.last_kind === 'IMAGE' ? '[Hình ảnh]' : room.last_kind === 'VIDEO' ? '[Video]' : customSticker(room.last_text) ? '[Cảm xúc Lớp Học]' : room.last_text;
  return who + body;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Tô sáng @tên người được nhắc và biến link thành liên kết. */
function RichText({ text, mentions, meId }) {
  const parts = useMemo(() => {
    const names = (mentions || []).map((m) => m.name).filter(Boolean).sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(${[...names.map((n) => `@${escapeRe(n)}`), 'https?:\\/\\/[^\\s]+'].join('|')})`, 'g');
    return String(text || '').split(pattern).filter((p) => p !== '');
  }, [text, mentions]);
  return parts.map((p, i) => {
    const m = p.startsWith('@') && (mentions || []).find((x) => `@${x.name}` === p);
    if (m) return <span key={i} className={`zc-mention ${m.id === meId ? 'me' : ''}`}>{p}</span>;
    if (/^https?:\/\//.test(p)) return <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a>;
    return <span key={i}>{p}</span>;
  });
}

function EmojiPicker({ onPick, onClose }) {
  const [tab, setTab] = useState('lhtt');
  const ref = useRef(null);
  useEffect(() => {
    const off = (e) => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest('.zc-emoji-toggle')) onClose(); };
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, [onClose]);
  const groups = [{ key: 'lhtt', label: 'Cảm xúc Lớp Học', icon: '🤖', items: CUSTOM_STICKERS, custom: true, big: true }, { key: 'recent', label: 'Gần đây', icon: '🕘', items: recentEmoji() }, { key: 'stickers', label: 'Biểu tượng', icon: '⭐', items: STICKERS, big: true }, ...EMOJI_GROUPS];
  const g = groups.find((x) => x.key === tab) || groups[0];
  return <div className="zc-emoji" ref={ref} role="dialog" aria-label="Chọn emoji">
    <div className="zc-emoji-title">{g.custom ? 'Cảm xúc Lớp Học — bộ mặc định' : g.big ? 'Biểu tượng — bấm để gửi ngay' : g.label}</div>
    <div className={`zc-emoji-grid ${g.big ? 'big' : ''} ${g.custom ? 'custom' : ''}`}>
      {g.items.length ? g.items.map((e, i) => <button key={`${g.custom?e.id:e}${i}`} type="button" title={g.custom?e.label:undefined} aria-label={g.custom?e.label:undefined} onClick={() => { if(!g.custom)pushRecentEmoji(e); onPick(g.custom?e.token:e, !!g.big); }}>{g.custom?<span className="lhtt-sticker" style={{'--sticker-x':`${e.col*33.333}%`,'--sticker-y':`${e.row*33.333}%`}}/>:e}</button>)
        : <div className="xs muted" style={{ gridColumn: '1/-1', padding: 12 }}>Chưa dùng emoji nào</div>}
    </div>
    <div className="zc-emoji-tabs">
      {groups.map((x) => <button key={x.key} type="button" title={x.label} className={`${x.key === tab ? 'active' : ''} ${x.custom ? 'featured' : ''}`} onClick={() => setTab(x.key)}>{x.icon}{x.custom&&<small>Lớp Học</small>}</button>)}
    </div>
  </div>;
}

/** Gửi file kèm tiến trình (fetch không báo tiến trình upload). */
function uploadWithProgress(url, form, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${url}`);
    const token = store.getToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let data = null; try { data = JSON.parse(xhr.responseText); } catch { /* bỏ qua */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(Object.assign(new Error(data?.message || `HTTP ${xhr.status}`), { status: xhr.status, code: data?.code || `HTTP_${xhr.status}` }));
    };
    xhr.onerror = () => reject(Object.assign(new Error('Mất kết nối'), { code: 'NETWORK_ERROR' }));
    xhr.send(form);
  });
}

function Composer({ room, settings, onSent, disabled, apiRef }) {
  const toast = useToast(), errText = useErrorText();
  const [text, setText] = useState('');
  const [file, setFile] = useState(null); // { file, kind, url }
  const [progress, setProgress] = useState(null);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mention, setMention] = useState(null); // { query, start, items, index }
  const chosen = useRef(new Map()); // tên -> id người đã chọn @
  const ta = useRef(null);
  const imgInput = useRef(null), vidInput = useRef(null);

  useEffect(() => { setText(''); setFile(null); setMention(null); chosen.current.clear(); }, [room.id]);
  useEffect(() => () => file?.url && URL.revokeObjectURL(file.url), [file]);
  useLayoutEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px`; } }, [text]);

  // Gợi ý @: tìm thành viên theo chữ gõ sau @
  useEffect(() => {
    if (!mention) return undefined;
    const t = setTimeout(async () => {
      try {
        const r = await api.get(`/chat/rooms/${room.id}/members?q=${encodeURIComponent(mention.query)}`);
        setMention((m) => (m && m.query === mention.query ? { ...m, items: r.items, index: 0 } : m));
      } catch { /* bỏ qua */ }
    }, 180);
    return () => clearTimeout(t);
  }, [mention?.query, room.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const detectMention = (value, caret) => {
    const m = value.slice(0, caret).match(/(^|\s)@([^\s@]{0,30})$/);
    if (m) setMention((old) => ({ query: m[2], start: caret - m[2].length - 1, items: old?.items || [], index: 0 }));
    else setMention(null);
  };
  const pickMention = (u) => {
    const el = ta.current, caret = el.selectionStart;
    const next = `${text.slice(0, mention.start)}@${u.full_name} ${text.slice(caret)}`;
    chosen.current.set(u.full_name, u.id);
    setText(next); setMention(null);
    requestAnimationFrame(() => { const pos = mention.start + u.full_name.length + 2; el.focus(); el.setSelectionRange(pos, pos); });
  };
  const insertAtCaret = (s) => {
    const el = ta.current;
    const start = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + s + text.slice(end));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + s.length, start + s.length); });
  };

  // Nút @ trên một tin nhắn: chèn "@Tên " người gửi và ghi nhận người được nhắc
  if (apiRef) apiRef.current = {
    mention: (msg) => {
      const name = msg.sender_name;
      chosen.current.set(name, msg.sender_id);
      setText((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}@${name} `);
      requestAnimationFrame(() => { const el = ta.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
    },
  };

  const chooseFile = (f, kind) => {
    if (!f) return;
    const max = kind === 'IMAGE' ? settings.maxImageMb : settings.maxVideoMb;
    if (f.size > max * 1048576) { toast.error(`File vượt quá ${max} MB cho phép.`); return; }
    setFile({ file: f, kind, url: URL.createObjectURL(f) });
    ta.current?.focus();
  };

  const send = async (override) => {
    const body = (override ?? text).trim();
    if (sending || disabled || (!body && !file)) return;
    const mentions = [...chosen.current.entries()].filter(([name]) => body.includes(`@${name}`)).map(([, id]) => id);
    const clientMsgId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setSending(true);
    try {
      let msg;
      if (file && override === undefined) {
        const form = new FormData();
        form.append('file', file.file);
        form.append('client_msg_id', clientMsgId);
        form.append('text', body);
        form.append('mentions', JSON.stringify(mentions));
        setProgress(0);
        msg = await uploadWithProgress(`/chat/rooms/${room.id}/media`, form, setProgress);
        setFile(null);
      } else {
        msg = await api.post(`/chat/rooms/${room.id}/messages`, { client_msg_id: clientMsgId, text: body, mentions });
      }
      if (override === undefined) { setText(''); chosen.current.clear(); }
      onSent(msg);
    } catch (e) {
      toast.error(e.message && e.code?.startsWith('CHAT_') ? e.message : errText(e));
    } finally { setSending(false); setProgress(null); }
  };

  const onKeyDown = (e) => {
    if (mention?.items?.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMention({ ...mention, index: (mention.index + 1) % mention.items.length }); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMention({ ...mention, index: (mention.index - 1 + mention.items.length) % mention.items.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mention.items[mention.index]); return; }
      if (e.key === 'Escape') { setMention(null); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  const canSend = !sending && !disabled && (text.trim() || file);
  return <div className="zc-composer">
    {mention?.items?.length > 0 && <div className="zc-mention-pop" role="listbox">
      {mention.items.map((u, i) => <button key={u.id} type="button" className={i === mention.index ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); pickMention(u); }}>
        <ChatAvatar name={u.full_name} src={u.avatar_url} size={28} /> <span className="zc-mp-name">{u.full_name}</span>
        <span className="xs muted">{{ teacher: 'Giáo viên', parent: 'Phụ huynh', student: 'Học sinh' }[u.account_type] || ''}</span>
      </button>)}
    </div>}
    {emojiOpen && <EmojiPicker onClose={() => setEmojiOpen(false)} onPick={(e, big) => { if (big) { setEmojiOpen(false); send(e); } else insertAtCaret(e); }} />}
    {file && <div className="zc-attach-preview">
      {file.kind === 'IMAGE' ? <img src={file.url} alt="" /> : <video src={file.url} muted />}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="small truncate">{file.file.name}</div>
        <div className="xs muted">{(file.file.size / 1048576).toFixed(1)} MB{progress != null ? ` · đang gửi ${progress}%` : ' · nhập chú thích rồi bấm gửi'}</div>
        {progress != null && <div className="zc-progress"><span style={{ width: `${progress}%` }} /></div>}
      </div>
      {!sending && <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setFile(null)} aria-label="Bỏ file"><X size={16} /></button>}
    </div>}
    <div className="zc-toolbar">
      <button type="button" className={`zc-tool zc-emoji-toggle ${emojiOpen ? 'active' : ''}`} onClick={() => setEmojiOpen((v) => !v)} title="Emoji & biểu tượng"><Smile size={20} /></button>
      {settings.imageEnabled && <button type="button" className="zc-tool" onClick={() => imgInput.current?.click()} title={`Gửi ảnh (tối đa ${settings.maxImageMb} MB)`}><ImageIcon size={20} /></button>}
      {settings.videoEnabled && <button type="button" className="zc-tool" onClick={() => vidInput.current?.click()} title={`Gửi video (tối đa ${settings.maxVideoMb} MB)`}><VideoIcon size={20} /></button>}
      {room.kind !== 'DM' && <button type="button" className="zc-tool" onClick={() => insertAtCaret(text && !/\s$/.test(text) ? ' @' : '@')} title="Nhắc tên (@)"><AtSign size={19} /></button>}
      <input ref={imgInput} hidden type="file" accept="image/*" onChange={(e) => { chooseFile(e.target.files?.[0], 'IMAGE'); e.target.value = ''; }} />
      <input ref={vidInput} hidden type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => { chooseFile(e.target.files?.[0], 'VIDEO'); e.target.value = ''; }} />
    </div>
    <div className="zc-input-row">
      <textarea
        ref={ta} rows={1} className="zc-input" value={text} maxLength={2000}
        placeholder={disabled ? 'Phòng đang bị khóa' : `Nhập tin nhắn tới ${roomName(room)}${room.kind !== 'DM' ? ' (gõ @ để nhắc tên)' : ''}`}
        disabled={disabled}
        onChange={(e) => { setText(e.target.value); detectMention(e.target.value, e.target.selectionStart); }}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setMention(null), 150)}
      />
      <button type="button" className="zc-send" disabled={!canSend} onClick={() => send()} aria-label="Gửi">{sending ? <Spinner small /> : <Send size={18} />}</button>
    </div>
  </div>;
}

function Message({ msg, mine, first, last, meId, isGroup, onImage, onDelete, onReport, onMention, active, setActive }) {
  const gone = msg.status === 'HIDDEN' || msg.status === 'DELETED';
  const mascotSticker = !gone && msg.kind === 'TEXT' ? customSticker(msg.body_text) : null;
  const jumbo = !!mascotSticker || (!gone && msg.kind === 'TEXT' && isJumboEmoji(msg.body_text));
  const media = !gone && msg.attachment;
  const mentionedMe = (msg.mentions || []).some((m) => m.id === meId);
  return <div className={`zc-row ${mine ? 'mine' : ''} ${first ? 'first' : ''} ${last ? 'last' : ''}`}>
    {!mine && <div className="zc-row-avatar">{last ? <ChatAvatar name={msg.sender_name} src={msg.sender_avatar_url} size={32} /> : null}</div>}
    <div className="zc-col">
      {!mine && isGroup && first && <div className="zc-sender">{msg.sender_name}</div>}
      <div className={`zc-bubble-wrap ${active ? 'active' : ''}`} onClick={() => setActive(active ? null : msg.id)}>
        <div className={`zc-bubble ${jumbo ? 'jumbo' : ''} ${media ? 'media' : ''} ${gone ? 'gone' : ''} ${mentionedMe ? 'mentioned' : ''}`}>
          {gone ? <i>{msg.status === 'HIDDEN' ? 'Tin nhắn đã bị ẩn' : 'Tin nhắn đã thu hồi'}</i> : <>
            {msg.kind === 'IMAGE' && media && <img className="zc-img" src={msg.attachment.url} alt={msg.attachment.name || 'Ảnh'} loading="lazy"
              style={msg.attachment.width ? { aspectRatio: `${msg.attachment.width} / ${msg.attachment.height}` } : undefined}
              onClick={(e) => { e.stopPropagation(); onImage(msg.attachment.url); }} />}
            {msg.kind === 'VIDEO' && media && <video className="zc-video" src={msg.attachment.url} controls playsInline preload="metadata" onClick={(e) => e.stopPropagation()} />}
            {mascotSticker ? <div className="zc-custom-message" title={mascotSticker.label}><span className="lhtt-sticker" style={{'--sticker-x':`${mascotSticker.col*33.333}%`,'--sticker-y':`${mascotSticker.row*33.333}%`}}/></div> : msg.body_text && <div className="zc-text"><RichText text={msg.body_text} mentions={msg.mentions} meId={meId} /></div>}
          </>}
          {last && !jumbo && <div className="zc-time">{timeOf(msg.created_at)}</div>}
        </div>
        {!gone && <div className="zc-actions" onClick={(e) => e.stopPropagation()}>
          {!mine && isGroup && <button type="button" title="Nhắc tên" onClick={() => onMention(msg)}><AtSign size={14} /></button>}
          {mine ? <button type="button" title="Thu hồi" onClick={() => onDelete(msg)}><Trash2 size={14} /></button>
            : <button type="button" title="Báo cáo vi phạm" onClick={() => onReport(msg)}><Flag size={14} /></button>}
          <span className="zc-actions-more"><MoreHorizontal size={14} /></span>
        </div>}
      </div>
      {jumbo && last && <div className="zc-time out">{timeOf(msg.created_at)}</div>}
    </div>
  </div>;
}

function RoomView({ room, settings, meId, connected, onBack, onRead, onLocalMessage, registerHandler }) {
  const toast = useToast(), errText = useErrorText();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const [lightbox, setLightbox] = useState(null);
  const [active, setActive] = useState(null);
  const [memberCount, setMemberCount] = useState(null);
  const box = useRef(null);
  const anchor = useRef(null); // giữ vị trí cuộn khi chèn tin cũ lên trên
  const stick = useRef(true); // đang ở cuối danh sách
  const composerApi = useRef(null);
  const isGroup = room.kind !== 'DM';

  const upsert = useCallback((m) => setMessages((cur) => {
    const i = cur.findIndex((x) => x.id === m.id);
    if (i >= 0) { const next = [...cur]; next[i] = { ...cur[i], ...m }; return next; }
    const next = [...cur, m];
    return next.length > 1 && next[next.length - 2].seq > m.seq ? next.sort((a, b) => a.seq - b.seq) : next;
  }), []);

  // Mở phòng: 100 tin gần nhất
  useEffect(() => {
    let off = false;
    setLoading(true); setMessages([]); setNewBelow(0); stick.current = true;
    api.get(`/chat/rooms/${room.id}/messages?limit=${PAGE}`).then((rows) => {
      if (off) return;
      setMessages(rows.slice().reverse());
      setHasMore(rows.length === PAGE);
      if (rows[0]) onRead(room.id, rows[0].seq);
    }).catch((e) => toast.error(errText(e))).finally(() => !off && setLoading(false));
    if (isGroup) api.get(`/chat/rooms/${room.id}/members`).then((r) => !off && setMemberCount(r.member_count)).catch(() => {});
    else setMemberCount(null);
    return () => { off = true; };
  }, [room.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sự kiện realtime của phòng đang mở
  useEffect(() => registerHandler(room.id, (ev) => {
    if (ev.type === 'message.created') {
      upsert(ev);
      if (ev.sender_id !== meId) {
        if (stick.current && document.visibilityState === 'visible') onRead(room.id, ev.seq);
        else setNewBelow((n) => n + 1);
      }
    } else if (ev.type === 'message.hidden') {
      setMessages((cur) => cur.map((m) => (m.id === ev.message_id ? { ...m, status: ev.reason === 'DELETED' ? 'DELETED' : 'HIDDEN', attachment: null } : m)));
    }
  }), [room.id, meId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cuộn: giữ vị trí khi chèn tin cũ; tự xuống cuối khi có tin mới và đang ở cuối
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (anchor.current != null) { el.scrollTop = el.scrollHeight - anchor.current; anchor.current = null; return; }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const loadOlder = async () => {
    if (loadingOlder || !hasMore || !messages.length) return;
    setLoadingOlder(true);
    try {
      const rows = await api.get(`/chat/rooms/${room.id}/messages?before_seq=${messages[0].seq}&limit=${PAGE}`);
      anchor.current = box.current.scrollHeight - box.current.scrollTop;
      setMessages((cur) => [...rows.slice().reverse().filter((r) => !cur.some((c) => c.id === r.id)), ...cur]);
      setHasMore(rows.length === PAGE);
    } catch (e) { toast.error(errText(e)); } finally { setLoadingOlder(false); }
  };
  const onScroll = () => {
    const el = box.current;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (stick.current && newBelow) { setNewBelow(0); const lastSeq = messages.at(-1)?.seq; if (lastSeq) onRead(room.id, lastSeq); }
    if (el.scrollTop < 150) loadOlder();
  };
  const toBottom = () => { stick.current = true; box.current.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); setNewBelow(0); const s = messages.at(-1)?.seq; if (s) onRead(room.id, s); };

  const del = async (m) => {
    if (!window.confirm('Thu hồi tin nhắn này? Mọi người sẽ không xem được nữa.')) return;
    try { await api.del(`/chat/messages/${m.id}`); setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, status: 'DELETED', attachment: null } : x))); }
    catch (e) { toast.error(errText(e)); }
  };
  const report = async (m) => {
    const reason = window.prompt('Lý do báo cáo tin nhắn này:');
    if (!reason?.trim()) return;
    try { await api.post(`/chat/messages/${m.id}/report`, { reason: reason.trim() }); toast.success('Đã gửi báo cáo cho quản trị viên'); }
    catch (e) { toast.error(errText(e)); }
  };

  const items = [];
  messages.forEach((m, i) => {
    const prev = messages[i - 1], next = messages[i + 1];
    if (!prev || !sameDay(prev.created_at, m.created_at)) items.push(<div key={`d${m.id}`} className="zc-day"><span>{dayLabel(m.created_at)}</span></div>);
    const joinPrev = prev && prev.sender_id === m.sender_id && sameDay(prev.created_at, m.created_at) && new Date(m.created_at) - new Date(prev.created_at) < GROUP_GAP_MS;
    const joinNext = next && next.sender_id === m.sender_id && sameDay(next.created_at, m.created_at) && new Date(next.created_at) - new Date(m.created_at) < GROUP_GAP_MS;
    items.push(<Message key={m.id} msg={m} mine={m.sender_id === meId} first={!joinPrev} last={!joinNext} meId={meId} isGroup={isGroup}
      active={active === m.id} setActive={setActive} onImage={setLightbox} onDelete={del} onReport={report}
      onMention={(x) => composerApi.current?.mention(x)} />);
  });

  return <section className="zc-room">
    <header className="zc-room-head">
      <button type="button" className="zc-back" onClick={onBack} aria-label="Quay lại"><ChevronLeft size={22} /></button>
      <ChatAvatar name={roomName(room)} src={room.avatar_url} icon={ROOM_ICON[room.kind]} size={40} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="zc-room-name truncate">{roomName(room)}</div>
        <div className="xs muted row" style={{ gap: 6 }}>
          {isGroup && memberCount != null && <><Users size={12} /> {memberCount} thành viên ·</>}
          <span className={connected ? 'zc-online' : ''}>{connected ? 'Đang kết nối' : 'Đang kết nối lại…'}</span>
        </div>
      </div>
    </header>
    <div className="zc-messages" ref={box} onScroll={onScroll}>
      {settings.retentionDays > 0 && <div className="zc-note">Tin nhắn, ảnh và video tự xóa sau {settings.retentionDays} ngày</div>}
      {loadingOlder && <div className="zc-loading-older"><Spinner small /> Đang tải tin nhắn cũ…</div>}
      {!hasMore && messages.length > 0 && <div className="zc-note">Đầu cuộc trò chuyện</div>}
      {loading ? <div className="zc-center"><Spinner /></div>
        : !messages.length ? <div className="zc-center muted"><MessageCircle size={40} /><div>Chưa có tin nhắn. Gửi lời chào 👋</div></div>
          : items}
    </div>
    {newBelow > 0 && <button type="button" className="zc-new-below" onClick={toBottom}><ArrowDown size={14} /> {newBelow} tin nhắn mới</button>}
    <Composer apiRef={composerApi} room={room} settings={settings} disabled={room.status === 'LOCKED'}
      onSent={(m) => { stick.current = true; upsert(m); onLocalMessage(room.id, m); }} />
    {lightbox && <div className="zc-lightbox" onClick={() => setLightbox(null)}>
      <button type="button" className="zc-lightbox-close" aria-label="Đóng"><X size={22} /></button>
      <img src={lightbox} alt="" onClick={(e) => e.stopPropagation()} />
    </div>}
  </section>;
}

/**
 * Quản trị hệ thống: nhóm lớp / trường của một tổ chức để vào xem (chỉ đọc).
 * Admin không phải thành viên nên danh sách hội thoại thường không hiện các nhóm này.
 */
function AdminRoomsPanel({ q, isAdmin, onOpen, activeId }) {
  const { switchWorkspace } = useAuth();
  const [orgId, setOrgId] = useState('');
  const [orgs, setOrgs] = useState([]);
  const [data, setData] = useState(null); // { classes, rooms }
  const [loading, setLoading] = useState(false);

  useEffect(() => { if (isAdmin) api.get('/admin/workspaces').then(setOrgs).catch(() => {}); }, [isAdmin]);

  // Đổi tổ chức: đưa admin về không gian đó (để backend hiểu scope) rồi tải lớp + nhóm chat
  useEffect(() => {
    if (!isAdmin || !orgId) return undefined;
    let alive = true;
    setLoading(true);
    switchWorkspace(orgId);
    Promise.all([api.get('/classes'), api.get('/chat/admin-rooms')])
      .then(([classes, adminRooms]) => { if (alive) setData({ classes: classes || [], rooms: adminRooms || [] }); })
      .catch(() => { if (alive) setData({ classes: [], rooms: [] }); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [orgId, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isAdmin) return null;
  const rooms = data?.rooms || [];
  const roomOf = (kind, scopeId) => rooms.find((r) => r.kind === kind && r.scope_id === scopeId);
  const grade = (c) => Number(String(c.grade_level || '').replace(/\D/g, ''));
  const term = q.trim().toLowerCase();
  const shown = (data?.classes || []).filter((c) => !term || c.name.toLowerCase().includes(term));
  const open = (roomId) => roomId && onOpen(roomId);

  return (
    <div className="zc-list stack-sm" style={{ padding: 8 }}>
      <div className="row-wrap">
        <select className="input" style={{ width: 'auto' }} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
          <option value="">Chọn tổ chức…</option>
          {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <p className="xs muted">Quản trị nhóm chat: bấm để xem (chỉ đọc). Gửi tin vẫn yêu cầu tham gia nhóm.</p>
      {!orgId ? <div className="zc-center muted small">Chọn tổ chức để xem danh sách nhóm.</div>
        : loading ? <div className="zc-center"><Spinner /></div>
        : !shown.length ? <div className="zc-center muted small">Không tìm thấy nhóm nào</div>
        : <>
          {shown.map((c) => {
            const room = roomOf('CLASS', c.id);
            return <button type="button" key={c.id} className={`zc-item ${room && room.id === activeId ? 'active' : ''}`} onClick={() => open(room?.id)}>
              <ChatAvatar name={c.name} icon="📚" size={44} />
              <div className="zc-item-main">
                <div className="zc-item-top"><span className="zc-item-name truncate">{c.name}</span><span className="zc-item-time">{grade(c) ? `Khối ${grade(c)}` : ''}</span></div>
                <div className="zc-item-bottom"><span className="zc-item-preview truncate">{room ? 'Xem nhóm chat lớp' : 'Lớp chưa có nhóm chat'}</span></div>
              </div>
            </button>;
          })}
        </>}
    </div>
  );
}

export default function ChatPage() {
  const { user, isAdmin } = useAuth();
  const meId = user?.id;
  const toast = useToast(), errText = useErrorText();
  const [params, setParams] = useSearchParams();
  const [rooms, setRooms] = useState(null);
  const [roomsError, setRoomsError] = useState(null);
  const [selected, setSelected] = useState(params.get('room'));
  const [sideTab, setSideTab] = useState(params.get('tab') === 'friends' ? 'friends' : params.get('room') ? 'rooms' : 'community');
  const [friendRequests, setFriendRequests] = useState(0);
  const [q, setQ] = useState('');
  const [settings, setSettings] = useState({ imageEnabled: false, videoEnabled: false, maxImageMb: 10, maxVideoMb: 50, retentionDays: 0 });
  const [connected, setConnected] = useState(false);
  const handlers = useRef(new Map());
  const wsRef = useRef(null);
  const subscribed = useRef(new Set());
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const loadRooms = useCallback(async () => {
    setRoomsError(null);
    try {
      const data = await api.get('/chat/rooms');
      setRooms(data);
      return data;
    } catch (e) {
      setRooms([]);
      setRoomsError(e);
      toast.error(errText(e));
      return [];
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Không tự mở hội thoại nào: mở = đánh dấu đã xem, nên chỉ khi người dùng tự chọn
    loadRooms();
    api.get('/chat/settings').then(setSettings).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mở từ thông báo "@ nhắc đến bạn": /chat?room=<id>
  useEffect(() => { const r = params.get('room'); if (r) setSelected(r); }, [params]);

  // Một kết nối WebSocket cho cả trang, nghe mọi phòng để cập nhật tin cuối + số chưa xem
  useEffect(() => {
    const token = store.getToken();
    if (!token) return undefined;
    let ws, retry, stopped = false;
    const connect = () => {
      ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/chat?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;
      const self = ws;
      const stale = () => wsRef.current !== self; // sự kiện của kết nối cũ (đã thay) thì bỏ qua
      ws.onopen = () => { if (stale()) return; subscribed.current.clear(); setConnected(true); setRooms((r) => (r ? [...r] : r)); };
      // Không tự mở lại hội thoại cũ: mở = đánh dấu đã xem, chỉ mở khi người dùng tự chọn.
      ws.onclose = () => { if (stale()) return; setConnected(false); if (!stopped) retry = setTimeout(connect, 3000); };
      ws.onerror = () => { if (!stale()) setConnected(false); };
      ws.onmessage = (e) => {
        if (stale()) return;
        let ev; try { ev = JSON.parse(e.data); } catch { return; }
        if (!ev.room_id) return;
        handlers.current.get(ev.room_id)?.(ev);
        if (ev.type === 'message.created') {
          setRooms((list) => {
            if (!list) return list;
            const i = list.findIndex((r) => r.id === ev.room_id);
            if (i < 0) { loadRooms(); return list; }
            const r = list[i];
            const viewing = ev.room_id === selectedRef.current && document.visibilityState === 'visible';
            const updated = { ...r, last_seq: ev.seq, last_kind: ev.kind, last_text: ev.body_text, last_at: ev.created_at, last_sender_id: ev.sender_id, last_sender_name: ev.sender_name,
              unread_count: ev.sender_id === meId || viewing ? r.unread_count : Math.min((r.unread_count || 0) + 1, 99) };
            return [updated, ...list.filter((_, j) => j !== i)];
          });
        } else if (ev.type === 'membership.revoked' && ev.room_id === selectedRef.current) {
          toast.error('Bạn không còn ở trong phòng này'); setSelected(null); loadRooms();
        }
      };
    };
    connect();
    return () => { stopped = true; clearTimeout(retry); wsRef.current = null; ws?.close(); };
  }, [meId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Đăng ký nhận sự kiện của các phòng (tối đa 60 phòng gần nhất)
  useEffect(() => {
    const ws = wsRef.current;
    if (!connected || !ws || ws.readyState !== 1 || !rooms) return;
    for (const r of rooms.slice(0, 60)) {
      if (subscribed.current.has(r.id)) continue;
      subscribed.current.add(r.id);
      ws.send(JSON.stringify({ type: 'subscribe', room_id: r.id }));
    }
    if (selected && !subscribed.current.has(selected)) { subscribed.current.add(selected); ws.send(JSON.stringify({ type: 'subscribe', room_id: selected })); }
  }, [connected, rooms, selected]);

  const registerHandler = useCallback((roomId, fn) => { handlers.current.set(roomId, fn); return () => handlers.current.delete(roomId); }, []);
  const markRead = useCallback((roomId, seq) => {
    setRooms((list) => list && list.map((r) => (r.id === roomId ? { ...r, unread_count: 0 } : r)));
    api.post(`/chat/rooms/${roomId}/read`, { seq }).catch(() => {});
  }, []);
  const onLocalMessage = useCallback((roomId, m) => {
    setRooms((list) => {
      if (!list) return list;
      const i = list.findIndex((r) => r.id === roomId);
      if (i < 0) return list;
      const r = { ...list[i], last_seq: m.seq, last_kind: m.kind, last_text: m.body_text, last_at: m.created_at, last_sender_id: m.sender_id, last_sender_name: m.sender_name, unread_count: 0 };
      return [r, ...list.filter((_, j) => j !== i)];
    });
  }, []);

  const openDm = async (accountId) => {
    try {
      const room = await api.post('/chat/dm', { recipient_account_id: accountId });
      await loadRooms();
      setSideTab('rooms');
      select(room.id);
    } catch (e) { toast.error(errText(e)); }
  };
  const select = (id) => {
    setSelected(id);
    if (params.get('room') || params.get('tab')) setParams({}, { replace: true });
  };

  // Nhóm admin mở xem (chưa tham gia): không có trong danh sách hội thoại của mình.
  // Tự tra cứu mọi lúc (kể cả khi vào từ /chat?room=<id> ở trang khác).
  const [adminRoom, setAdminRoom] = useState(null);
  useEffect(() => {
    if (!selected || !isAdmin) { setAdminRoom(null); return; }
    if (rooms?.some((r) => r.id === selected)) { setAdminRoom(null); return; }
    api.get('/chat/admin-rooms').then((rs) => {
      const hit = rs.find((r) => r.id === selected);
      setAdminRoom(hit ? { ...hit, unread_count: 0, role: 'ADMIN', joined_seq: 1 } : null);
    }).catch(() => setAdminRoom(null));
  }, [selected, rooms, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const room = rooms?.find((r) => r.id === selected) || adminRoom;
  const shown = (rooms || []).filter((r) => (sideTab !== 'community' || r.kind === 'COMMUNITY') && (!q.trim() || roomName(r).toLowerCase().includes(q.trim().toLowerCase())));
  const totalUnread = (rooms || []).reduce((s, r) => s + (r.unread_count || 0), 0);

  return <div className={`zc-page ${room ? 'has-room' : ''}`}>
    <aside className="zc-side">
      <div className="zc-side-head">
        <div className="row between"><h2>Cộng đồng{totalUnread ? <span className="zc-unread-total">{totalUnread > 99 ? '99+' : totalUnread}</span> : null}</h2></div>
        <div className="zc-search"><Search size={16} /><input placeholder="Tìm hội thoại" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="zc-tabs">
          <button type="button" className={sideTab === 'community' ? 'active' : ''} onClick={() => setSideTab('community')}>Cộng đồng</button>
          <button type="button" className={sideTab === 'rooms' ? 'active' : ''} onClick={() => setSideTab('rooms')}>Hội thoại</button>
          <button type="button" className={sideTab === 'friends' ? 'active' : ''} onClick={() => setSideTab('friends')}>Bạn bè{friendRequests ? ` (${friendRequests})` : ''}</button>
          {isAdmin && <button type="button" className={sideTab === 'admin' ? 'active' : ''} onClick={() => setSideTab('admin')}>Nhóm (quản trị)</button>}
        </div>
      </div>
      {sideTab === 'admin' ? <AdminRoomsPanel q={q} isAdmin={isAdmin} activeId={selected} onOpen={select} />
        : sideTab === 'friends' ? <div className="zc-friends"><FriendsPanel onOpenDm={openDm} onCountChange={setFriendRequests} /></div> : (
        <div className="zc-list">
          {rooms === null ? <div className="zc-center"><Spinner /></div>
            : roomsError ? <div className="zc-center muted small"><div>Không thể tải danh sách hội thoại.</div><button type="button" className="btn btn-soft btn-sm" onClick={() => { setRooms(null); loadRooms(); }}>Thử lại</button></div>
            : !shown.length ? <div className="zc-center muted small">{q ? 'Không tìm thấy hội thoại' : sideTab === 'community' ? 'Chưa có phòng cộng đồng' : 'Chưa có hội thoại nào'}</div>
              : shown.map((r) => {
                const unread = r.unread_count > 0 && r.id !== selected;
                return <button type="button" key={r.id} className={`zc-item ${r.id === selected ? 'active' : ''} ${unread ? 'unread' : ''}`} onClick={() => select(r.id)}>
                  <ChatAvatar name={roomName(r)} src={r.avatar_url} icon={ROOM_ICON[r.kind]} size={48} />
                  <div className="zc-item-main">
                    <div className="zc-item-top"><span className="zc-item-name truncate">{roomName(r)}</span><span className="zc-item-time">{shortTime(r.last_at)}</span></div>
                    <div className="zc-item-bottom">
                      <span className="zc-item-preview truncate">{preview(r, meId)}</span>
                      {unread && <span className="zc-badge">{r.unread_count > 99 ? '99+' : r.unread_count}</span>}
                    </div>
                  </div>
                </button>;
              })}
        </div>
      )}
    </aside>
    <main className="zc-main">
      {room ? <RoomView key={room.id} room={room} settings={settings} meId={meId} connected={connected} onBack={() => select(null)}
        onRead={markRead} onLocalMessage={onLocalMessage} registerHandler={registerHandler} />
        : <div className="zc-center muted zc-welcome"><MessageCircle size={56} /><b>Chào mừng đến với Cộng đồng</b><span className="small">Chọn một phòng hoặc hội thoại để bắt đầu trò chuyện</span></div>}
    </main>
  </div>;
}
