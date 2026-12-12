import { useEffect, useState } from 'react';
import { MessageCircle, Search, UserMinus, UserPlus } from 'lucide-react';
import { api } from '../api.js';
import { AsyncButton, Avatar, Badge, Spinner, useApi, useErrorText, useToast } from '../ui.jsx';

const TYPE = { teacher: 'Giáo viên', parent: 'Phụ huynh', student: 'Học sinh' };

/**
 * Bạn bè trong Tin nhắn: kết bạn bằng email / SĐT, đồng ý / từ chối lời mời,
 * nhắn tin riêng với bạn bè hoặc người cùng lớp.
 */
export default function FriendsPanel({ onOpenDm, onCountChange }) {
  const data = useApi('/chat/friends');
  const [contact, setContact] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const toast = useToast();
  const errText = useErrorText();
  const d = data.data || { friends: [], incoming: [], outgoing: [] };
  useEffect(() => { onCountChange?.(d.incoming.length); }, [d.incoming.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => { api.get(`/chat/contacts?q=${encodeURIComponent(q.trim())}`).then(setFound).catch(() => setFound([])); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const invite = async () => {
    try {
      const r = await api.post('/chat/friends/requests', { contact });
      toast.success(r.status === 'ACCEPTED' ? `Đã kết bạn với ${r.user.full_name}.` : `Đã gửi lời mời kết bạn tới ${r.user.full_name}.`);
      setContact(''); data.reload();
    } catch (e) { toast.error(errText(e)); }
  };
  const decide = async (id, decision) => { try { await api.post(`/chat/friends/requests/${id}/${decision}`); data.reload(); } catch (e) { toast.error(errText(e)); } };
  const unfriend = async (userId) => { try { await api.del(`/chat/friends/${userId}`); data.reload(); } catch (e) { toast.error(errText(e)); } };

  const Person = ({ p, children }) => (
    <div className="row" style={{ padding: '8px 4px', gap: 8 }}>
      <Avatar name={p.full_name} size="sm" />
      <div className="grow" style={{ minWidth: 0 }}><div className="small bold truncate">{p.full_name}</div><div className="xs muted">{TYPE[p.account_type] || ''}</div></div>
      {children}
    </div>
  );

  return (
    <div className="stack-sm" style={{ padding: 10, overflowY: 'auto' }}>
      <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); if (contact.trim().length >= 3) invite(); }}>
        <b className="small row"><UserPlus size={15} /> Kết bạn</b>
        <input className="input" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Email hoặc số điện thoại của bạn ấy" />
        <AsyncButton className="btn btn-primary btn-sm" onClick={invite} disabled={contact.trim().length < 3}>Gửi lời mời</AsyncButton>
      </form>

      {d.incoming.length > 0 && (
        <div className="stack-sm">
          <b className="small">Lời mời kết bạn <Badge tone="pink">{d.incoming.length}</Badge></b>
          {d.incoming.map((x) => (
            <Person key={x.id} p={x}>
              <AsyncButton className="btn btn-primary btn-sm" onClick={() => decide(x.id, 'accept')}>Đồng ý</AsyncButton>
              <AsyncButton className="btn btn-ghost btn-sm" onClick={() => decide(x.id, 'decline')}>Từ chối</AsyncButton>
            </Person>
          ))}
        </div>
      )}

      <div className="stack-sm">
        <b className="small row"><MessageCircle size={15} /> Nhắn tin mới</b>
        <div className="input-icon"><Search size={16} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm bạn bè, người cùng lớp…" /></div>
        {found === null ? <Spinner small /> : found.length === 0 ? <div className="xs muted">Chưa có ai. Hãy kết bạn bằng email / số điện thoại.</div> : found.map((p) => (
          <Person key={p.id} p={p}>
            {p.is_friend && <Badge tone="green">Bạn bè</Badge>}
            <AsyncButton className="btn btn-soft btn-sm" onClick={() => onOpenDm(p.id)}>Nhắn tin</AsyncButton>
          </Person>
        ))}
      </div>

      <div className="stack-sm">
        <b className="small">Bạn bè ({d.friends.length})</b>
        {data.loading ? <Spinner small /> : d.friends.length === 0 ? <div className="xs muted">Chưa có bạn bè.</div> : d.friends.map((x) => (
          <Person key={x.id} p={x}>
            <AsyncButton className="btn btn-soft btn-sm" onClick={() => onOpenDm(x.user_id)}>Nhắn tin</AsyncButton>
            <AsyncButton className="btn btn-ghost btn-icon btn-sm" onClick={() => unfriend(x.user_id)} title="Huỷ kết bạn"><UserMinus size={15} /></AsyncButton>
          </Person>
        ))}
      </div>

      {d.outgoing.length > 0 && (
        <div className="stack-sm">
          <b className="small muted">Đã gửi lời mời</b>
          {d.outgoing.map((x) => (
            <Person key={x.id} p={x}><AsyncButton className="btn btn-ghost btn-sm" onClick={() => unfriend(x.user_id)}>Huỷ</AsyncButton></Person>
          ))}
        </div>
      )}
    </div>
  );
}
