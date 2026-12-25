// Công thức toán trong nội dung câu hỏi: viết bằng LaTeX trong $...$ (cùng dòng) hoặc $$...$$ (dòng riêng).
// - latexToSvg: dựng SVG (MathJax) để vẽ vào PDF
// - latexToOmml: chuyển sang phương trình gốc của Word (OMML) để giáo viên sửa được trong Word
// - latexToPlain: bản chữ thường khi không thể hiển thị công thức (tin nhắn, file văn bản)
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { SerializedMmlVisitor } from 'mathjax-full/js/core/MmlTree/SerializedMmlVisitor.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';

let mj = null;
function jax() {
  if (mj) return mj;
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const packages = AllPackages.filter((p) => !['bussproofs', 'html', 'require', 'autoload'].includes(p));
  const tex = new TeX({ packages, formatError: (_jax, err) => { throw new Error(err.message); } });
  const svg = new SVG({ fontCache: 'none' });
  const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
  mj = { adaptor, doc, visitor: new SerializedMmlVisitor() };
  return mj;
}

const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;

/** Tách văn bản thành đoạn chữ và đoạn công thức. */
export function splitMath(text) {
  const s = String(text ?? '');
  const out = [];
  let last = 0;
  for (const m of s.matchAll(MATH_RE)) {
    if (m.index > last) out.push({ type: 'text', value: s.slice(last, m.index) });
    const display = m[1] != null || m[2] != null;
    out.push({ type: 'math', value: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), display });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: 'text', value: s.slice(last) });
  return out;
}

export const hasMath = (text) => { MATH_RE.lastIndex = 0; return /\$[^$\n]+\$|\\\(|\\\[/.test(String(text ?? '')); };

// Một số lệnh hay gặp trong đề Việt Nam mà MathJax chưa có sẵn
const PRE = [
  [/\\vartriangle\b/g, '\\triangle'],
  [/\\parallel\b/g, '\\mathbin{/\\!/}'],
];
const prep = (tex) => PRE.reduce((s, [re, to]) => s.replace(re, to), String(tex));

const svgCache = new Map();
/**
 * LaTeX → SVG. Kích thước tính bằng ex (MathJax); valign là độ lệch đường chân (ex, âm = thấp hơn).
 * @returns {{svg:string, widthEx:number, heightEx:number, valignEx:number}}
 */
export function latexToSvg(tex, { display = false } = {}) {
  const key = `${display ? 'D' : 'I'}:${tex}`;
  if (svgCache.has(key)) return svgCache.get(key);
  const { adaptor, doc } = jax();
  const node = doc.convert(prep(tex), { display, em: 16, ex: 8, containerWidth: 1200 });
  const svgNode = adaptor.firstChild(node);
  let svg = adaptor.outerHTML(svgNode);
  const width = parseFloat(adaptor.getAttribute(svgNode, 'width')) || 1;
  const height = parseFloat(adaptor.getAttribute(svgNode, 'height')) || 1;
  const valign = parseFloat((adaptor.getAttribute(svgNode, 'style') || '').match(/vertical-align:\s*(-?[\d.]+)ex/)?.[1] || '0');
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const res = { svg, widthEx: width, heightEx: height, valignEx: valign };
  if (svgCache.size > 2000) svgCache.clear();
  svgCache.set(key, res);
  return res;
}

export function latexToMathml(tex, { display = false } = {}) {
  const { doc, visitor } = jax();
  const mml = doc.convert(prep(tex), { display, end: STATE.CONVERT });
  return visitor.visitTree(mml);
}

// ---------- MathML → OMML ----------
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const xesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Phân tích MathML (do MathJax sinh, luôn hợp lệ) thành cây {tag, attrs, children, text}. */
function parseXml(xml) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<\/?([a-zA-Z][\w:-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[4] != null) {
      const t = m[4];
      if (t.trim()) stack[stack.length - 1].children.push({ tag: '#text', text: decode(t) });
      continue;
    }
    const isClose = m[0].startsWith('</');
    if (isClose) { stack.pop(); continue; }
    const attrs = {};
    for (const a of m[2].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = decode(a[2]);
    const node = { tag: m[1].replace(/^m:/, ''), attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!m[3]) stack.push(node);
  }
  return root;
}
const textOf = (n) => (n.tag === '#text' ? n.text : n.children.map(textOf).join(''));
const kids = (n) => n.children.filter((c) => c.tag !== '#text' || c.text.trim());

const FONT_RPR = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
function run(text, { plain = false, normalText = false } = {}) {
  if (!text) return '';
  const mrpr = normalText ? '<m:rPr><m:nor/></m:rPr>' : plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : '';
  const wrpr = normalText ? '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/></w:rPr>' : FONT_RPR;
  return `<m:r>${mrpr}${wrpr}<m:t xml:space="preserve">${xesc(text)}</m:t></m:r>`;
}
const ACCENTS = new Set(['→', '⟶', '^', 'ˆ', '˜', '~', '˙', '¨', '⃗', '←', '↔', '⌢', '⏜']);
const BARS = new Set(['¯', '‾', '_', '―', '−', '—']);

function omml(node) {
  const c = kids(node);
  const all = () => c.map(omml).join('');
  const arg = (n) => (n ? omml(n) : '');
  switch (node.tag) {
    case '#root': case 'math': case 'mrow': case 'mstyle': case 'mpadded': case 'semantics': case 'menclose': case 'mtd': case 'TeXAtom':
      return all();
    case 'mphantom': case 'annotation': case 'annotation-xml': return '';
    case '#text': return run(node.text);
    case 'mi': {
      const t = textOf(node);
      const plain = node.attrs.mathvariant === 'normal' || [...t].length > 1;
      return run(t, { plain });
    }
    case 'mn': return run(textOf(node), { plain: true });
    case 'mo': return run(textOf(node), { plain: true });
    case 'mtext': case 'ms': return run(textOf(node), { normalText: true });
    case 'mspace': return run(' ', { plain: true });
    case 'mfrac': {
      const noBar = node.attrs.linethickness === '0' || node.attrs.linethickness === '0pt';
      return `<m:f>${noBar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}<m:num>${arg(c[0])}</m:num><m:den>${arg(c[1])}</m:den></m:f>`;
    }
    case 'msup': return `<m:sSup><m:e>${arg(c[0])}</m:e><m:sup>${arg(c[1])}</m:sup></m:sSup>`;
    case 'msub': return `<m:sSub><m:e>${arg(c[0])}</m:e><m:sub>${arg(c[1])}</m:sub></m:sSub>`;
    case 'msubsup': return `<m:sSubSup><m:e>${arg(c[0])}</m:e><m:sub>${arg(c[1])}</m:sub><m:sup>${arg(c[2])}</m:sup></m:sSubSup>`;
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all()}</m:e></m:rad>`;
    case 'mroot': return `<m:rad><m:deg>${arg(c[1])}</m:deg><m:e>${arg(c[0])}</m:e></m:rad>`;
    case 'mover': {
      const over = c[1] ? textOf(c[1]).trim() : '';
      if (c[1]?.tag === 'mo' && BARS.has(over)) return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>${arg(c[0])}</m:e></m:bar>`;
      if (c[1]?.tag === 'mo' && (ACCENTS.has(over) || node.attrs.accent === 'true')) return `<m:acc><m:accPr><m:chr m:val="${xesc(over === '→' ? '⃗' : over)}"/></m:accPr><m:e>${arg(c[0])}</m:e></m:acc>`;
      return `<m:limUpp><m:e>${arg(c[0])}</m:e><m:lim>${arg(c[1])}</m:lim></m:limUpp>`;
    }
    case 'munder': {
      const under = c[1] ? textOf(c[1]).trim() : '';
      if (c[1]?.tag === 'mo' && BARS.has(under)) return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e>${arg(c[0])}</m:e></m:bar>`;
      return `<m:limLow><m:e>${arg(c[0])}</m:e><m:lim>${arg(c[1])}</m:lim></m:limLow>`;
    }
    case 'munderover': {
      const base = textOf(c[0]).trim();
      if (/^[∑∏∫∮⋃⋂]$/.test(base)) return `<m:nary><m:naryPr><m:chr m:val="${base}"/></m:naryPr><m:sub>${arg(c[1])}</m:sub><m:sup>${arg(c[2])}</m:sup><m:e></m:e></m:nary>`;
      return `<m:limUpp><m:e><m:limLow><m:e>${arg(c[0])}</m:e><m:lim>${arg(c[1])}</m:lim></m:limLow></m:e><m:lim>${arg(c[2])}</m:lim></m:limUpp>`;
    }
    case 'mtable': {
      const rows = c.filter((r) => r.tag === 'mtr' || r.tag === 'mlabeledtr');
      return `<m:m>${rows.map((r) => `<m:mr>${kids(r).filter((x) => x.tag === 'mtd').map((d) => `<m:e>${omml(d)}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`;
    }
    default: return all();
  }
}

/** LaTeX → OMML (<m:oMath>…</m:oMath>), chèn được trực tiếp vào đoạn văn của Word. */
export function latexToOmml(tex, { display = false } = {}) {
  const xml = latexToMathml(tex, { display });
  const body = omml(parseXml(xml));
  return `<m:oMath>${body}</m:oMath>`;
}

// ---------- LaTeX → chữ thường ----------
const SYMBOLS = {
  '\\cdot': '·', '\\times': '×', '\\div': ':', '\\pm': '±', '\\mp': '∓', '\\leq': '≤', '\\le': '≤', '\\geq': '≥', '\\ge': '≥', '\\neq': '≠', '\\ne': '≠',
  '\\approx': '≈', '\\infty': '∞', '\\pi': 'π', '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\Delta': 'Δ', '\\varphi': 'φ', '\\phi': 'φ',
  '\\theta': 'θ', '\\lambda': 'λ', '\\mu': 'μ', '\\sigma': 'σ', '\\omega': 'ω', '\\Omega': 'Ω', '\\in': '∈', '\\notin': '∉', '\\subset': '⊂', '\\cup': '∪', '\\cap': '∩',
  '\\emptyset': '∅', '\\varnothing': '∅', '\\Rightarrow': '⇒', '\\Leftrightarrow': '⇔', '\\rightarrow': '→', '\\to': '→', '\\perp': '⊥', '\\parallel': '//', '\\angle': '∠',
  '\\triangle': '△', '\\circ': '°', '\\degree': '°', '\\sim': '∽', '\\forall': '∀', '\\exists': '∃', '\\mathbb{R}': 'ℝ', '\\mathbb{N}': 'ℕ', '\\mathbb{Z}': 'ℤ', '\\mathbb{Q}': 'ℚ',
  '\\int': '∫', '\\sum': '∑', '\\sin': 'sin', '\\cos': 'cos', '\\tan': 'tan', '\\cot': 'cot', '\\log': 'log', '\\ln': 'ln', '\\lim': 'lim', '\\left': '', '\\right': '', '\\,': ' ', '\\;': ' ', '\\quad': '  ', '\\!': '',
};
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '+': '⁺', n: 'ⁿ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
const mapAll = (s, table) => ([...s].every((ch) => table[ch]) ? [...s].map((ch) => table[ch]).join('') : null);

export function latexToPlain(tex) {
  let s = String(tex ?? '')
    .replace(/\^\s*\{?\s*\\circ\s*\}?/g, '°')
    .replace(/\\begin\{[cp]?cases\}([\s\S]*?)\\end\{[cp]?cases\}/g, (_m, body) => `{ ${body.split('\\\\').map((x) => x.replace(/&/g, ' ').trim()).filter(Boolean).join(' ; ')} }`)
    .replace(/\\begin\{[a-z]*matrix\}([\s\S]*?)\\end\{[a-z]*matrix\}/g, (_m, body) => body.split('\\\\').map((x) => x.replace(/&/g, ' ').trim()).join(' ; '));
  for (let i = 0; i < 5; i++) {
    const prev = s;
    s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_m, a, b) => `${/^[\w.]+$/.test(a) ? a : `(${a})`}/${/^[\w.]+$/.test(b) ? b : `(${b})`}`)
      .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, (_m, n, a) => (n.trim() === '3' ? `∛(${a})` : `√[${n}](${a})`))
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_m, a) => (/^[\w.]+$/.test(a) ? `√${a}` : `√(${a})`))
      .replace(/\\(?:overline|widehat|hat|vec|overrightarrow)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\text(?:rm|bf|it)?\s*\{([^{}]*)\}|\\mathrm\s*\{([^{}]*)\}/g, (_m, a, b) => a ?? b)
      .replace(/\^\{([^{}]*)\}/g, (m, e) => mapAll(e, SUP) ?? `^(${e})`)
      .replace(/_\{([^{}]*)\}/g, (m, e) => mapAll(e, SUB) ?? `_${e}`);
    if (s === prev) break;
  }
  s = s.replace(/\^([0-9n+-])/g, (_m, e) => SUP[e] || `^${e}`).replace(/_([0-9])/g, (_m, e) => SUB[e]);
  for (const [k, v] of Object.entries(SYMBOLS).sort((a, b) => b[0].length - a[0].length)) {
    const re = new RegExp(k.replace(/[\\{}]/g, (c) => `\\${c}`) + (/[a-zA-Z]$/.test(k) ? '(?![a-zA-Z])' : ''), 'g');
    s = s.replace(re, v);
  }
  return s.replace(/\\[a-zA-Z]+/g, '').replace(/[{}]/g, '').replace(/\s{2,}/g, ' ').trim();
}

/** Văn bản có công thức → văn bản thường (thay mỗi công thức bằng bản chữ). */
export function plainMathText(text) {
  return splitMath(text).map((p) => (p.type === 'math' ? latexToPlain(p.value) : p.value)).join('');
}

/**
 * Sửa lỗi viết công thức hay gặp trong chữ AI sinh ra (nhận xét, lời giải) trước khi lưu/hiển thị:
 * - "^circ", "^{circ}", "^\circ" thiếu/đủ dấu \ → "^\circ" trong công thức; ngoài công thức → "°"
 * - dấu $ lẻ (không có cặp) bị bỏ, để không lọt "circ$" hay "$ABCD" ra màn hình
 */
export function tidyMath(text) {
  let s = String(text ?? '');
  if (!s) return s;
  s = s.replace(/\^\s*\{?\s*\\{0,2}circ\s*\}?/g, '^\\circ');
  // bỏ dấu $ đơn không có cặp (đếm sau khi đã bỏ các cặp $$...$$)
  const marks = [];
  for (const m of s.matchAll(/(?<!\\)\$\$|(?<!\\)\$/g)) if (m[0] === '$') marks.push(m.index);
  if (marks.length % 2 === 1) {
    const i = marks[marks.length - 1];
    s = s.slice(0, i) + s.slice(i + 1);
  }
  // ngoài công thức: "60^\circ" → "60°", "\circ" lẻ → "°"
  const parts = s.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/);
  return parts.map((p, k) => (k % 2 ? p : p.replace(/(\d)\s*\^\\circ/g, '$1°').replace(/\\circ\b/g, '°'))).join('');
}
