import { BookOpenCheck, Camera, Clapperboard, MessageCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import IntroVideoButton from './IntroVideo.jsx';

export default function LearnerQuickActions() {
  const { screenEnabled } = useAuth();
  const navigate = useNavigate();
  const actions = [
    { key: 'self_study', to: '/self-study', icon: BookOpenCheck, label: 'Tự Ôn Tập', title: 'Làm đề ôn tập theo lớp và môn học' },
    { key: 'cartoon_lessons', to: '/cartoons', icon: Clapperboard, label: 'Bài Giảng Qua Phim', title: 'Xem bài giảng bằng phim' },
    { key: 'ai_self_grade', to: '/self-grade', icon: Camera, label: 'AI chấm bài', title: 'Tải ảnh bài làm để AI chấm thử' },
    { key: 'chat', to: '/chat', icon: MessageCircle, label: 'Cộng đồng', title: 'Trò chuyện trong các nhóm cộng đồng và lớp học' },
  ].filter(({ key }) => screenEnabled(key));

  return <div className="card stack-sm">
    <h3>Thao tác nhanh</h3>
    <div className="row-wrap">
      {actions.map(({ to, icon: Icon, label, title }) => <button key={to} className="btn btn-soft" title={title} onClick={() => navigate(to)}><Icon size={16} /> {label}</button>)}
      <IntroVideoButton variant="link" />
    </div>
  </div>;
}
