import { memo, useMemo } from 'react';
import katex from 'katex';

// Công thức viết bằng LaTeX trong $...$ (cùng dòng) hoặc $$...$$ (dòng riêng), giống phía server.
const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;

export function splitMath(text) {
  const s = String(text ?? '');
  const out = [];
  let last = 0;
  for (const m of s.matchAll(MATH_RE)) {
    if (m.index > last) out.push({ type: 'text', value: s.slice(last, m.index) });
    out.push({ type: 'math', value: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), display: m[1] != null || m[2] != null });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: 'text', value: s.slice(last) });
  return out;
}

export const hasMath = (text) => /\$[^$\n]+\$|\\\(|\\\[/.test(String(text ?? ''));

const cache = new Map();
function render(tex, display) {
  const key = `${display ? 'D' : 'I'}${tex}`;
  if (cache.has(key)) return cache.get(key);
  let html;
  try {
    // trust:false (mặc định) → không cho \href, \htmlClass…; lỗi cú pháp hiện chữ đỏ thay vì vỡ trang
    html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' });
  } catch {
    html = null;
  }
  if (cache.size > 3000) cache.clear();
  cache.set(key, html);
  return html;
}

/**
 * Văn bản có công thức toán. Giữ nguyên xuống dòng.
 * @param {{text:string, as?:string, className?:string}} props
 */
function MathTextImpl({ text, as: Tag = 'span', className = '', style }) {
  const parts = useMemo(() => splitMath(text), [text]);
  if (parts.length === 1 && parts[0].type === 'text') return <Tag className={className} style={style}>{parts[0].value}</Tag>;
  return (
    <Tag className={className} style={style}>
      {parts.map((p, i) => {
        if (p.type === 'text') return <span key={i}>{p.value}</span>;
        const html = render(p.value, p.display);
        if (html == null) return <span key={i}>{`$${p.value}$`}</span>;
        return <span key={i} className={p.display ? 'math-display' : 'math-inline'} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </Tag>
  );
}

export const MathText = memo(MathTextImpl);
export default MathText;
