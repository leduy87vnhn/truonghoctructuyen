import { useEffect, useState } from 'react';
import { useAuth } from '../auth.jsx';

const ROLE_LINE = {
  teacher: 'Chúc thầy cô một ngày giảng dạy hiệu quả!',
  parent: 'Cùng con học tập mỗi ngày.',
  student: 'Sẵn sàng học tập nào!',
};

/**
 * Hoạt cảnh chào mừng ngay sau khi đăng nhập: logo hiện lên kèm vòng sáng lan toả,
 * lời chào theo tên, thanh tải; rồi mờ dần để lộ màn hình bên trong. Bấm để bỏ qua.
 */
export default function WelcomeSplash() {
  const { welcome, clearWelcome, user } = useAuth();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!welcome) return undefined;
    setLeaving(false);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const show = reduced ? 600 : 1900;
    const t1 = setTimeout(() => setLeaving(true), show);
    const t2 = setTimeout(() => clearWelcome(), show + 550);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [welcome, clearWelcome]);
  if (!welcome) return null;
  const skip = () => { setLeaving(true); setTimeout(clearWelcome, 300); };
  const name = (user?.full_name || '').trim().split(/\s+/).slice(-1)[0];
  return (
    <div className={`welcome-splash ${leaving ? 'leaving' : ''}`} onClick={skip} role="status" aria-live="polite">
      <div className="welcome-glow" />
      <div className="welcome-center">
        <div className="welcome-logo-wrap">
          <span className="welcome-ring" />
          <span className="welcome-ring r2" />
          <img className="welcome-logo" src="/icon-512.png" alt="Lớp Học Trực Tuyến" width="168" height="168" />
        </div>
        <div className="welcome-brand">Lớp Học <span>Trực Tuyến</span></div>
        <div className="welcome-hello">Xin chào{name ? `, ${name}` : ''}! 👋</div>
        <div className="welcome-sub">{ROLE_LINE[user?.account_type] || 'Đang chuẩn bị không gian của bạn…'}</div>
        <div className="welcome-bar"><span /></div>
      </div>
    </div>
  );
}
