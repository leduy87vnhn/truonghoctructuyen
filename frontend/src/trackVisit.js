// Ghi nhận lượt truy cập trang chủ (ẩn danh) cho quản trị.
// - ID thiết bị ngẫu nhiên lưu trong localStorage, không chứa thông tin cá nhân.
// - Chỉ gửi 1 lần mỗi lần tải trang; server tự gộp theo khung giờ nên F5 nhiều không tăng số.
// - Nếu đang đăng nhập, gửi kèm token (cùng key với api.js) để server phân loại
//   "thành viên" thay vì "khách vãng lai"; server chỉ giải mã JWT để lấy id.
// - Mọi lỗi đều bị bỏ qua im lặng — thống kê không bao giờ được ảnh hưởng trải nghiệm người dùng.
const VISITOR_KEY = 'tw.visitor';
const SENT_KEY = 'tw.visitSent'; // mốc thời gian lần gửi gần nhất của tab này
const TOKEN_KEY = 'tw.token'; // dùng chung với api.js (store.getToken)

/** Token đăng nhập hiện tại, nếu có. */
function token() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

/** Đang ở khu vực quản trị? Không đếm lượt truy cập của admin. */
function isAdminPath() {
  const p = (window.location.pathname || '').toLowerCase();
  return p === '/admin' || p.startsWith('/admin/') || p.startsWith('/admin.');
}

/** ID ẩn danh ổn định của thiết bị (64 ký tự hex), tạo mới nếu chưa có. */
function visitorId() {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)
        .replace(/-/g, '')
        .slice(0, 64);
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

/**
 * Gửi 1 lượt truy cập. Gọi từ component gốc của trang chủ.
 * @param {string} [path] Đường dẫn hiển thị, mặc định là đường dẫn hiện tại.
 */
export function trackVisit(path) {
  try {
    const url = `${import.meta.env.VITE_API_URL || '/api'}/site/visit`;
    const p = path || window.location.pathname;
    const id = visitorId();
    const t = token();

    // sendBeacon không chặn việc điều hướng/đóng tab; nhưng không set được header
    // nên ID thiết bị và token đưa qua body (server đọc cả header lẫn body).
    if (navigator.sendBeacon) {
      const body = JSON.stringify({ path: p, ...(id ? { visitor_id: id } : {}), ...(t ? { token: t } : {}) });
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(url, blob)) return;
    }
    const headers = { 'Content-Type': 'application/json', ...(id ? { 'x-visitor-id': id } : {}) };
    if (t) headers.Authorization = `Bearer ${t}`;
    fetch(url, {
      method: 'POST',
      keepalive: true,
      headers,
      body: JSON.stringify({ path: p }),
    }).catch(() => {});
  } catch {
    /* bỏ qua hoàn toàn */
  }
}

/** Ghi nhận mỗi lần người dùng click để mở video; độc lập với lượt truy cập. */
export function trackVideoView(path) {
  try {
    const url = `${import.meta.env.VITE_API_URL || '/api'}/site/video-view`;
    const body = JSON.stringify({ path: path || window.location.pathname, visitor_id: visitorId(), token: token() });
    const blob = new Blob([body], { type: 'application/json' });
    if (navigator.sendBeacon?.(url, blob)) return;
    fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body }).catch(() => {});
  } catch { /* bỏ qua */ }
}

/**
 * Hook-like helper: gọi trackVisit 1 lần theo mỗi lần tải trang.
 * Dùng sessionStorage SENT_KEY để StrictMode (double render) không gửi trùng.
 */
export function useVisitTracking() {
  // Trang quản trị không tính vào lượt truy cập.
  if (isAdminPath()) return;
  try {
    if (sessionStorage.getItem(SENT_KEY)) return;
    sessionStorage.setItem(SENT_KEY, String(Date.now()));
  } catch {
    /* sessionStorage bị chặn (private mode) — vẫn cứ gửi */
  }
  trackVisit();
}
