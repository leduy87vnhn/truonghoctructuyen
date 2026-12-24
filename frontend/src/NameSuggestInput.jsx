import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

/**
 * Ô nhập tên học sinh có gợi ý search-like (gọi API suggest của backend).
 * - `fetchSuggestions(q)` trả về Promise<mảng {id, full_name, ...}>.
 * - Chọn gợi ý sẽ set giá trị ô nhập và gọi `onPick(item)`.
 */
export function NameSuggestInput({ value, onChange, onPick, placeholder, fetchSuggestions, minChars = 2, disabled }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    if (!value || value.trim().length < minChars) { setItems([]); setOpen(false); return; }
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetchSuggestions(value.trim());
        const list = r.students || r || [];
        setItems(list.filter((x) => x.full_name.toLowerCase() !== value.trim().toLowerCase()));
        setOpen(true);
      } catch { setItems([]); } finally { setLoading(false); }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [value]);

  useEffect(() => {
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <input className="input" value={value} disabled={disabled} placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); }} />
      {open && items.length > 0 && (
        <div className="card" style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', maxHeight: 240, overflowY: 'auto', padding: 4 }}>
          {items.map((x) => (
            <div key={x.id} className="small" style={{ padding: '8px 10px', cursor: 'pointer', borderRadius: 6 }}
              onMouseDown={(e) => { e.preventDefault(); onChange(x.full_name); setOpen(false); onPick?.(x); }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface, #f2f4f8)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}>
              <b>{x.full_name}</b>
              {x.student_code ? <span className="muted"> · {x.student_code}</span> : null}
              {x.is_guest ? <span className="muted"> (dự thính)</span> : null}
            </div>
          ))}
        </div>
      )}
      {loading && <span className="xs muted" style={{ position: 'absolute', right: 8, top: 8 }}>đang tìm…</span>}
    </div>
  );
}