// Hiển thị gói tài khoản (Standard / Plus / Pro) và số ngày còn lại.
// Mã gói trong CSDL vẫn là FREE / VIP / SUPER_VIP; luôn hiển thị qua PLAN_LABEL.
import { Crown, Star } from 'lucide-react';
import { fmtDate } from '../ui.jsx';

export const PLAN_LABEL = { FREE: 'Standard', VIP: 'Plus', SUPER_VIP: 'Pro' };
export const planLabel = (code, fallback) => PLAN_LABEL[code] || fallback || code;
const PLAN_STYLE = {
  FREE: { background: 'var(--gray-100, #f1f5f9)', color: 'var(--muted, #475569)' },
  VIP: { background: '#fff4d6', color: '#9a6700' },
  SUPER_VIP: { background: '#f3e8ff', color: '#7e22ce' },
};
/** Ngày còn lại tính từ ends_at (làm tròn lên); null khi gói không có hạn (Standard). */
export function daysLeft(plan) {
  if (plan?.days_left != null) return Number(plan.days_left);
  if (!plan?.ends_at) return null;
  return Math.max(0, Math.ceil((new Date(plan.ends_at).getTime() - Date.now()) / 86400000));
}
/** Sắp hết hạn: còn 14 ngày trở xuống. */
export const expiringSoon = (plan) => { const d = daysLeft(plan); return d != null && d <= 14; };

export function PlanBadge({ plan, size = 'sm' }) {
  const code = plan?.code || 'FREE';
  const Icon = code === 'FREE' ? Star : Crown;
  const pad = size === 'xs' ? '1px 7px' : '3px 10px';
  return (
    <span style={{ ...PLAN_STYLE[code], display: 'inline-flex', alignItems: 'center', gap: 4, padding: pad, borderRadius: 999, fontWeight: 700, fontSize: size === 'xs' ? 11 : 12, whiteSpace: 'nowrap' }}>
      <Icon size={size === 'xs' ? 11 : 13} /> {PLAN_LABEL[code] || plan?.name || code}
    </span>
  );
}

/** "Còn 23 ngày · đến 04/01/2027" hoặc "Không giới hạn thời gian" cho gói Standard. */
export function PlanRemaining({ plan, className = 'xs muted' }) {
  const d = daysLeft(plan);
  if (d == null) return <span className={className}>{plan?.code && plan.code !== 'FREE' ? 'Vĩnh viễn' : 'Không giới hạn thời gian'}</span>;
  return (
    <span className={className} style={expiringSoon(plan) ? { color: 'var(--red)', fontWeight: 600 } : undefined}>
      {d === 0 ? 'Hết hạn hôm nay' : `Còn ${d} ngày`} · đến {fmtDate(plan.ends_at)}
    </span>
  );
}
