import { useEffect, useState } from 'react';
import { ChevronRight, ClipboardList, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHead, Spinner, useApi } from '../../ui.jsx';

export function useChild() {
  const children = useApi('/parent/children');
  const [id, setId] = useState('');
  useEffect(() => {
    if (!id && children.data?.length) setId(children.data[0].id);
  }, [children.data, id]);
  return { children, id, setId };
}

export function ChildSelect({ children, id, setId }) {
  const { t } = useTranslation();
  if (!children.data?.length) return null;
  return (
    <select className="select" value={id} onChange={(e) => setId(e.target.value)}>
      {children.data.map((x) => (
        <option key={x.id} value={x.id}>{x.full_name} · {x.student_code}</option>
      ))}
    </select>
  );
}

export default function ParentHome() {
  const { t } = useTranslation();
  const { children, id, setId } = useChild();
  const items = useApi(id ? `/parent/children/${id}/assignments` : null, [id]);
  const nav = useNavigate();

  if (children.loading) return <Spinner />;
  if (children.error) return <ErrorBox error={children.error} />;

  if (!children.data?.length) {
    return (
      <div className="stack">
        <PageHead title={t('parent.nav.portal')} />
        <Empty icon={Users} title={t('parent.noChildren')} desc={t('parent.noChildrenHint')} />
      </div>
    );
  }

  return (
    <div className="stack">
      <PageHead title={t('parent.nav.portal')} sub={children.data.find((x) => x.id === id)?.full_name} />
      <ChildSelect children={children} id={id} setId={setId} />
      {items.loading ? <Spinner /> : items.error ? (
        <ErrorBox error={items.error} onRetry={items.reload} />
      ) : !items.data?.length ? (
        <Empty icon={ClipboardList} title="Chưa có bài giao" />
      ) : (
        <div className="card list">
          {items.data.map((x) => (
            <div className="list-item clickable" key={x.id} onClick={() => nav(`/s/assignments/${x.id}`)}>
              <div className="grow">
                <b>{x.title}</b>
                <div className="small muted">{x.class_name} · {x.subject_name}</div>
                <div className="xs muted">{x.due_at ? `Hạn ${fmtDateTime(x.due_at)}` : 'Không có hạn'}</div>
              </div>
              <Badge>{x.recipient_status}</Badge>
              <ChevronRight size={18} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

