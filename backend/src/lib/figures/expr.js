// Bộ phân tích biểu thức toán an toàn (không dùng eval) cho đồ thị hàm số.
// Hỗ trợ: + - * / ^, nhân ngầm (2x, 3(x+1), x(x-1)), hằng pi, e,
// hàm sin cos tan cot sqrt cbrt abs ln log exp, phân số LaTeX đơn giản \frac{a}{b}.

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, cot: (x) => 1 / Math.tan(x),
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const CONSTS = { pi: Math.PI, e: Math.E };

/** Đưa cách viết LaTeX/Việt hay gặp về dạng thường: \frac{a}{b} → (a)/(b), \sqrt{x} → sqrt(x), · × → *. */
function prep(src) {
  let s = String(src || '').trim();
  for (let i = 0; i < 6; i++) {
    const next = s
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)');
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\\left|\\right|\\,|\\;|\\!/g, '')
    .replace(/\\(sin|cos|tan|cot|ln|log|exp|pi)\b/g, '$1')
    .replace(/\\cdot|·|×/g, '*')
    .replace(/[−–]/g, '-')
    .replace(/:/g, '/')
    .replace(/[{]/g, '(').replace(/[}]/g, ')')
    .replace(/,/g, '.');
}

function tokenize(src) {
  const s = prep(src);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const v = Number(s.slice(i, j));
      if (!Number.isFinite(v)) throw new Error(`Số không hợp lệ: ${s.slice(i, j)}`);
      out.push({ t: 'num', v }); i = j; continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      let j = i; while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
      let word = s.slice(i, j).toLowerCase();
      // tách "xsin" → x, sin; "2pi" đã tách ở số
      while (word) {
        const f = Object.keys(FUNCS).concat(Object.keys(CONSTS)).sort((a, b) => b.length - a.length).find((k) => word.startsWith(k));
        if (f) { out.push(FUNCS[f] ? { t: 'fn', v: f } : { t: 'num', v: CONSTS[f] }); word = word.slice(f.length); continue; }
        if (word[0] === 'x' || word[0] === 't') { out.push({ t: 'var' }); word = word.slice(1); continue; }
        throw new Error(`Không hiểu ký hiệu "${s.slice(i, j)}"`);
      }
      i = j; continue;
    }
    if ('+-*/^()'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new Error(`Ký tự không hợp lệ "${c}"`);
  }
  // Nhân ngầm: số|biến|) đứng trước số|biến|hàm|(
  const res = [];
  for (const tk of out) {
    const prev = res[res.length - 1];
    const endsValue = prev && (prev.t === 'num' || prev.t === 'var' || (prev.t === 'op' && prev.v === ')'));
    const startsValue = tk.t === 'num' || tk.t === 'var' || tk.t === 'fn' || (tk.t === 'op' && tk.v === '(');
    if (endsValue && startsValue) res.push({ t: 'op', v: '*' });
    res.push(tk);
  }
  return res;
}

/** Biên dịch biểu thức một biến x thành hàm f(x). Ném lỗi tiếng Việt nếu sai cú pháp. */
export function compileExpr(src) {
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p];
  const eat = (v) => {
    const tk = tokens[p];
    if (!tk || tk.t !== 'op' || tk.v !== v) throw new Error(`Thiếu "${v}" trong biểu thức`);
    p++;
  };
  // expr := term (('+'|'-') term)*
  function expr() {
    let node = term();
    while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = tokens[p++].v; const r = term(); const l = node;
      node = op === '+' ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
    return node;
  }
  function term() {
    let node = unary();
    while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/')) {
      const op = tokens[p++].v; const r = unary(); const l = node;
      node = op === '*' ? (x) => l(x) * r(x) : (x) => l(x) / r(x);
    }
    return node;
  }
  function unary() {
    if (peek()?.t === 'op' && (peek().v === '-' || peek().v === '+')) {
      const op = tokens[p++].v; const r = unary();
      return op === '-' ? (x) => -r(x) : r;
    }
    return power();
  }
  function power() {
    const base = atom();
    if (peek()?.t === 'op' && peek().v === '^') {
      p++;
      const ex = unary(); // phải kết hợp: x^-1, 2^x^2
      return (x) => {
        const b = base(x), e = ex(x);
        // Căn bậc lẻ của số âm: (-8)^(1/3) = -2
        if (b < 0 && !Number.isInteger(e)) {
          const inv = 1 / e;
          if (Number.isInteger(Math.round(inv)) && Math.abs(inv - Math.round(inv)) < 1e-9 && Math.round(inv) % 2 !== 0) return -Math.pow(-b, e);
        }
        return Math.pow(b, e);
      };
    }
    return base;
  }
  function atom() {
    const tk = tokens[p++];
    if (!tk) throw new Error('Biểu thức bị thiếu');
    if (tk.t === 'num') { const v = tk.v; return () => v; }
    if (tk.t === 'var') return (x) => x;
    if (tk.t === 'fn') {
      const f = FUNCS[tk.v];
      if (peek()?.t === 'op' && peek().v === '(') { eat('('); const a = expr(); eat(')'); return (x) => f(a(x)); }
      const a = power(); // sin x, sqrt x
      return (x) => f(a(x));
    }
    if (tk.t === 'op' && tk.v === '(') { const a = expr(); eat(')'); return a; }
    if (tk.t === 'op' && tk.v === '|') throw new Error('Dùng abs(...) thay cho |...|');
    throw new Error(`Không mong đợi "${tk.v}"`);
  }
  // |...| → abs(...)
  const fn = expr();
  if (p < tokens.length) throw new Error(`Thừa ký hiệu "${tokens[p].v ?? ''}" trong biểu thức`);
  return fn;
}

/** Biểu thức hằng (vd. "3", "2sqrt(3)", "pi/3") → số. */
export function evalConst(src) {
  const v = compileExpr(String(src).replace(/\|([^|]+)\|/g, 'abs($1)'))(0);
  if (!Number.isFinite(v)) throw new Error(`Giá trị không hợp lệ: ${src}`);
  return v;
}

export function compileFunction(src) {
  return compileExpr(String(src).replace(/\|([^|]+)\|/g, 'abs($1)'));
}
