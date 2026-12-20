// Phân tích sâu tnr-detail.html: đáp án, tự luận, phần trang; + tải listing lớp 6/10/12 và trang toan lop-1 (phân trang).
import fsp from 'node:fs/promises';

const dir = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function save(name, url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
    const html = await res.text();
    await fsp.writeFile(`${dir}/${name}`, html);
    console.log(`${name}: ${res.status} ${html.length}`);
    return html;
  } catch (e) { console.log(`${name}: ERROR ${e.message}`); return null; }
}

const html = await fsp.readFile(`${dir}/tnr-detail.html`, 'utf8');
const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

// 1) Tìm "Phần II" (tự luận)
let i = body.indexOf('Phần II');
if (i < 0) i = body.indexOf('tự luận');
console.log('--- around "Phần II / tự luận" ---');
console.log(body.slice(i - 100, i + 2500).replace(/\s+/g, ' ').slice(0, 2600));

// 2) Tìm khối đáp án: các từ khóa
for (const kw of ['DAP_AN', 'dap_an', 'dapan', 'Huong dan', 'HUONG DAN', 'Loi giai', 'LOI GIAI', 'ket-qua', 'bang-dap-an']) {
  const j = body.indexOf(kw);
  if (j >= 0) { console.log(`--- keyword ${kw} at ${j} ---`); console.log(body.slice(j - 150, j + 800).replace(/\s+/g, ' ')); }
}

// 3) Cuối trang: 2000 ký tự cuối của #de-than hoặc body
const endIdx = body.lastIndexOf('</div>');
console.log('--- tail of body (1800 chars) ---');
console.log(body.slice(-1900).replace(/\s+/g, ' '));

// 4) Phân trang trên listing toan lop-1
const toan1 = await save('tnr-toan1.html', 'https://thuviennhatruong.edu.vn/de-thi/lop-1/toan');
if (toan1) {
  const pages = [...new Set([...toan1.matchAll(/href="([^"]*(?:page|trang)[^"]*)"/gi)].map((m) => m[1]))].slice(0, 20);
  console.log('--- pagination links on toan/lop-1 ---'); console.log(pages.join('\n'));
  const n = (toan1.match(/class="cau"/g) || []).length;
  const sach = [...new Set([...toan1.matchAll(/href="(\/thuviendientu_moi\/sach-[^"]+)"/g)].map((m) => m[1]))];
  console.log(`detail links on page: ${sach.length}`);
}

// 5) Listing lớp 6, 10, 12 — xem slug môn
for (const lop of [6, 10, 12]) {
  const h = await save(`tnr-lop${lop}.html`, `https://thuviennhatruong.edu.vn/de-thi/lop-${lop}`);
  if (h) {
    const slugs = [...new Set([...h.matchAll(/de-thi\/lop-\d+\/([a-z0-9-]+)"/g)].map((m) => m[1]))];
    console.log(`lop-${lop} subject slugs: ${slugs.join(', ')}`);
  }
}