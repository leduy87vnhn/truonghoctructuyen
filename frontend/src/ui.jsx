import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Inbox, X } from 'lucide-react';
import { api } from './api.js';

// ============ Helpers ============
const PALETTE = ['#6366F1', '#F97316', '#10B981', '#EC4899', '#0EA5E9', '#8B5CF6', '#F59E0B', '#14B8A6', '#EF4444'];
export function colorFor(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const CLASS_COLORS = PALETTE;

export function initials(name = '') {
  const parts = name.trim().split(/\s+/);
  if (!parts[0]) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function useErrorText() {
  const { t } = useTranslation();
  return (err) => {
    if (!err) return '';
    const code = err.code || 'UNKNOWN';
    const reason = err.details?.reason || err.message || '';
    return t(`errors.${code}`, { defaultValue: err.message || t('errors.UNKNOWN'), reason, interpolation: { escapeValue: false } });
  };
}

export function fmtDate(d, lang = 'vi') {
  if (!d) return '';
  return new Date(d).toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN');
}
export function fmtDateTime(d, lang = 'vi') {
  if (!d) return '';
  return new Date(d).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}
export const fmtScore = (n) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));

/** datetime-local value <-> ISO */
export const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

// ============ Data hook ============
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: !!path });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api.get(path);
      if (my === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (my === seq.current) setState({ data: null, error, loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  // Refresh không hiện loading (dùng khi polling dữ liệu nền, vd. AI đang chấm bài).
  const loadQuiet = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    try {
      const data = await api.get(path);
      if (my === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (my === seq.current) setState((s) => ({ ...s, error, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return { ...state, reload: load, reloadQuiet: loadQuiet, setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })) };
}

// ============ Toast ============
const ToastCtx = createContext(null);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((type, text) => {
    const id = Math.random();
    setItems((x) => [...x, { id, type, text }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3500);
  }, []);
  const api = useRef({ success: (t) => push('success', t), error: (t) => push('error', t), info: (t) => push('info', t) });
  return (
    <ToastCtx.Provider value={api.current}>
      {children}
      <div className="toasts">
        {items.map((i) => (
          <div key={i.id} className={`toast ${i.type}`}>{i.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ============ Confirm ============
const ConfirmCtx = createContext(null);
export function ConfirmProvider({ children }) {
  const [req, setReq] = useState(null);
  const { t } = useTranslation();
  const confirm = useCallback((opts) => new Promise((resolve) => setReq({ ...opts, resolve })), []);
  const close = (v) => {
    req?.resolve(v);
    setReq(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal open={!!req} onClose={() => close(false)} title={req?.title || t('common.confirm')}>
        <p className="muted">{req?.message}</p>
        <div className="modal-foot">
          <button className="btn" onClick={() => close(false)}>{t('common.cancel')}</button>
          <button className={`btn ${req?.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => close(true)}>
            {req?.confirmText || t('common.ok')}
          </button>
        </div>
      </Modal>
    </ConfirmCtx.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmCtx);

// ============ Components ============
export function Modal({ open, onClose, title, children, size }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${size === 'lg' ? 'modal-lg' : ''}`} role="dialog" aria-modal="true">
        <div className="sheet-handle" />
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost btn-icon btn-sm" title="Đóng cửa sổ" onClick={onClose} aria-label="close">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Spinner = ({ small }) => <div className={`spinner ${small ? 'spinner-sm' : ''}`} />;

export function Empty({ icon: Icon = Inbox, title, desc, action }) {
  return (
    <div className="empty">
      <div className="empty-ic"><Icon size={30} /></div>
      <h3 style={{ color: 'var(--text)' }}>{title}</h3>
      {desc && <p className="small mt-1">{desc}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  const errText = useErrorText();
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <div className="form-error row between">
      <span>{errText(error)}</span>
      {onRetry && <button className="btn btn-sm" onClick={onRetry}>{t('common.retry')}</button>}
    </div>
  );
}

export function PageHead({ title, sub, back, actions }) {
  const nav = useNavigate();
  const { t } = useTranslation();
  return (
    <div>
      {back && (
        <button className="back" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
          <ArrowLeft size={16} /> {t('common.back')}
        </button>
      )}
      <div className="page-head">
        <div className="grow">
          <h1>{title}</h1>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {actions && <div className="row-wrap">{actions}</div>}
      </div>
    </div>
  );
}

/**
 * Cuộn ngang một hàng tab bằng chuột trên máy tính: lăn chuột, giữ chuột rồi kéo,
 * và trả về trạng thái hai mép để hiện nút mũi tên khi còn tab bị khuất.
 */
export function useHorizontalScroll(deps = []) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (el) setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    update();
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    // Giữ chuột trái và kéo: chỉ áp dụng cho chuột (màn hình cảm ứng đã tự vuốt được).
    let drag = null;
    const onDown = (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || el.scrollWidth <= el.clientWidth) return;
      drag = { x: e.clientX, left: el.scrollLeft, moved: false };
    };
    const onMove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      drag.moved = true;
      el.classList.add('dragging');
      el.scrollLeft = drag.left - dx;
    };
    const onUp = () => {
      if (drag?.moved) {
        // Vừa kéo xong thì bỏ qua cú click, để không vô tình chuyển tab.
        const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        el.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 0);
      }
      el.classList.remove('dragging');
      drag = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('resize', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const scrollBy = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: 'smooth' });
  return { ref, edge, update, scrollBy };
}

export function Tabs({ tabs, value, onChange }) {
  const { ref, edge, update, scrollBy } = useHorizontalScroll([tabs.length]);
  // Cuộn ngang để tab đang chọn luôn hiển thị
  useEffect(() => {
    const box = ref.current;
    const el = box?.querySelector('.tab.active');
    if (box && el && (el.offsetLeft < box.scrollLeft || el.offsetLeft + el.offsetWidth > box.scrollLeft + box.clientWidth)) {
      box.scrollLeft = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
    }
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="subject-tabs">
      {edge.left && <button type="button" className="subject-tabs-arrow left" onClick={() => scrollBy(-1)} aria-label="Cuộn trái"><ChevronLeft size={18} /></button>}
      <div className="tabs" role="tablist" ref={ref} onScroll={update}>
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={value === t.key} className={`tab ${value === t.key ? 'active' : ''}`} onClick={() => onChange(t.key)}>
            {t.icon && <t.icon size={16} />}
            {t.label}
            {t.badge ? <span className="badge">{t.badge}</span> : null}
          </button>
        ))}
      </div>
      {edge.right && <button type="button" className="subject-tabs-arrow right" onClick={() => scrollBy(1)} aria-label="Cuộn phải"><ChevronRight size={18} /></button>}
    </div>
  );
}

export function Avatar({ name, src, size }) {
  // Có ảnh đại diện thì hiển thị ảnh; chưa có mới hiện chữ tắt của tên.
  if (src) {
    return <img className={`avatar ${size === 'sm' ? 'avatar-sm' : ''}`} src={src} alt={name || ''} />;
  }
  return (
    <div className={`avatar ${size === 'sm' ? 'avatar-sm' : ''}`} style={{ background: colorFor(name) }}>
      {initials(name)}
    </div>
  );
}

export function ClassChip({ name, color }) {
  const label = (name || '').replace(/^(toán|văn|anh|lý|hóa|sinh|math|english)\s*/i, '').slice(0, 4) || initials(name);
  return <div className="class-chip" style={{ background: color || colorFor(name) }}>{label}</div>;
}

export const Badge = ({ tone = 'gray', children }) => <span className={`badge tone-${tone}`}>{children}</span>;

const SUB_TONES = { in_progress: 'gray', submitted: 'orange', ai_processing: 'sky', ai_suggested: 'primary', graded: 'green', none: 'gray' };
export function SubmissionBadge({ status }) {
  const { t } = useTranslation();
  return <Badge tone={SUB_TONES[status || 'none']}>{t(`submission.status.${status || 'none'}`)}</Badge>;
}

const EXAM_TONES = { draft: 'gray', pending_review: 'yellow', published: 'green', archived: 'gray' };
export function ExamStatusBadge({ status }) {
  const { t } = useTranslation();
  return <Badge tone={EXAM_TONES[status]}>{t(`exam.status.${status}`)}</Badge>;
}

export function Field({ label, children, hint, required }) {
  return (
    <div className="field">
      {label && <label>{label}{required && <span className="req" aria-hidden="true"> *</span>}</label>}
      {children}
      {hint && <span className="xs muted">{hint}</span>}
    </div>
  );
}

export function StatCard({ icon: Icon, value, label, tone = 'primary', onClick, title }) {
  return (
    <div className={`card stat ${onClick ? 'clickable' : ''}`} onClick={onClick} title={title}>
      <div className={`stat-ic tone-${tone}`}><Icon size={20} /></div>
      <div className="stat-val">{value ?? '—'}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function Lightbox({ src, onClose }) {
  if (!src) return null;
  return (
    <div className="lightbox" onClick={onClose}>
      <img src={src} alt="" />
    </div>
  );
}

export function Progress({ value }) {
  return (
    <div className="progress">
      <div style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} />
    </div>
  );
}

/** Nút có trạng thái loading tự động khi onClick trả về Promise */
export function AsyncButton({ onClick, children, className = 'btn', disabled, ...rest }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={className}
      disabled={busy || disabled}
      onClick={async (e) => {
        setBusy(true);
        try {
          await onClick?.(e);
        } finally {
          setBusy(false);
        }
      }}
      {...rest}
    >
      {busy ? <Spinner small /> : null}
      {children}
    </button>
  );
}
