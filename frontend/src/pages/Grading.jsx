import { ChevronRight, ClipboardCheck, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHead, Spinner, useApi } from '../ui.jsx';

// Hàng chờ chấm: bài giao còn bài nộp chưa chốt điểm (chấm tay hoặc AI đề xuất rồi duyệt).
export default function Grading() {
  const queue = useApi('/v1/grading/queue');
  const nav = useNavigate();
  const items = queue.data || [];
  const todo = items.filter((x) => x.pending + x.review + x.ai_processing > 0);
  const rest = items.filter((x) => !(x.pending + x.review + x.ai_processing > 0));
  const Row = (x) => (
    <div className="list-item clickable" key={x.id} onClick={() => nav(`/assignments/${x.id}`)}>
      <div className="stat-ic tone-pink"><ClipboardCheck size={18} /></div>
      <div className="grow">
        <b>{x.title}</b>
        <div className="small muted">{x.class_name}{x.due_at ? ` · hạn ${fmtDateTime(x.due_at)}` : ''}</div>
        <div className="xs muted">{x.pending + x.review + x.ai_processing + x.graded}/{x.assigned} đã nộp · {x.graded} đã chấm</div>
      </div>
      {x.pending > 0 && <Badge tone="yellow">{x.pending} chờ chấm</Badge>}
      {x.review > 0 && <Badge tone="pink"><Sparkles size={12} /> {x.review} AI đề xuất</Badge>}
      {x.ai_processing > 0 && <Badge tone="sky">{x.ai_processing} AI đang chấm</Badge>}
      <ChevronRight size={18} />
    </div>
  );
  return (
    <div className="stack">
      <PageHead title="Chấm bài" sub="Chấm tay hoặc để AI chấm (đọc cả ảnh bài làm) rồi duyệt. Điểm chốt tự lên bảng điểm và báo cho học sinh, phụ huynh." />
      {queue.loading ? <Spinner /> : queue.error ? <ErrorBox error={queue.error} onRetry={queue.reload} /> : !items.length ? <Empty icon={ClipboardCheck} title="Chưa có bài giao nào" /> : <>
        {todo.length > 0 ? <div className="card list">{todo.map(Row)}</div> : <Empty icon={ClipboardCheck} title="Không còn bài cần chấm" />}
        {rest.length > 0 && <><b className="small muted">Các bài giao khác</b><div className="card list">{rest.map(Row)}</div></>}
      </>}
    </div>
  );
}
