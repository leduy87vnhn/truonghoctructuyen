import { BookOpenCheck, Clapperboard, ClipboardList } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Empty, ErrorBox, PageHead, Spinner, useApi } from '../../ui.jsx';
import { AssignmentListItem } from './LearnerAssignment.jsx';
import IntroVideoButton from '../../components/IntroVideo.jsx';

export default function StudentHome() {
  const items = useApi('/v1/portal/assignments');
  const nav = useNavigate();
  const todo = (items.data || []).filter((x) => !Number(x.current_revision));
  const done = (items.data || []).filter((x) => Number(x.current_revision));
  return (
    <div className="stack">
      <div className="row-wrap"><button className="btn btn-soft" onClick={() => nav('/self-study')}><BookOpenCheck size={16}/> Tự Ôn Tập</button><button className="btn btn-soft" onClick={() => nav('/cartoons')}><Clapperboard size={16}/> Bài Giảng Qua Phim</button><IntroVideoButton variant="link" /></div>
      <PageHead title="Bài tập của tôi" sub={items.data ? `${todo.length} bài chưa nộp · ${done.length} bài đã nộp` : null} />
      {items.loading ? <Spinner /> : items.error ? <ErrorBox error={items.error} onRetry={items.reload} /> : !items.data?.length ? (
        <Empty icon={ClipboardList} title="Chưa có bài tập" desc="Vào mục Lớp học để tham gia lớp bằng mã lớp giáo viên gửi." />
      ) : (
        <div className="card list">{[...todo, ...done].map((x) => <AssignmentListItem key={x.id} x={x} onClick={() => nav(`/s/assignments/${x.id}`)} />)}</div>
      )}
    </div>
  );
}
