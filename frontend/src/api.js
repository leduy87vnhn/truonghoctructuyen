// API client: tự gắn token, workspace hiện tại và ngôn ngữ vào mỗi request.
const BASE = import.meta.env.VITE_API_URL || '/api';
const TOKEN_KEY = 'tw.token';
const WS_KEY = 'tw.workspace';

const safe = (fn, fallback = null) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

export const store = {
  getToken: () => safe(() => localStorage.getItem(TOKEN_KEY)),
  setToken: (t) => safe(() => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))),
  getWs: () => safe(() => localStorage.getItem(WS_KEY)),
  setWs: (id) => safe(() => (id ? localStorage.setItem(WS_KEY, id) : localStorage.removeItem(WS_KEY))),
  getLang: () => safe(() => localStorage.getItem('tw.lang')) || 'vi',
  setLang: (l) => safe(() => localStorage.setItem('tw.lang', l)),
};

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

function headers(extra = {}) {
  const h = { 'Accept-Language': store.getLang(), ...extra };
  const token = store.getToken();
  if (token) h.Authorization = `Bearer ${token}`;
  const ws = store.getWs();
  if (ws) h['X-Workspace-Id'] = ws;
  return h;
}

export async function api(path, { method = 'GET', body, form } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: headers(form ? {} : { 'Content-Type': 'application/json' }),
      body: form || (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Network error');
  }
  if (res.status === 401) {
    onUnauthorized();
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.code || 'HTTP_' + res.status, data?.message, data?.details);
  return data;
}

api.get = (p) => api(p);
api.post = (p, body) => api(p, { method: 'POST', body: body ?? {} });
api.put = (p, body) => api(p, { method: 'PUT', body });
api.patch = (p, body) => api(p, { method: 'PATCH', body });
api.del = (p) => api(p, { method: 'DELETE' });
api.upload = (p, form) => api(p, { method: 'POST', form });
/** Tải file lớn có báo tiến độ (fetch không báo được tiến độ gửi): onProgress(0..100). */
api.uploadWithProgress = (p, form, onProgress) => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  xhr.open('POST', BASE + p);
  Object.entries(headers()).forEach(([k, v]) => xhr.setRequestHeader(k, v));
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
  xhr.onerror = () => reject(new ApiError(0, 'NETWORK_ERROR', 'Network error'));
  xhr.onload = () => {
    if (xhr.status === 401) onUnauthorized();
    let data = null;
    try { data = JSON.parse(xhr.responseText); } catch { /* không phải JSON (vd. 413 từ nginx) */ }
    if (xhr.status >= 200 && xhr.status < 300) resolve(data);
    else reject(new ApiError(xhr.status, data?.code || 'HTTP_' + xhr.status, data?.message || (xhr.status === 413 ? 'File quá lớn' : undefined), data?.details));
  };
  xhr.send(form);
});
// Gửi bản nháp khi tab/app chuyển nền hoặc đóng. keepalive cho phép trình duyệt
// hoàn tất request nhỏ ngay cả khi trang đang bị unload.
api.keepalivePut = (p, body) => fetch(BASE + p, {
  method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body), keepalive: true,
}).catch(() => null);

/** Tải file (Excel...) có kèm header xác thực. Trả về headers của phản hồi. */
export async function download(path, filename) {
  const res = await fetch(BASE + path, { headers: headers() });
  if (res.status === 401) onUnauthorized();
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.code || 'DOWNLOAD_FAILED', data?.message, data?.details);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return res.headers;
}
