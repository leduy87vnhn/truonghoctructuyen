import { useEffect, useRef, useState } from 'react';

const SCAN_MS = 3600; // thời gian quét một trang (khớp với animation .scan-line trong styles.css)

export const GRADING_STEPS = [
  'Đang nhận diện các trang bài làm…',
  'Đang đọc chữ viết tay, công thức và hình vẽ…',
  'Đang đối chiếu với đề bài và đáp án…',
  'Đang chấm điểm từng câu…',
  'Đang viết nhận xét và phân tích lỗi sai…',
];

// Vị trí các ô "AI vừa nhận ra" chớp lên khi tia quét đi qua (theo % trang).
const MARKS = [
  { top: 12, left: 8, w: 46, h: 7 },
  { top: 27, left: 14, w: 62, h: 9 },
  { top: 45, left: 6, w: 38, h: 8 },
  { top: 58, left: 40, w: 50, h: 10 },
  { top: 76, left: 10, w: 56, h: 8 },
];

/**
 * Hoạt cảnh khi AI chấm bài: lần lượt lấy từng trang bài làm, một tia quét chạy từ trên xuống
 * (phần đã quét được phủ màu), các vùng chữ được "khoanh" lại khi tia đi qua; kèm các bước, tiến độ, đồng hồ.
 * images rỗng (bài làm dạng chữ) → hiển thị một trang giấy minh hoạ.
 */
export default function AiScanning({ open, images = [], title = 'AI đang đọc và chấm bài', steps = GRADING_STEPS, hint = 'Thường mất khoảng 30–90 giây. Vui lòng không đóng trang.' }) {
  const [sec, setSec] = useState(0);
  const [page, setPage] = useState(0);
  const [round, setRound] = useState(0); // số lượt quét đã xong (để đánh dấu trang đã đọc)
  const started = useRef(0);
  const pages = images.length ? images : [null];

  useEffect(() => {
    if (!open) return undefined;
    setSec(0); setPage(0); setRound(0); started.current = Date.now();
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [open]);

  if (!open) return null;

  // Hết một lượt quét → sang trang kế tiếp (đủ SCAN_MS kể cả khi trình duyệt tắt hiệu ứng chuyển động).
  const nextPage = () => {
    const wait = Math.max(0, SCAN_MS - (Date.now() - started.current));
    setTimeout(() => {
      started.current = Date.now();
      setRound((r) => r + 1);
      setPage((p) => (p + 1) % pages.length);
    }, wait);
  };

  const step = Math.min(steps.length - 1, Math.floor(sec / 12));
  const progress = Math.min(94, 6 + Math.floor(sec * 1.1));
  const src = pages[page];

  return (
    <div className="ai-working" role="status" aria-live="polite">
      <div className="ai-working-card ai-scan-card">
        <div className="scan-stage">
          <div className="scan-page" key={`${page}-${round}`}>
            {src ? <img src={src} alt={`Trang ${page + 1}`} /> : (
              <div className="scan-paper" aria-hidden="true">
                {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ width: `${55 + ((i * 37) % 40)}%` }} />)}
              </div>
            )}
            <span className="scan-read" />
            {MARKS.map((m, i) => (
              <span key={i} className="scan-mark" style={{ top: `${m.top}%`, left: `${m.left}%`, width: `${m.w}%`, height: `${m.h}%`, animationDelay: `${(m.top / 100) * SCAN_MS}ms` }} />
            ))}
            <span className="scan-line" onAnimationEnd={nextPage} />
          </div>
          {pages.length > 1 && <span className="scan-chip">Trang {page + 1}/{pages.length}</span>}
        </div>
        {pages.length > 1 && (
          <div className="scan-thumbs">
            {pages.map((u, i) => (
              <span key={i} className={i === page ? 'active' : (round >= pages.length || i < page) ? 'done' : ''}>
                <img src={u} alt="" />
              </span>
            ))}
          </div>
        )}
        <b className="ai-working-title">{title}<span className="ai-dots"><i>.</i><i>.</i><i>.</i></span></b>
        <div className="ai-progress" aria-label={`Đã xử lý khoảng ${progress}%`}><span style={{ width: `${progress}%` }} /></div>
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
