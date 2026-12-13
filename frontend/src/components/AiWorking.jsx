import { useEffect, useState } from 'react';

const DEFAULT_STEPS = [
  'Đang phân tích yêu cầu và phạm vi kiến thức…',
  'Đang soạn câu hỏi theo mức độ nhận thức…',
  'Đang giải từng câu để tính đáp án…',
  'Đang viết lời giải và chia điểm cho câu tự luận…',
  'Đang kiểm tra lại đáp án và trình bày…',
];

/**
 * Hoạt cảnh chờ khi AI đang làm việc (sinh câu hỏi / đề): logo nhún nhảy, vòng quỹ đạo,
 * các bước đang làm lần lượt hiện lên, đồng hồ đếm thời gian.
 */
export default function AiWorking({ open, title = 'AI đang soạn đề', steps = DEFAULT_STEPS, hint = 'Thường mất 30–90 giây. Vui lòng không đóng trang.' }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    setSec(0);
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [open]);
  if (!open) return null;
  const step = Math.min(steps.length - 1, Math.floor(sec / 9));
  const progress = Math.min(94, 8 + Math.floor(sec * 1.35));
  return (
    <div className="ai-working" role="status" aria-live="polite">
      <div className="ai-working-card">
        <div className="ai-orbit">
          <span className="ai-orbit-ring" />
          <span className="ai-orbit-dot d1" /><span className="ai-orbit-dot d2" /><span className="ai-orbit-dot d3" />
          <img src="/icon-192.png" alt="" className="ai-orbit-logo" />
        </div>
        <b className="ai-working-title">{title}<span className="ai-dots"><i>.</i><i>.</i><i>.</i></span></b>
        <div className="ai-progress" aria-label={`Đã xử lý khoảng ${progress}%`}>
          <span style={{ width: `${progress}%` }} />
        </div>
        <div className="xs muted">Đang xử lý khoảng {progress}%</div>
        <ul className="ai-steps">
          {steps.map((s, i) => (
            <li key={s} className={i < step ? 'done' : i === step ? 'active' : ''}>
              <span className="ai-step-mark">{i < step ? '✓' : i === step ? '' : '•'}</span>{s}
            </li>
          ))}
        </ul>
        <div className="xs muted">{hint} · Đã chờ {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</div>
      </div>
    </div>
  );
}
