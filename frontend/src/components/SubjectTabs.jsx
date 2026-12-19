import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Môn ưu tiên lên đầu, theo đúng thứ tự này; so khớp không phân biệt dấu "hoá/hóa", "lý/lí". */
const PRIORITY_SUBJECTS = [
  ['toán'], ['ngữ văn', 'văn', 'tiếng việt'], ['tiếng anh', 'anh văn'], ['vật lí', 'vật lý'],
  ['hóa học', 'hoá học'], ['sinh học'], ['lịch sử'], ['địa lí', 'địa lý'],
];
export const NONE = '__none__';
export const ALL = '__all__';
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFC');
const priorityOf = (name) => {
  const n = norm(name);
  const i = PRIORITY_SUBJECTS.findIndex((names) => names.includes(n));
  return i < 0 ? Infinity : i;
};

/** Thanh tab môn học cuộn ngang: nút mũi tên, lăn chuột, tự cuộn tới tab đang chọn. */
export function SubjectTabs({ tabs, value, onChange }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', update);
    return () => { el.removeEventListener('wheel', onWheel); window.removeEventListener('resize', update); };
  }, [tabs.length]);
  useEffect(() => {
    ref.current?.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  const scroll = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: 'smooth' });
  return (
    <div className="subject-tabs">
      {edge.left && <button type="button" className="subject-tabs-arrow left" onClick={() => scroll(-1)} aria-label="Cuộn trái"><ChevronLeft size={18} /></button>}
      <div className="tabs" ref={ref} onScroll={update} role="tablist">
        {tabs.map((tb) => (
          <button key={tb.key} type="button" role="tab" aria-selected={value === tb.key} className={`tab ${value === tb.key ? 'active' : ''}`} onClick={() => onChange(tb.key)}>
            {tb.label} <span className="badge">{tb.n}</span>
          </button>
        ))}
      </div>
      {edge.right && <button type="button" className="subject-tabs-arrow right" onClick={() => scroll(1)} aria-label="Cuộn phải"><ChevronRight size={18} /></button>}
    </div>
  );
}

/** Danh sách tab từ danh sách đếm [{subject, n}]: môn ưu tiên trước, "Chưa phân môn", cuối là "Tất cả" (khi có từ 2 tab trở lên). */
export function buildSubjectTabs(counts, catalog, allLabel) {
  if (!counts) return [];
  const order = new Map(catalog.map((c, i) => [norm(c.name), i]));
  const named = counts.filter((c) => c.subject).sort((a, b) =>
    priorityOf(a.subject) - priorityOf(b.subject)
    || (order.get(norm(a.subject)) ?? 1e6) - (order.get(norm(b.subject)) ?? 1e6)
    || a.subject.localeCompare(b.subject, 'vi'));
  const none = counts.find((c) => !c.subject);
  const total = counts.reduce((sum, c) => sum + c.n, 0);
  return [
    ...named.map((c) => ({ key: c.subject, label: c.subject, n: c.n })),
    ...(none ? [{ key: NONE, label: 'Chưa phân môn', n: none.n }] : []),
    ...(named.length + (none ? 1 : 0) > 1 ? [{ key: ALL, label: allLabel, n: total }] : []),
  ];
}