import { useNavigate, useParams } from 'react-router-dom';
import { PageHead } from '../ui.jsx';
import { SharedExamCard } from './Exams.jsx';

/** Xem đề được chia sẻ / đã lưu theo mã đề: Lưu, Bỏ lưu, Sao chép để chỉnh sửa. */
export default function SharedExamView() {
  const { code } = useParams();
  const nav = useNavigate();
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <PageHead back="/exams" title={`Đề ${code}`} sub="Đề được chia sẻ bằng mã" />
      <SharedExamCard code={code} expanded onCopied={(r) => nav(`/exams/${r.id}`)} />
    </div>
  );
}
