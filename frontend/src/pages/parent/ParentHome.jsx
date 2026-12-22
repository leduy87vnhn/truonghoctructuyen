import { useEffect, useState } from 'react';
import { BookOpenCheck, Clapperboard, ClipboardList, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Empty, ErrorBox, PageHead, Spinner, useApi } from '../../ui.jsx';
import { AssignmentListItem } from '../student/LearnerAssignment.jsx';
import { ParentJoinCard } from './ParentClasses.jsx';
import IntroVideoButton from '../../components/IntroVideo.jsx';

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
        <ParentJoinCard onDone={children.reload} />
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row-wrap"><button className="btn btn-soft" onClick={() => nav('/self-study')}><BookOpenCheck size={16}/> Tự Ôn Tập</button><button className="btn btn-soft" onClick={() => nav('/cartoons')}><Clapperboard size={16}/> Bài Giảng Qua Phim</button><IntroVideoButton variant="link" /></div>
      <PageHead title={t('parent.nav.portal')} sub={children.data.find((x) => x.id === id)?.full_name} />
      <ChildSelect children={children} id={id} setId={setId} />
      {items.loading ? <Spinner /> : items.error ? (
        <ErrorBox error={items.error} onRetry={items.reload} />
      ) : !items.data?.length ? (
        <Empty icon={ClipboardList} title="Chưa có bài giao" />
      ) : (
        <div className="card list">
          {items.data.map((x) => <AssignmentListItem key={x.id} x={x} onClick={() => nav(`/s/assignments/${x.id}?child=${id}`)} />)}
        </div>
      )}
    </div>
  );
}

