// Hình học phẳng: AI/giáo viên mô tả bằng các lệnh dựng hình, máy tự tính tọa độ chính xác rồi vẽ SVG.
// Mỗi dòng một lệnh, ví dụ:
//   triangle ABC right=A AB=3 AC=4
//   foot H A BC
//   midpoint M BC
//   segment AH dashed
//   segment AM
//   rightangle AHB
//   circle O circum ABC
import { evalConst } from './expr.js';
import { INK, f2, labelText, plainText, specLines, tokenizeLine, wrapSvg } from './svg.js';

// ---------- vector ----------
const P = (x, y) => ({ x, y });
const add = (a, b) => P(a.x + b.x, a.y + b.y);
const sub = (a, b) => P(a.x - b.x, a.y - b.y);
const mul = (a, k) => P(a.x * k, a.y * k);
const dot = (a, b) => a.x * b.x + a.y * b.y;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const len = (a) => Math.hypot(a.x, a.y);
const dist = (a, b) => len(sub(a, b));
const unit = (a) => { const l = len(a) || 1; return P(a.x / l, a.y / l); };
const rot = (a, deg) => { const r = (deg * Math.PI) / 180; return P(a.x * Math.cos(r) - a.y * Math.sin(r), a.x * Math.sin(r) + a.y * Math.cos(r)); };
const rad = (d) => (d * Math.PI) / 180;
const near = (a, b) => dist(a, b) < 1e-6;

/** "ABC" → [A,B,C]; "A'B'C'" → [A',B',C']; "(O)" → [O]; "A1B1" → [A1,B1]. */
export function names(word) {
  return String(word || '').match(/[A-Z](?:_?\d+)?'*/g) || [];
}

function lineIntersect(p1, p2, p3, p4) {
  const d1 = sub(p2, p1), d2 = sub(p4, p3);
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-12) throw new Error('Hai đường thẳng song song, không cắt nhau');
  const t = cross(sub(p3, p1), d2) / den;
  return add(p1, mul(d1, t));
}
function footOf(p, a, b) {
  const d = sub(b, a);
  const t = dot(sub(p, a), d) / (dot(d, d) || 1);
  return add(a, mul(d, t));
}
function lineCircle(a, b, c, r) {
  const d = sub(b, a), f = sub(a, c);
  const A = dot(d, d), B = 2 * dot(f, d), C = dot(f, f) - r * r;
  let disc = B * B - 4 * A * C;
  if (disc < -1e-9) throw new Error('Đường thẳng không cắt đường tròn');
  disc = Math.max(0, disc);
  const s = Math.sqrt(disc);
  return [(-B - s) / (2 * A), (-B + s) / (2 * A)].map((t) => add(a, mul(d, t)));
}
function circleCircle(c1, r1, c2, r2) {
  const d = dist(c1, c2);
  if (d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9 || d < 1e-12) throw new Error('Hai đường tròn không cắt nhau');
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const m = add(c1, mul(sub(c2, c1), a / d));
  const off = mul(rot(unit(sub(c2, c1)), 90), h);
  return [add(m, off), sub(m, off)];
}
function circumcenter(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) throw new Error('Ba điểm thẳng hàng, không có đường tròn ngoại tiếp');
  const a2 = dot(a, a), b2 = dot(b, b), c2 = dot(c, c);
  return P((a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d);
}
function incenter(a, b, c) {
  const la = dist(b, c), lb = dist(a, c), lc = dist(a, b), s = la + lb + lc;
  return P((la * a.x + lb * b.x + lc * c.x) / s, (la * a.y + lb * b.y + lc * c.y) / s);
}

// ---------- tham số ----------
function num(v, label) {
  if (v == null || v === '') return undefined;
  try { return evalConst(String(v).replace(/°$/, '')); } catch { throw new Error(`Giá trị "${label}" không hợp lệ: ${v}`); }
}

/** Đọc độ dài cạnh từ key: AB=3 hoặc BA=3. */
function sideLen(opts, x, y) {
  return num(opts[`${x}${y}`] ?? opts[`${y}${x}`], `${x}${y}`);
}

// ---------- dựng các hình cơ bản (trả về tọa độ các đỉnh theo thứ tự tên) ----------
function buildTriangle([A, B, C], opts) {
  const ang = (n) => num(opts[n], `góc ${n}`);
  if (opts.equilateral !== undefined) {
    const s = num(opts.side, 'side') ?? sideLen(opts, A, B) ?? sideLen(opts, B, C) ?? sideLen(opts, A, C) ?? 4;
    return { [B]: P(0, 0), [C]: P(s, 0), [A]: P(s / 2, (s * Math.sqrt(3)) / 2) };
  }
  if (opts.right) {
    const R = opts.right;
    const others = [A, B, C].filter((n) => n !== R);
    if (others.length !== 2) throw new Error(`right=${R} phải là một đỉnh của tam giác`);
    const [X, Y] = others;
    let rx = sideLen(opts, R, X), ry = sideLen(opts, R, Y);
    const hyp = sideLen(opts, X, Y);
    const angX = ang(X), angY = ang(Y);
    if (hyp && rx && !ry) ry = Math.sqrt(Math.max(0, hyp * hyp - rx * rx));
    if (hyp && ry && !rx) rx = Math.sqrt(Math.max(0, hyp * hyp - ry * ry));
    if (hyp && !rx && !ry) {
      const a = angX ?? (angY ? 90 - angY : 37);
      rx = hyp * Math.cos(rad(a)); ry = hyp * Math.sin(rad(a));
    }
    if (rx && !ry && (angX || angY)) ry = rx * Math.tan(rad(angX ?? 90 - angY));
    if (ry && !rx && (angX || angY)) rx = ry * Math.tan(rad(angY ?? 90 - angX));
    rx ??= 3; ry ??= 4;
    // Đỉnh góc vuông ở dưới-trái, X phía trên, Y bên phải (cách vẽ quen thuộc trong SGK)
    return { [R]: P(0, 0), [X]: P(0, rx), [Y]: P(ry, 0) };
  }
  if (opts.isosceles) {
    const X = opts.isosceles;
    const others = [A, B, C].filter((n) => n !== X);
    if (others.length !== 2) throw new Error(`isosceles=${X} phải là một đỉnh của tam giác`);
    const [Y, Z] = others;
    let leg = sideLen(opts, X, Y) ?? sideLen(opts, X, Z);
    let base = sideLen(opts, Y, Z);
    const apex = ang(X), baseAng = ang(Y) ?? ang(Z);
    if (leg && !base && apex) base = 2 * leg * Math.sin(rad(apex / 2));
    if (leg && !base && baseAng) base = 2 * leg * Math.cos(rad(baseAng));
    if (base && !leg && apex) leg = base / (2 * Math.sin(rad(apex / 2)));
    if (base && !leg && baseAng) leg = base / (2 * Math.cos(rad(baseAng)));
    leg ??= base ? Math.max(base * 0.9, base / 2 + 0.5) : 4;
    base ??= leg * 1.1;
    if (base >= 2 * leg) throw new Error('Tam giác cân: đáy phải nhỏ hơn tổng hai cạnh bên');
    const h = Math.sqrt(leg * leg - (base / 2) ** 2);
    return { [Y]: P(0, 0), [Z]: P(base, 0), [X]: P(base / 2, h) };
  }
  // Tam giác thường: B, C ở đáy, A ở trên. a=BC, b=CA, c=AB
  let a = sideLen(opts, B, C), b = sideLen(opts, A, C), c = sideLen(opts, A, B);
  let aA = ang(A), aB = ang(B), aC = ang(C);
  const known = [aA, aB, aC].filter((v) => v != null).length;
  if (known === 2) { aA ??= 180 - aB - aC; aB ??= 180 - aA - aC; aC ??= 180 - aA - aB; }
  if (aA != null && aB != null && aC != null) {
    if (Math.abs(aA + aB + aC - 180) > 0.5) throw new Error('Tổng ba góc của tam giác phải bằng 180°');
    const k = a ? a / Math.sin(rad(aA)) : b ? b / Math.sin(rad(aB)) : c ? c / Math.sin(rad(aC)) : 5 / Math.sin(rad(aA));
    a = k * Math.sin(rad(aA)); b = k * Math.sin(rad(aB)); c = k * Math.sin(rad(aC));
  }
  // hai cạnh và góc xen giữa
  if (a == null && b != null && c != null && aA != null) a = Math.sqrt(b * b + c * c - 2 * b * c * Math.cos(rad(aA)));
  if (b == null && a != null && c != null && aB != null) b = Math.sqrt(a * a + c * c - 2 * a * c * Math.cos(rad(aB)));
  if (c == null && a != null && b != null && aC != null) c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(rad(aC)));
  if (a != null && b != null && c != null) {
    if (a >= b + c || b >= a + c || c >= a + b) throw new Error(`Ba cạnh ${a}, ${b}, ${c} không tạo thành tam giác`);
    const x = (c * c - b * b + a * a) / (2 * a);
    return { [B]: P(0, 0), [C]: P(a, 0), [A]: P(x, Math.sqrt(Math.max(0, c * c - x * x))) };
  }
  // thiếu dữ kiện → hình mặc định (nhọn, không cân), giữ đúng các dữ kiện đã có nếu được
  if (a != null && aB != null) { const cc = c ?? a * 0.75; return { [B]: P(0, 0), [C]: P(a, 0), [A]: add(P(0, 0), mul(P(Math.cos(rad(aB)), Math.sin(rad(aB))), cc)) }; }
  const base = a ?? 5;
  return { [B]: P(0, 0), [C]: P(base, 0), [A]: P(base * 0.34, base * 0.66) };
}

function buildQuad(kind, [A, B, C, D], opts) {
  if (!D) throw new Error(`${kind} cần 4 đỉnh, ví dụ ${kind} ABCD`);
  const ang = num(opts[A], `góc ${A}`);
  if (kind === 'square') {
    const s = num(opts.side, 'side') ?? sideLen(opts, A, B) ?? 4;
    return { [A]: P(0, 0), [B]: P(s, 0), [C]: P(s, s), [D]: P(0, s) };
  }
  if (kind === 'rectangle') {
    const w = num(opts.w ?? opts._[0], 'w') ?? sideLen(opts, A, B) ?? sideLen(opts, C, D) ?? 6;
    const h = num(opts.h ?? opts._[1], 'h') ?? sideLen(opts, A, D) ?? sideLen(opts, B, C) ?? 4;
    return { [A]: P(0, 0), [B]: P(w, 0), [C]: P(w, h), [D]: P(0, h) };
  }
  if (kind === 'parallelogram' || kind === 'rhombus') {
    const s = num(opts.side, 'side');
    const ab = sideLen(opts, A, B) ?? s ?? 5;
    const ad = sideLen(opts, A, D) ?? (kind === 'rhombus' ? ab : s ?? 3.2);
    const t = ang ?? 60;
    const pA = P(0, 0), pB = P(ab, 0), pD = P(ad * Math.cos(rad(t)), ad * Math.sin(rad(t)));
    return { [A]: pA, [B]: pB, [C]: add(pB, pD), [D]: pD };
  }
  if (kind === 'trapezoid') {
    const ab = sideLen(opts, A, B) ?? num(opts.a, 'a') ?? 6;
    const cd = sideLen(opts, C, D) ?? num(opts.b, 'b') ?? 3;
    let h = num(opts.h, 'h');
    const ad = sideLen(opts, A, D);
    if (opts.right) {
      h ??= ad ?? 3;
      const R = opts.right;
      if (R === B || R === C) return { [A]: P(0, 0), [B]: P(ab, 0), [C]: P(ab, h), [D]: P(ab - cd, h) };
      return { [A]: P(0, 0), [B]: P(ab, 0), [C]: P(cd, h), [D]: P(0, h) };
    }
    const off = (ab - cd) / 2;
    if (!h && ad) h = Math.sqrt(Math.max(0.01, ad * ad - off * off));
    h ??= 3;
    return { [A]: P(0, 0), [B]: P(ab, 0), [C]: P(off + cd, h), [D]: P(off, h) };
  }
  throw new Error(`Không biết hình ${kind}`);
}

function buildRegular(ns, opts) {
  const n = ns.length;
  if (n < 3) throw new Error('Đa giác đều cần ít nhất 3 đỉnh');
  const s = num(opts.side, 'side') ?? 2.5;
  const R = s / (2 * Math.sin(Math.PI / n));
  const out = {};
  const start = -90 - 180 / n; // đáy nằm ngang
  ns.forEach((nm, i) => { const t = rad(start + (360 * i) / n); out[nm] = P(R * Math.cos(t), R * Math.sin(t)); });
  return out;
}

// ---------- trình dựng ----------
export function buildPlane(spec) {
  const pts = new Map();           // tên → {x,y}
  const circles = new Map();       // tâm → {c:name, r}
  const draws = [];                // {type, ...}
  const hidden = new Set();
  const dots = new Set();
  const errors = [];
  let axes = null;

  const get = (n) => {
    if (!pts.has(n)) throw new Error(`Điểm ${n} chưa được dựng`);
    return pts.get(n);
  };
  const set = (n, p) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error(`Không tính được tọa độ điểm ${n}`);
    pts.set(n, p);
  };
  const circleOf = (w) => {
    const n = names(w)[0];
    const c = circles.get(n);
    if (!c) throw new Error(`Đường tròn (${n}) chưa được dựng`);
    return { c: get(n), r: c.r, name: n };
  };
  const pair = (w) => {
    const ns = names(w);
    if (ns.length !== 2) throw new Error(`"${w}" phải gồm đúng 2 điểm, ví dụ AB`);
    return ns.map(get);
  };
  const isCircleWord = (w) => /^\(.+\)$/.test(w);
  const polygon = (ns, style = {}) => {
    for (let i = 0; i < ns.length; i++) draws.push({ type: 'seg', a: ns[i], b: ns[(i + 1) % ns.length], ...style });
  };

  for (const { no, text } of specLines(spec)) {
    try {
      const toks = tokenizeLine(text);
      const cmd = (toks.shift()?.word || '').toLowerCase();
      const words = toks.filter((t) => t.word).map((t) => t.word);
      const strs = toks.filter((t) => t.str != null).map((t) => t.str);
      const opts = { _: [] };
      for (const t of toks) if (t.key) opts[t.key] = t.value;
      for (const w of words) {
        if (/^(dashed|equilateral|fill|dotted|hidden|nolabel)$/i.test(w)) opts[w.toLowerCase()] = true;
        else if (/^-?[\d.]+$/.test(w) || /^[\d.]*(sqrt|pi)/.test(w)) opts._.push(w);
      }
      const nameWords = words.filter((w) => names(w).length && !/^(dashed|equilateral|fill|dotted|hidden|nolabel)$/i.test(w) && !/^[a-z]/.test(w));
      const style = { dashed: !!(opts.dashed || opts.dotted || opts.hidden) };

      switch (cmd) {
        case 'geometry': case 'plane': case 'hinh': break;
        case 'point': case 'diem': {
          const n = names(nameWords[0])[0];
          if (!n) throw new Error('Thiếu tên điểm');
          const eq = text.indexOf('=');
          if (/^\s*\S+\s+\S+\s*=/.test(text)) {
            // point D = A + C - B ; point M = (A+B)/2 ; point E = 2/3*A + 1/3*B
            let expr = text.slice(eq + 1).replace(/\s+/g, '');
            const div = expr.match(/^\((.*)\)\/([\d.]+)$/);
            let scale = 1;
            if (div) { expr = div[1]; scale = 1 / Number(div[2]); }
            let acc = P(0, 0);
            for (const term of expr.match(/[+-]?[^+-]+/g) || []) {
              const m = term.match(/^([+-]?)([\d./]*)\*?([A-Z](?:_?\d+)?'*)$/);
              if (!m) throw new Error(`Không hiểu "${term}"`);
              const k = (m[1] === '-' ? -1 : 1) * (m[2] ? evalConst(m[2]) : 1);
              acc = add(acc, mul(get(m[3]), k));
            }
            set(n, mul(acc, scale));
          } else {
            const coords = text.match(/\(?\s*(-?[\d.]+)\s*[,;\s]\s*(-?[\d.]+)\s*\)?\s*$/);
            if (!coords) throw new Error(`Thiếu tọa độ, ví dụ: point ${n} 2 3`);
            set(n, P(Number(coords[1]), Number(coords[2])));
            dots.add(n);
          }
          break;
        }
        case 'triangle': case 'tamgiac': {
          const ns = nameWords.flatMap(names).slice(0, 3);
          if (ns.length !== 3) throw new Error('triangle cần 3 đỉnh, ví dụ triangle ABC');
          const res = buildTriangle(ns, opts);
          ns.forEach((n) => set(n, res[n]));
          polygon(ns, style);
          // tam giác vuông: tự vẽ ký hiệu góc vuông như SGK
          if (opts.right && ns.includes(opts.right)) { const [x, y] = ns.filter((m) => m !== opts.right); draws.push({ type: 'right', a: x, v: opts.right, b: y }); }
          break;
        }
        case 'square': case 'rectangle': case 'parallelogram': case 'rhombus': case 'trapezoid': {
          const ns = nameWords.flatMap(names).slice(0, 4);
          const res = buildQuad(cmd, ns, opts);
          ns.forEach((n) => set(n, res[n]));
          polygon(ns, style);
          break;
        }
        case 'regular': {
          const ns = nameWords.flatMap(names);
          const res = buildRegular(ns, opts);
          ns.forEach((n) => set(n, res[n]));
          polygon(ns, style);
          break;
        }
        case 'polygon': {
          const ns = nameWords.flatMap(names);
          ns.forEach(get);
          polygon(ns, { ...style, fill: !!opts.fill });
          if (opts.fill) draws.push({ type: 'fill', ns });
          break;
        }
        case 'circle': case 'duongtron': {
          const center = names(nameWords[0])[0];
          if (!center) throw new Error('Thiếu tên tâm đường tròn, ví dụ circle O r=3');
          const mode = words.find((w) => /^(through|qua|circum|circumscribed|ngoaitiep|in|inscribed|noitiep|diameter|duongkinh)$/i.test(w))?.toLowerCase();
          const ref = nameWords.slice(1).flatMap(names);
          let r;
          if (mode === 'circum' || mode === 'circumscribed' || mode === 'ngoaitiep') {
            const [a, b, c] = ref.map(get);
            set(center, circumcenter(a, b, c)); r = dist(get(center), a);
          } else if (mode === 'in' || mode === 'inscribed' || mode === 'noitiep') {
            const [a, b, c] = ref.map(get);
            const I = incenter(a, b, c); set(center, I); r = dist(I, footOf(I, a, b));
          } else if (mode === 'diameter' || mode === 'duongkinh') {
            const [a, b] = ref.map(get);
            set(center, mul(add(a, b), 0.5)); r = dist(a, b) / 2;
          } else if (mode === 'through' || mode === 'qua') {
            r = dist(get(center), get(ref[0]));
          } else {
            r = num(opts.r ?? opts.R ?? opts._[0], 'r') ?? 3;
            if (!pts.has(center)) set(center, P(0, 0));
          }
          circles.set(center, { r });
          draws.push({ type: 'circle', c: center, r, ...style });
          dots.add(center);
          break;
        }
        case 'midpoint': case 'trungdiem': {
          const [n, ab] = [names(nameWords[0])[0], nameWords[1]];
          const [a, b] = pair(ab);
          set(n, mul(add(a, b), 0.5)); dots.add(n);
          break;
        }
        case 'foot': case 'altitude': case 'projection': case 'hinhchieu': {
          const n = names(nameWords[0])[0], from = get(names(nameWords[1])[0]);
          const [bn, cn] = names(nameWords[2]);
          const [b, c] = [get(bn), get(cn)];
          const h = footOf(from, b, c);
          set(n, h); dots.add(n);
          // chân đường cao nằm ngoài đoạn → kẻ thêm phần kéo dài (nét đứt)
          const t = dot(sub(h, b), sub(c, b)) / dot(sub(c, b), sub(c, b));
          if (t < -1e-6) draws.push({ type: 'seg', a: n, b: bn, dashed: true, auto: true });
          if (t > 1 + 1e-6) draws.push({ type: 'seg', a: cn, b: n, dashed: true, auto: true });
          break;
        }
        case 'intersect': case 'giaodiem': {
          const n = names(nameWords[0])[0];
          const [w1, w2] = nameWords.slice(1);
          const ne = opts.ne || opts.not || opts.khac;
          const pick = (cands) => {
            const fresh = cands.filter((c) => (ne ? !near(c, get(ne)) : true) && ![...pts.values()].some((p) => near(p, c)));
            return fresh[0] || cands.find((c) => !ne || !near(c, get(ne))) || cands[0];
          };
          if (isCircleWord(w1) && isCircleWord(w2)) {
            const c1 = circleOf(w1), c2 = circleOf(w2);
            set(n, pick(circleCircle(c1.c, c1.r, c2.c, c2.r)));
          } else if (isCircleWord(w1) || isCircleWord(w2)) {
            const cw = isCircleWord(w1) ? w1 : w2, lw = isCircleWord(w1) ? w2 : w1;
            const [a, b] = pair(lw); const c = circleOf(cw);
            set(n, pick(lineCircle(a, b, c.c, c.r)));
          } else {
            const [a, b] = pair(w1); const [c, d] = pair(w2);
            set(n, lineIntersect(a, b, c, d));
          }
          dots.add(n);
          break;
        }
        case 'on': case 'thuoc': {
          const n = names(nameWords[0])[0], w = nameWords[1];
          if (isCircleWord(w)) {
            const c = circleOf(w);
            const t = num(opts.angle ?? opts._[0], 'angle') ?? 40;
            set(n, add(c.c, P(c.r * Math.cos(rad(t)), c.r * Math.sin(rad(t)))));
          } else {
            const [a, b] = pair(w);
            const t = num(opts.ratio ?? opts.t ?? opts._[0], 'ratio') ?? 0.4;
            set(n, add(a, mul(sub(b, a), t)));
          }
          dots.add(n);
          break;
        }
        case 'extend': case 'keodai': {
          const n = names(nameWords[0])[0]; const [a, b] = pair(nameWords[1]);
          const t = num(opts.ratio ?? opts.t ?? opts._[0], 'ratio') ?? 1.5;
          set(n, add(a, mul(sub(b, a), t))); dots.add(n);
          break;
        }
        case 'centroid': case 'orthocenter': case 'circumcenter': case 'incenter': case 'trongtam': case 'tructam': {
          const n = names(nameWords[0])[0];
          const [a, b, c] = nameWords.slice(1).flatMap(names).map(get);
          if (!c) throw new Error(`${cmd} cần 3 đỉnh tam giác`);
          if (cmd === 'centroid' || cmd === 'trongtam') set(n, P((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3));
          else if (cmd === 'circumcenter') set(n, circumcenter(a, b, c));
          else if (cmd === 'incenter') set(n, incenter(a, b, c));
          else set(n, lineIntersect(a, footOf(a, b, c), b, footOf(b, a, c)));
          dots.add(n);
          break;
        }
        case 'bisector': case 'phangiac': {
          const n = names(nameWords[0])[0], a = get(names(nameWords[1])[0]); const [b, c] = pair(nameWords[2]);
          const k = dist(a, b) / (dist(a, b) + dist(a, c));
          set(n, add(b, mul(sub(c, b), k))); dots.add(n);
          break;
        }
        case 'reflect': case 'doixung': {
          const n = names(nameWords[0])[0], a = get(names(nameWords[1])[0]); const ref = names(nameWords[2]);
          if (ref.length === 1) set(n, sub(mul(get(ref[0]), 2), a));
          else { const f = footOf(a, get(ref[0]), get(ref[1])); set(n, sub(mul(f, 2), a)); }
          dots.add(n);
          break;
        }
        case 'rotate': case 'quay': {
          const n = names(nameWords[0])[0], a = get(names(nameWords[1])[0]), o = get(names(nameWords[2])[0]);
          const t = num(opts.angle ?? opts._[0], 'angle') ?? 90;
          set(n, add(o, rot(sub(a, o), t))); dots.add(n);
          break;
        }
        case 'parallel': case 'perpendicular': case 'songsong': case 'vuonggoc': {
          // parallel E D AB BC : đường qua D song song AB cắt BC tại E
          const n = names(nameWords[0])[0], d = get(names(nameWords[1])[0]);
          const [a, b] = pair(nameWords[2]);
          let dir = sub(b, a);
          if (cmd === 'perpendicular' || cmd === 'vuonggoc') dir = rot(dir, 90);
          const target = nameWords[3];
          if (!target) throw new Error(`${cmd} cần đường thẳng để cắt, ví dụ: ${cmd} E D AB BC`);
          if (isCircleWord(target)) {
            const c = circleOf(target);
            const cands = lineCircle(d, add(d, dir), c.c, c.r);
            set(n, cands.find((p) => !near(p, d)) || cands[0]);
          } else {
            const [c1, c2] = pair(target);
            set(n, lineIntersect(d, add(d, dir), c1, c2));
          }
          dots.add(n);
          break;
        }
        case 'tangent': case 'tieptuyen': {
          // tangent T A (O) [side=2] : tiếp điểm T của tiếp tuyến kẻ từ A tới (O)
          const n = names(nameWords[0])[0], a = get(names(nameWords[1])[0]);
          const c = circleOf(nameWords.find(isCircleWord) || nameWords[2]);
          const d = dist(a, c.c);
          if (d <= c.r + 1e-9) throw new Error('Điểm nằm trong đường tròn, không kẻ được tiếp tuyến');
          const m = mul(add(a, c.c), 0.5);
          const pts2 = circleCircle(c.c, c.r, m, d / 2);
          set(n, Number(opts.side) === 2 ? pts2[1] : pts2[0]); dots.add(n);
          break;
        }
        case 'segment': case 'doan': case 'line': case 'ray': case 'duongthang': case 'tia': {
          const type = cmd === 'line' || cmd === 'duongthang' ? 'line' : cmd === 'ray' || cmd === 'tia' ? 'ray' : 'seg';
          const groups = nameWords.map(names);
          const segs = groups.every((g) => g.length === 2) ? groups : (() => { const flat = groups.flat(); const out = []; for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]); return out; })();
          if (!segs.length) throw new Error(`${cmd} cần tên 2 điểm, ví dụ ${cmd} AB`);
          segs.forEach(([a, b]) => { get(a); get(b); draws.push({ type, a, b, ...style, label: opts.label ?? strs[0] }); });
          break;
        }
        case 'rightangle': case 'gocvuong': {
          for (const w of nameWords) {
            const [a, v, b] = names(w);
            if (!b) throw new Error('rightangle cần 3 điểm, đỉnh ở giữa, ví dụ rightangle AHB');
            get(a); get(v); get(b);
            draws.push({ type: 'right', a, v, b });
          }
          break;
        }
        case 'angle': case 'goc': {
          const [a, v, b] = names(nameWords[0]);
          if (!b) throw new Error('angle cần 3 điểm, đỉnh ở giữa, ví dụ angle ABC');
          get(a); get(v); get(b);
          draws.push({ type: 'angle', a, v, b, arcs: Math.min(3, Math.max(1, Number(opts.arcs) || 1)), label: opts.label ?? strs[0] });
          break;
        }
        case 'ticks': case 'bang': {
          const n = Math.min(3, Math.max(1, Number(opts.n) || 1));
          for (const w of nameWords) { const [a, b] = names(w); get(a); get(b); draws.push({ type: 'ticks', a, b, n }); }
          break;
        }
        case 'label': case 'nhan': {
          const ns = names(nameWords[0]);
          const txt = strs[0] ?? opts.text ?? words.slice(1).join(' ');
          ns.forEach(get);
          draws.push(ns.length >= 2 ? { type: 'sidelabel', a: ns[0], b: ns[1], text: txt } : { type: 'note', a: ns[0], text: txt });
          break;
        }
        case 'dot': nameWords.flatMap(names).forEach((n) => { get(n); dots.add(n); }); break;
        case 'nodot': nameWords.flatMap(names).forEach((n) => dots.delete(n)); break;
        case 'hide': case 'an': nameWords.flatMap(names).forEach((n) => hidden.add(n)); break;
        case 'axes': case 'oxy': axes = { grid: words.includes('grid') }; break;
        default: throw new Error(`Lệnh không hỗ trợ: "${cmd}"`);
      }
    } catch (e) {
      errors.push(`Dòng ${no}: ${e.message}`);
    }
  }
  return { pts, circles, draws, hidden, dots, errors, axes };
}

// ---------- vẽ ----------
export function renderPlane(spec, { maxW = 520, maxH = 360 } = {}) {
  const g = buildPlane(spec);
  const { pts, draws, hidden, dots, axes } = g;
  if (!pts.size) return { svg: null, width: 0, height: 0, errors: g.errors.length ? g.errors : ['Hình chưa có điểm nào'] };

  // khung bao (gồm cả đường tròn, đường thẳng kéo dài)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (p, r = 0) => { minX = Math.min(minX, p.x - r); maxX = Math.max(maxX, p.x + r); minY = Math.min(minY, p.y - r); maxY = Math.max(maxY, p.y + r); };
  pts.forEach((p, n) => { if (!hidden.has(n) || true) grow(p); });
  for (const d of draws) if (d.type === 'circle') grow(pts.get(d.c), d.r);
  if (axes) { grow(P(0, 0)); }
  const ext = (a, b, k) => add(a, mul(sub(b, a), k));
  for (const d of draws) {
    if (d.type === 'line') { grow(ext(pts.get(d.a), pts.get(d.b), -0.25)); grow(ext(pts.get(d.a), pts.get(d.b), 1.25)); }
    if (d.type === 'ray') grow(ext(pts.get(d.a), pts.get(d.b), 1.3));
  }
  if (axes) { minX = Math.min(minX, -1); minY = Math.min(minY, -1); maxX += 0.8; maxY += 0.8; }
  const spanX = Math.max(maxX - minX, 1e-6), spanY = Math.max(maxY - minY, 1e-6);
  // nhãn số đo ("3 cm") nằm ngoài cạnh → chừa lề rộng hơn
  const PAD = draws.some((d) => d.type === 'sidelabel' || d.label) ? 52 : 30;
  let s = Math.min((maxW - 2 * PAD) / spanX, (maxH - 2 * PAD) / spanY);
  s = Math.min(s, 90); // hình nhỏ không bị phóng quá to
  const W = spanX * s + 2 * PAD, H = spanY * s + 2 * PAD;
  const X = (p) => PAD + (p.x - minX) * s;
  const Y = (p) => H - PAD - (p.y - minY) * s;
  const S = (p) => P(X(p), Y(p));
  const out = [];
  const stroke = (dashed, w = 1.6) => `stroke="${INK}" stroke-width="${w}" fill="none" stroke-linecap="round"${dashed ? ' stroke-dasharray="6 4"' : ''}`;

  if (axes) {
    const o = S(P(0, 0));
    if (axes.grid) {
      for (let x = Math.ceil(minX); x <= Math.floor(maxX); x++) out.push(`<line x1="${f2(X(P(x, 0)))}" y1="${f2(PAD / 2)}" x2="${f2(X(P(x, 0)))}" y2="${f2(H - PAD / 2)}" stroke="#d9dce6" stroke-width="0.8"/>`);
      for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) out.push(`<line x1="${f2(PAD / 2)}" y1="${f2(Y(P(0, y)))}" x2="${f2(W - PAD / 2)}" y2="${f2(Y(P(0, y)))}" stroke="#d9dce6" stroke-width="0.8"/>`);
    }
    out.push(arrowLine(P(PAD / 2, o.y), P(W - PAD / 3, o.y)), arrowLine(P(o.x, H - PAD / 2), P(o.x, PAD / 3)));
    out.push(labelText('x', { x: W - PAD / 3 - 4, y: o.y + 14, size: 15 }), labelText('y', { x: o.x - 12, y: PAD / 3 + 6, size: 15 }), labelText('O', { x: o.x - 11, y: o.y + 13, size: 15 }));
    for (let x = Math.ceil(minX); x <= Math.floor(maxX - 0.5); x++) if (x) { out.push(`<line x1="${f2(X(P(x, 0)))}" y1="${f2(o.y - 3)}" x2="${f2(X(P(x, 0)))}" y2="${f2(o.y + 3)}" stroke="${INK}" stroke-width="1"/>`); out.push(plainText(String(x).replace('-', '−'), { x: X(P(x, 0)), y: o.y + 14, size: 12 })); }
    for (let y = Math.ceil(minY); y <= Math.floor(maxY - 0.5); y++) if (y) { out.push(`<line x1="${f2(o.x - 3)}" y1="${f2(Y(P(0, y)))}" x2="${f2(o.x + 3)}" y2="${f2(Y(P(0, y)))}" stroke="${INK}" stroke-width="1"/>`); out.push(plainText(String(y).replace('-', '−'), { x: o.x - 12, y: Y(P(0, y)), size: 12 })); }
  }

  // tô màu đa giác
  for (const d of draws) if (d.type === 'fill') out.push(`<polygon points="${d.ns.map((n) => `${f2(X(pts.get(n)))},${f2(Y(pts.get(n)))}`).join(' ')}" fill="#e8ebfa" stroke="none"/>`);

  // bỏ đoạn trùng (giữ nét liền nếu có cả liền và đứt)
  const segKey = (a, b) => [a, b].sort().join('|');
  const solidSeg = new Set(draws.filter((d) => d.type === 'seg' && !d.dashed).map((d) => segKey(d.a, d.b)));
  const seen = new Set();
  for (const d of draws) {
    if (d.type === 'seg') {
      const k = `${segKey(d.a, d.b)}|${d.dashed ? 'd' : 's'}`;
      if (seen.has(k) || (d.dashed && solidSeg.has(segKey(d.a, d.b)))) continue;
      seen.add(k);
      const a = S(pts.get(d.a)), b = S(pts.get(d.b));
      out.push(`<line x1="${f2(a.x)}" y1="${f2(a.y)}" x2="${f2(b.x)}" y2="${f2(b.y)}" ${stroke(d.dashed)}/>`);
      if (d.label) out.push(sideLabel(a, b, d.label, pts, S));
    } else if (d.type === 'line' || d.type === 'ray') {
      const pa = pts.get(d.a), pb = pts.get(d.b);
      const a = S(d.type === 'line' ? ext(pa, pb, -0.25) : pa), b = S(ext(pa, pb, d.type === 'line' ? 1.25 : 1.3));
      out.push(`<line x1="${f2(a.x)}" y1="${f2(a.y)}" x2="${f2(b.x)}" y2="${f2(b.y)}" ${stroke(d.dashed)}/>`);
    } else if (d.type === 'circle') {
      const c = S(pts.get(d.c));
      out.push(`<circle cx="${f2(c.x)}" cy="${f2(c.y)}" r="${f2(d.r * s)}" ${stroke(d.dashed)}/>`);
    }
  }
  // ký hiệu góc, cạnh bằng nhau
  const drawnRight = new Set();
  for (const d of draws) {
    if (d.type === 'right') {
      const rk = [d.v, [d.a, d.b].sort().join('')].join('|');
      if (drawnRight.has(rk)) continue;
      drawnRight.add(rk);
      const v = S(pts.get(d.v)), a = S(pts.get(d.a)), b = S(pts.get(d.b));
      const k = Math.min(11, dist(v, a) / 3, dist(v, b) / 3);
      const ua = mul(unit(sub(a, v)), k), ub = mul(unit(sub(b, v)), k);
      const p1 = add(v, ua), p2 = add(add(v, ua), ub), p3 = add(v, ub);
      out.push(`<polyline points="${f2(p1.x)},${f2(p1.y)} ${f2(p2.x)},${f2(p2.y)} ${f2(p3.x)},${f2(p3.y)}" ${stroke(false, 1.2)}/>`);
    } else if (d.type === 'angle') {
      const v = S(pts.get(d.v)), a = S(pts.get(d.a)), b = S(pts.get(d.b));
      let t1 = Math.atan2(a.y - v.y, a.x - v.x), t2 = Math.atan2(b.y - v.y, b.x - v.x);
      let delta = t2 - t1;
      while (delta <= -Math.PI) delta += 2 * Math.PI;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      const base = Math.min(20, dist(v, a) / 2.5, dist(v, b) / 2.5);
      for (let i = 0; i < d.arcs; i++) {
        const r = base + i * 4;
        const s1 = add(v, P(r * Math.cos(t1), r * Math.sin(t1))), s2 = add(v, P(r * Math.cos(t1 + delta), r * Math.sin(t1 + delta)));
        out.push(`<path d="M ${f2(s1.x)} ${f2(s1.y)} A ${f2(r)} ${f2(r)} 0 0 ${delta > 0 ? 1 : 0} ${f2(s2.x)} ${f2(s2.y)}" ${stroke(false, 1.2)}/>`);
      }
      if (d.label) {
        const mid = t1 + delta / 2, r = base + d.arcs * 4 + 11;
        out.push(plainText(d.label, { x: v.x + r * Math.cos(mid), y: v.y + r * Math.sin(mid), size: 13 }));
      }
    } else if (d.type === 'ticks') {
      const a = S(pts.get(d.a)), b = S(pts.get(d.b));
      const m = mul(add(a, b), 0.5), u = unit(sub(b, a)), nrm = rot(u, 90);
      for (let i = 0; i < d.n; i++) {
        const c = add(m, mul(u, (i - (d.n - 1) / 2) * 4));
        const p1 = add(c, mul(nrm, 5)), p2 = sub(c, mul(nrm, 5));
        out.push(`<line x1="${f2(p1.x)}" y1="${f2(p1.y)}" x2="${f2(p2.x)}" y2="${f2(p2.y)}" ${stroke(false, 1.3)}/>`);
      }
    } else if (d.type === 'sidelabel') {
      out.push(sideLabel(S(pts.get(d.a)), S(pts.get(d.b)), d.text, pts, S));
    }
  }

  // điểm + nhãn
  const endpoints = new Set(draws.filter((d) => ['seg', 'line', 'ray'].includes(d.type) && !d.auto).flatMap((d) => [d.a, d.b]));
  const neighbours = new Map();
  for (const d of draws) if (['seg', 'line', 'ray'].includes(d.type)) {
    if (!neighbours.has(d.a)) neighbours.set(d.a, []);
    if (!neighbours.has(d.b)) neighbours.set(d.b, []);
    neighbours.get(d.a).push(d.b); neighbours.get(d.b).push(d.a);
  }
  let cx = 0, cy = 0; pts.forEach((p) => { cx += p.x; cy += p.y; });
  const center = P(cx / pts.size, cy / pts.size);
  const placed = [];
  pts.forEach((p, n) => {
    const sp = S(p);
    const showDot = dots.has(n) && (!endpoints.has(n) || draws.some((d) => d.type === 'circle' && d.c === n) || isInterior(n, p, draws, pts));
    if (showDot) out.push(`<circle cx="${f2(sp.x)}" cy="${f2(sp.y)}" r="2.4" fill="${INK}"/>`);
    if (hidden.has(n)) return;
    // hướng đặt nhãn: ngược với tổng các hướng cạnh nối tới điểm
    let dir = P(0, 0);
    for (const m of neighbours.get(n) || []) dir = add(dir, unit(sub(pts.get(m), p)));
    for (const d of draws) if (d.type === 'circle' && near(p, pts.get(d.c))) dir = add(dir, P(0.7, 0.7));
    let out2 = len(dir) > 0.2 ? mul(unit(dir), -1) : unit(sub(p, center));
    if (len(out2) < 0.5) out2 = P(-0.7, 0.7);
    let pos = add(sp, P(out2.x * 13, -out2.y * 13));
    // tránh đè nhãn khác
    for (let k = 0; k < 6 && placed.some((q) => dist(q, pos) < 14); k++) pos = add(sp, mul(unit(rot(sub(pos, sp), 35)), 15));
    placed.push(pos);
    out.push(labelText(n, { x: pos.x, y: pos.y + 1 }));
  });
  for (const d of draws) if (d.type === 'note') { const sp = S(pts.get(d.a)); out.push(plainText(d.text, { x: sp.x + 8, y: sp.y + 18, size: 13, anchor: 'start' })); }

  return { svg: wrapSvg(W, H, out.join('')), width: Math.round(W), height: Math.round(H), errors: g.errors, points: Object.fromEntries([...pts].map(([n, p]) => [n, { x: +p.x.toFixed(4), y: +p.y.toFixed(4) }])) };
}

/** Điểm nằm giữa một đoạn đã vẽ (không phải đầu mút) → vẫn vẽ chấm. */
function isInterior(n, p, draws, pts) {
  return draws.some((d) => d.type === 'seg' && d.a !== n && d.b !== n && (() => {
    const a = pts.get(d.a), b = pts.get(d.b);
    return Math.abs(cross(sub(b, a), sub(p, a))) / (dist(a, b) || 1) < 1e-6 && dot(sub(p, a), sub(b, a)) > 0 && dot(sub(p, b), sub(a, b)) > 0;
  })());
}

function sideLabel(a, b, text, pts, S) {
  // đặt nhãn số đo ra phía ngoài hình (xa tâm các điểm)
  let cx = 0, cy = 0; pts.forEach((p) => { const sp = S(p); cx += sp.x; cy += sp.y; });
  const c = P(cx / pts.size, cy / pts.size);
  const m = mul(add(a, b), 0.5);
  let nrm = rot(unit(sub(b, a)), 90);
  if (dot(nrm, sub(m, c)) < 0) nrm = mul(nrm, -1);
  const tw = String(text).length * 6.5;
  const pos = add(m, mul(nrm, 7 + Math.abs(nrm.x) * tw / 2 + Math.abs(nrm.y) * 7));
  return plainText(text, { x: pos.x, y: pos.y, size: 13 });
}

export function arrowLine(a, b) {
  const u = unit(sub(b, a)), nrm = rot(u, 90);
  const tip = b, l = sub(b, add(mul(u, 9), mul(nrm, 4))), r = sub(b, sub(mul(u, 9), mul(nrm, 4)));
  return `<line x1="${f2(a.x)}" y1="${f2(a.y)}" x2="${f2(b.x - u.x * 2)}" y2="${f2(b.y - u.y * 2)}" stroke="${INK}" stroke-width="1.2"/><polygon points="${f2(tip.x)},${f2(tip.y)} ${f2(l.x)},${f2(l.y)} ${f2(r.x)},${f2(r.y)}" fill="${INK}"/>`;
}

export const vec2 = { P, add, sub, mul, unit, rot, len, dist };
