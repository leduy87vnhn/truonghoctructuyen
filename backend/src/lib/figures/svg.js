// Tiện ích dựng SVG dùng chung cho các loại hình.

export const INK = '#1b1f2e';
export const FONT = "'Times New Roman', Tinos, 'DejaVu Serif', serif";

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const f2 = (n) => (Math.round(n * 100) / 100).toString();

/** Nhãn điểm: A' → A′ ; A1 → A₁ (chỉ số dưới bằng tspan). */
export function labelText(name, { italic = true, size = 17, x, y, anchor = 'middle' } = {}) {
  const m = String(name).match(/^([A-Za-zΑ-Ωα-ω]+)(_?\{?(\d+)\}?)?('*)$/);
  const style = `font-family="${FONT}" font-size="${size}"${italic ? ' font-style="italic"' : ''}`;
  if (!m) return `<text x="${f2(x)}" y="${f2(y)}" text-anchor="${anchor}" dominant-baseline="middle" ${style} fill="${INK}">${esc(name)}</text>`;
  const [, base, , sub, primes] = m;
  const prime = primes ? '′'.repeat(primes.length) : '';
  const subPart = sub ? `<tspan font-size="${Math.round(size * 0.68)}" dy="${f2(size * 0.28)}">${esc(sub)}</tspan>` : '';
  return `<text x="${f2(x)}" y="${f2(y)}" text-anchor="${anchor}" dominant-baseline="middle" ${style} fill="${INK}">${esc(base)}${prime ? `<tspan font-style="normal">${prime}</tspan>` : ''}${subPart}</text>`;
}

/** Văn bản thường (số đo, chú thích) — không in nghiêng. */
export function plainText(text, { x, y, size = 14, anchor = 'middle', italic = false, weight } = {}) {
  return `<text x="${f2(x)}" y="${f2(y)}" text-anchor="${anchor}" dominant-baseline="middle" font-family="${FONT}" font-size="${size}"${italic ? ' font-style="italic"' : ''}${weight ? ` font-weight="${weight}"` : ''} fill="${INK}">${esc(text)}</text>`;
}

export function wrapSvg(width, height, body) {
  const w = Math.round(width), h = Math.round(height);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;
}

/** Tách dòng lệnh thành token; giữ nguyên chuỗi trong "..." ; key=value thành {key, value}. */
export function tokenizeLine(line) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'(?=\s|$)|(\S+)/g;
  let m;
  while ((m = re.exec(line))) {
    if (m[1] != null || m[2] != null) { out.push({ str: m[1] ?? m[2] }); continue; }
    const raw = m[3];
    const kv = raw.match(/^([A-Za-z_][\w']*)=(.*)$/);
    if (kv) {
      let value = kv[2];
      // key="chuỗi có khoảng trắng"
      if (value.startsWith('"') && !value.endsWith('"') || value === '"') {
        const rest = line.slice(re.lastIndex);
        const close = rest.indexOf('"');
        if (close >= 0) { value = `${value}${rest.slice(0, close + 1)}`; re.lastIndex += close + 1; }
      }
      out.push({ key: kv[1], value: value.replace(/^"|"$/g, '') });
    } else out.push({ word: raw });
  }
  return out;
}

/** Bỏ chú thích (# hoặc //) và dòng trống. Trả về [{no, text}]. */
export function specLines(spec) {
  return String(spec || '').replace(/\r\n?/g, '\n').split('\n')
    .map((text, i) => ({ no: i + 1, text: text.replace(/(^|\s)(#|\/\/).*$/, '').trim() }))
    .filter((l) => l.text);
}
