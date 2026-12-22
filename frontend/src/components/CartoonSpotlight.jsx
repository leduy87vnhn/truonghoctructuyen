import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Clapperboard, PlayCircle } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useApi } from '../ui.jsx';

/** Khối nổi bật "Bài Giảng Qua Phim" ở trang Tổng quan: giới thiệu + các tập mới nhất. */
export default function CartoonSpotlight() {
  const { screenEnabled } = useAuth();
  const nav = useNavigate();
  const { data } = useApi(screenEnabled('cartoon_lessons') ? '/cartoons/featured?limit=4' : null, []);
  if (!screenEnabled('cartoon_lessons')) return null;
  const items = data?.items || [];
  return (
    <div className="cartoon-spot">
      <div className="cartoon-spot-head">
        <div className="cartoon-spot-ic"><Clapperboard size={30} /></div>
        <div className="grow">
          <div className="row" style={{ gap: 8 }}>
            <h2 style={{ margin: 0 }}>Bài Giảng Qua Phim</h2>
            <span className="cartoon-spot-new">MỚI</span>
          </div>
          <div className="small" style={{ opacity: 0.95 }}>
            Phim hoạt hình bài giảng theo chương trình GDPT 2018, nhân vật Việt Nam gần gũi, có câu hỏi để học sinh trả lời. Chiếu trên lớp hoặc gửi phụ huynh cho con xem ở nhà.
          </div>
        </div>
        <button className="btn cartoon-spot-btn" onClick={() => nav('/cartoons')}>
          Xem tất cả{data?.total ? ` (${data.total} tập)` : ''} <ChevronRight size={16} />
        </button>
      </div>
      {items.length > 0 && (
        <div className="cartoon-spot-list">
          {items.map((ep) => (
            <Link key={ep.id} to={`/cartoons/${ep.id}`} className="cartoon-spot-item">
              <div className="cartoon-thumb">
                {ep.thumbnail_url ? <img src={ep.thumbnail_url} alt={ep.title} loading="lazy" /> : <div className="cartoon-thumb-empty"><Clapperboard size={28} /></div>}
                <span className="cartoon-ep">Tập {ep.episode_no}</span>
                <PlayCircle className="cartoon-play" size={40} />
              </div>
              <div className="cartoon-spot-cap">
                <b>{ep.title}</b>
                <span className="xs">{ep.subject_name} · Lớp {ep.grade_level}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
