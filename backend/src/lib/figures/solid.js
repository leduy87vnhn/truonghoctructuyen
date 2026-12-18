// Hình học không gian: hình chóp, lăng trụ, hộp, lập phương, nón, trụ, cầu.
// Vẽ theo phép chiếu song song (như SGK): cạnh khuất tự động vẽ nét đứt.
//   space
//   pyramid S.ABCD base=square side=4 h=5 apex=center
//   midpoint M SC
//   segment AM
import { evalConst } from './expr.js';
import { names } from './geometry.js';
import { INK, f2, labelText, plainText, specLines, tokenizeLine, wrapSvg } from './svg.js';

const V = (x, y, z) => ({ x, y, z });
const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a, k) => V(a.x * k, a.y * k, a.z * k);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a) => Math.sqrt(dot(a, a));
const rad = (d) => (d * Math.PI) / 180;

function num(v, label) {
  if (v == null || v === '') return undefined;
  try { return evalConst(String(v)); } catch { throw new Error(`Giá trị "${label}" không hợp lệ: ${v}`); }
}

/** "S.ABCD" → {apex:'S', base:[A,B,C,D]} ; "ABCD.A'B'C'D'" → {base, top}. */
function splitDot(word) {
  const [l, r] = String(word).split('.');
  return { left: names(l), right: names(r || '') };
}

function baseShape(ns, opts) {
  const n = ns.length;
  const side = num(opts.side ?? opts.a, 'side');
  const kind = (opts.base || (n === 4 ? 'square' : n === 3 ? (opts.equilateral ? 'equilateral' : opts.right ? 'right' : 'equilateral') : 'regular')).toLowerCase();
  const out = {};
  if (n === 3) {
    const s = side ?? 4;
    if (kind === 'right' || opts.right) {
      // góc vuông ở phía trước-trái, một cạnh góc vuông sang phải, một cạnh đi vào trong
      const R = opts.right || ns[1];
      const [X, Y] = ns.filter((m) => m !== R);
      const rx = num(opts[`${R}${X}`] ?? opts[`${X}${R}`] ?? opts.a, 'a') ?? s;
      const ry = num(opts[`${R}${Y}`] ?? opts[`${Y}${R}`] ?? opts.b, 'b') ?? s;
      out[R] = V(0, 0, 0); out[X] = V(0, rx, 0); out[Y] = V(ry, 0, 0);
      return out;
    }
    // tam giác đều (mặc định): A bên trái, C bên phải ở phía sau, B phía trước
    const [A, B, C] = ns;
    const H = (s * Math.sqrt(3)) / 2;
    out[A] = V(0, H, 0); out[C] = V(s, H, 0); out[B] = V(s / 2, 0, 0);
    return out;
  }
  if (n === 4) {
    const [A, B, C, D] = ns;
    let a = side ?? 4, b = num(opts.b, 'b') ?? a;
    if (kind === 'rectangle') { a = num(opts.a, 'a') ?? side ?? 5; b = num(opts.b, 'b') ?? 3; }
    if (kind === 'rhombus' || kind === 'parallelogram') {
      const t = num(opts.angle, 'angle') ?? 60;
      const ad = kind === 'rhombus' ? a : num(opts.b, 'b') ?? 3;
      out[A] = V(0, 0, 0); out[B] = V(a, 0, 0); out[D] = V(ad * Math.cos(rad(t)), ad * Math.sin(rad(t)), 0); out[C] = add(out[B], out[D]);
      return out;
    }
    if (kind === 'trapezoid') {
      const top = num(opts.b, 'b') ?? a / 2, h = num(opts.c ?? opts.d, 'c') ?? a * 0.7;
      out[A] = V(0, 0, 0); out[B] = V(a, 0, 0); out[C] = V(top, h, 0); out[D] = V(0, h, 0);
      return out;
    }
    out[A] = V(0, 0, 0); out[B] = V(a, 0, 0); out[C] = V(a, b, 0); out[D] = V(0, b, 0);
    return out;
  }
  // đa giác đều n cạnh
  const s = side ?? 3, R = s / (2 * Math.sin(Math.PI / n));
  ns.forEach((m, i) => { const t = rad(-90 - 180 / n + (360 * i) / n); out[m] = V(R * Math.cos(t), R * Math.sin(t), 0); });
  return out;
}

export function buildSpace(spec) {
  const pts = new Map();
  const faces = []; // mặt của khối đa diện (để xác định cạnh khuất)
  const edges = []; // {a,b, forced?: 'solid'|'dashed'}
  const extras = []; // đoạn người dùng thêm
  const marks = [];
  const fills = [];
  const rounds = []; // nón, trụ, cầu
  const hidden = new Set();
  const dots = new Set();
  const errors = [];
  const get = (n) => { if (!pts.has(n)) throw new Error(`Điểm ${n} chưa được dựng`); return pts.get(n); };
  const set = (n, p) => { if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error(`Không tính được tọa độ điểm ${n}`); pts.set(n, p); };
  const pair = (w) => { const ns = names(w); if (ns.length !== 2) throw new Error(`"${w}" phải gồm 2 điểm`); return ns; };
  const addEdge = (a, b) => edges.push({ a, b });

  for (const { no, text } of specLines(spec)) {
    try {
      const toks = tokenizeLine(text);
      const cmd = (toks.shift()?.word || '').toLowerCase();
      const words = toks.filter((t) => t.word).map((t) => t.word);
      const strs = toks.filter((t) => t.str != null).map((t) => t.str);
      const opts = {};
      for (const t of toks) if (t.key) opts[t.key] = t.value;
      for (const w of words) if (/^(dashed|solid|equilateral|fill)$/i.test(w)) opts[w.toLowerCase()] = true;
      const nameWords = words.filter((w) => names(w).length && !/^[a-z]/.test(w));

      switch (cmd) {
        case 'space': case 'solid': case 'khonggian': break;
        case 'point3': case 'point': {
          const n = names(nameWords[0])[0];
          const c = text.match(/(-?[\d.]+)\s*[,;\s]\s*(-?[\d.]+)\s*[,;\s]\s*(-?[\d.]+)\s*\)?\s*$/);
          if (!c) throw new Error(`Thiếu tọa độ, ví dụ: point3 ${n} 1 2 3`);
          set(n, V(+c[1], +c[2], +c[3])); dots.add(n);
          break;
        }
        case 'cube': case 'box': case 'prism': case 'langtru': case 'hop': case 'lapphuong': {
          const { left: base, right: top } = splitDot(nameWords[0]);
          if (base.length < 3 || top.length !== base.length) throw new Error(`Viết dạng ${cmd} ABCD.A'B'C'D' (đáy.dưới.đáy trên cùng số đỉnh)`);
          let shape, h;
          if (cmd === 'cube' || cmd === 'lapphuong') {
            const s = num(opts.side ?? opts.a, 'side') ?? 4;
            shape = baseShape(base, { base: 'square', side: s }); h = s;
          } else if (cmd === 'box' || cmd === 'hop') {
            const a = num(opts.a, 'a') ?? 5, b = num(opts.b, 'b') ?? 3;
            shape = baseShape(base, { base: 'rectangle', a, b }); h = num(opts.c ?? opts.h, 'c') ?? 3;
          } else {
            shape = baseShape(base, opts); h = num(opts.h, 'h') ?? 4;
          }
          base.forEach((n, i) => { set(n, shape[n]); set(top[i], add(shape[n], V(0, 0, h))); });
          const k = base.length;
          faces.push(base, [...top].reverse());
          for (let i = 0; i < k; i++) {
            const j = (i + 1) % k;
            faces.push([base[i], base[j], top[j], top[i]]);
            addEdge(base[i], base[j]); addEdge(top[i], top[j]); addEdge(base[i], top[i]);
          }
          break;
        }
        case 'pyramid': case 'chop': case 'tetrahedron': {
          const { left, right } = splitDot(nameWords[0]);
          const apexName = left[0], base = right;
          if (!apexName || base.length < 3) throw new Error('Viết dạng pyramid S.ABCD');
          const shape = baseShape(base, opts);
          base.forEach((n) => set(n, shape[n]));
          const h = num(opts.h, 'h') ?? 5;
          const where = opts.apex || 'center';
          let foot;
          if (where === 'center') { foot = V(0, 0, 0); base.forEach((n) => { foot = add(foot, shape[n]); }); foot = mul(foot, 1 / base.length); }
          else if (pts.has(where)) foot = get(where);
          else throw new Error(`apex=${where}: dùng center hoặc tên một đỉnh đáy`);
          set(apexName, add(foot, V(0, 0, h)));
          faces.push(base);
          for (let i = 0; i < base.length; i++) {
            const j = (i + 1) % base.length;
            faces.push([apexName, base[j], base[i]]);
            addEdge(base[i], base[j]); addEdge(apexName, base[i]);
          }
          break;
        }
        case 'cone': case 'non': case 'cylinder': case 'tru': case 'sphere': case 'cau': {
          const ns = nameWords.flatMap(names);
          const r = num(opts.r, 'r') ?? 2.5, h = num(opts.h, 'h') ?? 5;
          const type = { non: 'cone', tru: 'cylinder', cau: 'sphere' }[cmd] || cmd;
          if (type === 'cone') { const [S, O] = ns.length >= 2 ? ns : ['S', ns[0] || 'O']; set(O, V(0, 0, 0)); set(S, V(0, 0, h)); rounds.push({ type, O, S, r, h }); dots.add(O); }
          if (type === 'cylinder') { const [O, O2] = ns.length >= 2 ? ns : [ns[0] || 'O', "O'"]; set(O, V(0, 0, 0)); set(O2, V(0, 0, h)); rounds.push({ type, O, O2, r, h }); dots.add(O); dots.add(O2); }
          if (type === 'sphere') { const O = ns[0] || 'O'; set(O, V(0, 0, 0)); rounds.push({ type, O, r }); dots.add(O); }
          break;
        }
        case 'midpoint': case 'trungdiem': { const n = names(nameWords[0])[0]; const [a, b] = pair(nameWords[1]); set(n, mul(add(get(a), get(b)), 0.5)); dots.add(n); break; }
        case 'on': case 'thuoc': {
          const n = names(nameWords[0])[0]; const [a, b] = pair(nameWords[1]);
          const t = num(opts.ratio ?? opts.t ?? words.find((w) => /^[\d./]+$/.test(w)), 'ratio') ?? 0.4;
          set(n, add(get(a), mul(sub(get(b), get(a)), t))); dots.add(n);
          break;
        }
        case 'center': case 'centroid': case 'tam': {
          const n = names(nameWords[0])[0]; const ns = nameWords.slice(1).flatMap(names);
          let c = V(0, 0, 0); ns.forEach((m) => { c = add(c, get(m)); }); set(n, mul(c, 1 / ns.length)); dots.add(n);
          break;
        }
        case 'foot': case 'hinhchieu': {
          const n = names(nameWords[0])[0]; const p = get(names(nameWords[1])[0]); const ref = names(nameWords[2]);
          if (ref.length === 2) { const [a, b] = ref.map(get); const d = sub(b, a); set(n, add(a, mul(d, dot(sub(p, a), d) / dot(d, d)))); }
          else if (ref.length >= 3) { const [a, b, c] = ref.map(get); const nn = cross(sub(b, a), sub(c, a)); set(n, sub(p, mul(nn, dot(sub(p, a), nn) / dot(nn, nn)))); }
          else throw new Error('foot cần đường thẳng (AB) hoặc mặt phẳng (ABC)');
          dots.add(n);
          break;
        }
        case 'intersect': case 'giaodiem': {
          const n = names(nameWords[0])[0]; const [a, b] = pair(nameWords[1]).map(get); const [c, d] = pair(nameWords[2]).map(get);
          // giao hai đường thẳng đồng phẳng (bình phương tối thiểu)
          const u = sub(b, a), v = sub(d, c), w = sub(a, c);
          const A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w);
          const den = A * C - B * B;
          if (Math.abs(den) < 1e-12) throw new Error('Hai đường thẳng song song');
          const s = (B * E - C * D) / den;
          set(n, add(a, mul(u, s))); dots.add(n);
          break;
        }
        case 'segment': case 'doan': {
          const groups = nameWords.map(names);
          const segs = groups.every((g) => g.length === 2) ? groups : (() => { const flat = groups.flat(); const o = []; for (let i = 0; i + 1 < flat.length; i += 2) o.push([flat[i], flat[i + 1]]); return o; })();
          segs.forEach(([a, b]) => { get(a); get(b); extras.push({ a, b, forced: opts.dashed ? 'dashed' : opts.solid ? 'solid' : null, label: opts.label ?? strs[0] }); });
          break;
        }
        case 'polygon': case 'section': case 'thietdien': {
          const ns = nameWords.flatMap(names); ns.forEach(get);
          fills.push(ns);
          for (let i = 0; i < ns.length; i++) extras.push({ a: ns[i], b: ns[(i + 1) % ns.length], forced: opts.dashed ? 'dashed' : null });
          break;
        }
        case 'rightangle': case 'gocvuong': for (const w of nameWords) { const [a, v, b] = names(w); get(a); get(v); get(b); marks.push({ type: 'right', a, v, b }); } break;
        case 'label': case 'nhan': { const ns = names(nameWords[0]); ns.forEach(get); marks.push({ type: 'sidelabel', a: ns[0], b: ns[1] || ns[0], text: strs[0] ?? opts.text ?? '' }); break; }
        case 'hide': case 'an': nameWords.flatMap(names).forEach((n) => hidden.add(n)); break;
        case 'dot': nameWords.flatMap(names).forEach((n) => dots.add(n)); break;
        default: throw new Error(`Lệnh không hỗ trợ trong hình không gian: "${cmd}"`);
      }
    } catch (e) {
      errors.push(`Dòng ${no}: ${e.message}`);
    }
  }
  return { pts, faces, edges, extras, marks, fills, rounds, hidden, dots, errors };
}

export function renderSpace(spec, { maxW = 480, maxH = 380 } = {}) {
  const g = buildSpace(spec);
  const { pts, faces, edges, extras, marks, fills, rounds, hidden, dots } = g;
  if (!pts.size) return { svg: null, width: 0, height: 0, errors: g.errors.length ? g.errors : ['Hình chưa có điểm nào'] };
  const onlyRound = rounds.length && !faces.length;
  const k = onlyRound ? 0.36 : 0.5, alpha = onlyRound ? 90 : 42;
  const proj = (p) => ({ x: p.x + k * p.y * Math.cos(rad(alpha)), y: p.z + k * p.y * Math.sin(rad(alpha)) });
  const view = V(-k * Math.cos(rad(alpha)), 1, -k * Math.sin(rad(alpha)));

  // pháp tuyến ngoài của từng mặt
  let centroid = V(0, 0, 0), cnt = 0;
  for (const f of faces) for (const n of f) { centroid = add(centroid, pts.get(n)); cnt++; }
  centroid = cnt ? mul(centroid, 1 / cnt) : centroid;
  const faceInfo = faces.map((f) => {
    const [a, b, c] = f.map((n) => pts.get(n));
    let nrm = cross(sub(b, a), sub(c, a));
    if (dot(nrm, sub(a, centroid)) < 0) nrm = mul(nrm, -1);
    return { f, nrm: mul(nrm, 1 / (len(nrm) || 1)), p0: a, front: dot(nrm, view) < -1e-9 };
  });
  const onFace = (p, fi) => Math.abs(dot(sub(p, fi.p0), fi.nrm)) < 1e-6 && insidePolygon(p, fi.f.map((n) => pts.get(n)), fi.nrm);
  const visiblePoint = (p) => {
    if (!faceInfo.length) return true;
    const inside = faceInfo.every((fi) => dot(sub(p, fi.p0), fi.nrm) < -1e-6);
    if (inside) return false;
    const on = faceInfo.filter((fi) => onFace(p, fi));
    if (on.length) return on.some((fi) => fi.front);
    // ngoài khối: khuất nếu bị khối che (tia nhìn đi qua khối)
    return !rayHitsSolid(p, view, faceInfo, pts);
  };
  const edgeKey = (a, b) => [a, b].sort().join('|');
  const edgeFaces = new Map();
  for (const fi of faceInfo) for (let i = 0; i < fi.f.length; i++) {
    const key = edgeKey(fi.f[i], fi.f[(i + 1) % fi.f.length]);
    if (!edgeFaces.has(key)) edgeFaces.set(key, []);
    edgeFaces.get(key).push(fi);
  }
  const segs = [];
  const seen = new Set();
  for (const e of edges) {
    const key = edgeKey(e.a, e.b); if (seen.has(key)) continue; seen.add(key);
    const fl = edgeFaces.get(key) || [];
    segs.push({ a: e.a, b: e.b, dashed: fl.length ? !fl.some((fi) => fi.front) : false });
  }
  for (const e of extras) {
    const key = edgeKey(e.a, e.b);
    if (seen.has(key) && !e.forced && !e.label) continue;
    seen.add(key);
    const pa = pts.get(e.a), pb = pts.get(e.b);
    let dashed;
    if (e.forced) dashed = e.forced === 'dashed';
    else if (edgeFaces.has(key)) dashed = !edgeFaces.get(key).some((fi) => fi.front);
    else {
      // lấy mẫu vài điểm trên đoạn: khuất nếu phần lớn khuất
      let hid = 0; const N = 5;
      for (let i = 1; i <= N; i++) if (!visiblePoint(add(pa, mul(sub(pb, pa), i / (N + 1))))) hid++;
      dashed = hid > N / 2;
    }
    segs.push({ a: e.a, b: e.b, dashed, label: e.label });
  }

  // khung bao
  const all2d = [...pts.values()].map(proj);
  for (const r of rounds) {
    const c = proj(pts.get(r.O));
    all2d.push({ x: c.x - r.r, y: c.y - r.r }, { x: c.x + r.r, y: c.y + r.r });
    if (r.type !== 'sphere') { const t = proj(pts.get(r.S || r.O2)); all2d.push({ x: t.x - r.r, y: t.y + r.r * 0.4 }); }
  }
  const minX = Math.min(...all2d.map((p) => p.x)), maxX = Math.max(...all2d.map((p) => p.x));
  const minY = Math.min(...all2d.map((p) => p.y)), maxY = Math.max(...all2d.map((p) => p.y));
  const PAD = 30;
  const s = Math.min((maxW - 2 * PAD) / Math.max(maxX - minX, 1e-6), (maxH - 2 * PAD) / Math.max(maxY - minY, 1e-6), 90);
  const W = (maxX - minX) * s + 2 * PAD, H = (maxY - minY) * s + 2 * PAD;
  const S = (p3) => { const p = proj(p3); return { x: PAD + (p.x - minX) * s, y: H - PAD - (p.y - minY) * s }; };
  const out = [];
  const stroke = (dashed, w = 1.6) => `stroke="${INK}" stroke-width="${w}" fill="none" stroke-linecap="round"${dashed ? ' stroke-dasharray="6 4"' : ''}`;

  for (const f of fills) out.push(`<polygon points="${f.map((n) => { const p = S(pts.get(n)); return `${f2(p.x)},${f2(p.y)}`; }).join(' ')}" fill="#dfe4fb" fill-opacity="0.75" stroke="none"/>`);

  // vật thể tròn
  for (const r of rounds) {
    const c = S(pts.get(r.O)), rx = r.r * s, ry = r.r * s * (r.type === 'sphere' ? 0.32 : k);
    const arc = (cx, cy, t1, t2, dashed) => {
      const pts2 = [];
      for (let i = 0; i <= 40; i++) { const t = t1 + ((t2 - t1) * i) / 40; pts2.push(`${f2(cx + rx * Math.cos(t))},${f2(cy - ry * Math.sin(t))}`); }
      return `<polyline points="${pts2.join(' ')}" ${stroke(dashed)}/>`;
    };
    if (r.type === 'sphere') {
      out.push(`<circle cx="${f2(c.x)}" cy="${f2(c.y)}" r="${f2(rx)}" ${stroke(false)}/>`, arc(c.x, c.y, Math.PI, 2 * Math.PI, false), arc(c.x, c.y, 0, Math.PI, true));
    } else if (r.type === 'cylinder') {
      const t = S(pts.get(r.O2));
      out.push(arc(c.x, c.y, Math.PI, 2 * Math.PI, false), arc(c.x, c.y, 0, Math.PI, true), `<ellipse cx="${f2(t.x)}" cy="${f2(t.y)}" rx="${f2(rx)}" ry="${f2(ry)}" ${stroke(false)}/>`);
      out.push(`<line x1="${f2(c.x - rx)}" y1="${f2(c.y)}" x2="${f2(t.x - rx)}" y2="${f2(t.y)}" ${stroke(false)}/>`, `<line x1="${f2(c.x + rx)}" y1="${f2(c.y)}" x2="${f2(t.x + rx)}" y2="${f2(t.y)}" ${stroke(false)}/>`);
      out.push(`<line x1="${f2(c.x)}" y1="${f2(c.y)}" x2="${f2(t.x)}" y2="${f2(t.y)}" ${stroke(true)}/>`);
    } else {
      const ap = S(pts.get(r.S));
      const hpx = c.y - ap.y;
      const sinT = Math.min(0.99, ry / Math.max(hpx, 1e-6));
      const t0 = Math.asin(sinT);
      out.push(arc(c.x, c.y, Math.PI - t0, 2 * Math.PI + t0, false), arc(c.x, c.y, t0, Math.PI - t0, true));
      const tp = (t) => ({ x: c.x + rx * Math.cos(t), y: c.y - ry * Math.sin(t) });
      const p1 = tp(t0), p2 = tp(Math.PI - t0);
      out.push(`<line x1="${f2(ap.x)}" y1="${f2(ap.y)}" x2="${f2(p1.x)}" y2="${f2(p1.y)}" ${stroke(false)}/>`, `<line x1="${f2(ap.x)}" y1="${f2(ap.y)}" x2="${f2(p2.x)}" y2="${f2(p2.y)}" ${stroke(false)}/>`);
      out.push(`<line x1="${f2(ap.x)}" y1="${f2(ap.y)}" x2="${f2(c.x)}" y2="${f2(c.y)}" ${stroke(true)}/>`);
      out.push(`<line x1="${f2(c.x)}" y1="${f2(c.y)}" x2="${f2(c.x + rx)}" y2="${f2(c.y)}" ${stroke(true)}/>`);
    }
  }
  // nét đứt trước, nét liền sau (nét liền nằm trên)
  for (const sg of [...segs].sort((a, b) => Number(b.dashed) - Number(a.dashed))) {
    const a = S(pts.get(sg.a)), b = S(pts.get(sg.b));
    out.push(`<line x1="${f2(a.x)}" y1="${f2(a.y)}" x2="${f2(b.x)}" y2="${f2(b.y)}" ${stroke(sg.dashed)}/>`);
    if (sg.label) out.push(plainText(sg.label, { x: (a.x + b.x) / 2 + 10, y: (a.y + b.y) / 2 - 8, size: 13 }));
  }
  for (const m of marks) {
    if (m.type === 'right') {
      const v = S(pts.get(m.v)), a = S(pts.get(m.a)), b = S(pts.get(m.b));
      const u1 = norm2(a.x - v.x, a.y - v.y), u2 = norm2(b.x - v.x, b.y - v.y), q = 9;
      out.push(`<polyline points="${f2(v.x + u1.x * q)},${f2(v.y + u1.y * q)} ${f2(v.x + (u1.x + u2.x) * q)},${f2(v.y + (u1.y + u2.y) * q)} ${f2(v.x + u2.x * q)},${f2(v.y + u2.y * q)}" ${stroke(false, 1.1)}/>`);
    } else if (m.type === 'sidelabel') {
      const a = S(pts.get(m.a)), b = S(pts.get(m.b));
      out.push(plainText(m.text, { x: (a.x + b.x) / 2 + 12, y: (a.y + b.y) / 2 + 2, size: 13, anchor: 'start' }));
    }
  }
  // nhãn điểm: đẩy ra xa tâm hình
  const c2 = all2d.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  const cc = S(V(0, 0, 0)); void cc;
  const center = { x: PAD + (c2.x / all2d.length - minX) * s, y: H - PAD - (c2.y / all2d.length - minY) * s };
  const endpoints = new Set(segs.flatMap((x) => [x.a, x.b]));
  const placed = [];
  pts.forEach((p, n) => {
    const sp = S(p);
    if (dots.has(n) && (!endpoints.has(n) || segs.some((x) => x.a !== n && x.b !== n && onSeg2(sp, S(pts.get(x.a)), S(pts.get(x.b)))))) out.push(`<circle cx="${f2(sp.x)}" cy="${f2(sp.y)}" r="2.3" fill="${INK}"/>`);
    if (hidden.has(n)) return;
    let d = Math.hypot(sp.x - center.x, sp.y - center.y) < 4 ? { x: 0.75, y: 0.66 } : norm2(sp.x - center.x, sp.y - center.y);
    if (rounds.some((r) => r.O === n || r.O2 === n)) d = { x: 0.75, y: n === rounds.find((r) => r.O2 === n)?.O2 ? -0.66 : 0.66 };
    let pos = { x: sp.x + d.x * 13, y: sp.y + d.y * 13 };
    for (let i = 0; i < 6 && placed.some((q) => Math.hypot(q.x - pos.x, q.y - pos.y) < 14); i++) {
      const ang = Math.atan2(pos.y - sp.y, pos.x - sp.x) + 0.6; pos = { x: sp.x + 15 * Math.cos(ang), y: sp.y + 15 * Math.sin(ang) };
    }
    placed.push(pos);
    out.push(labelText(n, { x: pos.x, y: pos.y + 1 }));
  });
  return { svg: wrapSvg(W, H, out.join('')), width: Math.round(W), height: Math.round(H), errors: g.errors };
}

const norm2 = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
function onSeg2(p, a, b) {
  const cr = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  if (Math.abs(cr) / l > 0.5) return false;
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l);
  return t > 0.02 && t < 0.98;
}
function insidePolygon(p, poly, nrm) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (dot(cross(sub(b, a), sub(p, a)), nrm) < -1e-6 * (len(sub(b, a)) + 1)) {
      // thử chiều ngược lại (đa giác có thể quay ngược pháp tuyến)
      return poly.every((q, j) => dot(cross(sub(poly[(j + 1) % poly.length], q), sub(p, q)), nrm) <= 1e-6 * (len(sub(poly[(j + 1) % poly.length], q)) + 1));
    }
  }
  return true;
}
function rayHitsSolid(p, view, faceInfo, pts) {
  // tia từ điểm hướng về người xem (ngược chiều view) có cắt mặt nào không
  const dir = mul(view, -1);
  for (const fi of faceInfo) {
    const den = dot(fi.nrm, dir);
    if (Math.abs(den) < 1e-9) continue;
    const t = dot(sub(fi.p0, p), fi.nrm) / den;
    if (t <= 1e-6) continue;
    const q = add(p, mul(dir, t));
    if (insidePolygon(q, fi.f.map((n) => pts.get(n)), fi.nrm)) return true;
  }
  return false;
}
