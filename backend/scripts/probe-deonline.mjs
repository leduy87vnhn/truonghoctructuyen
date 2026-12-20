// Kiểm tra /de-online/lop-X/mon: đề online có đáp án công khai?
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  return { status: res.status, html: await res.text() };
}

// 1) Trang danh sách đề online Toán lớp 1
const { status, html } = await get('https://thuviennhatruong.edu.vn/de-online/lop-1/toan');
console.log('de-online status', status, html.length);
const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

// Links trong trang
const links = [...new Set([...body.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))].filter((h) => /de-online|lam-bai|bai-lam/.test(h)).slice(0, 25);
console.log('LINKS:', links.join('\n'));

// Cấu trúc danh sách đề
const i = body.indexOf('de-than');
console.log('BODY SAMPLE (2000 chars after de-than):');
console.log(body.slice(i - 200, i + 1800).replace(/\s+/g, ' '));

// 2) Nếu có link đề cụ thể → tải và tìm đáp án
const detail = links.find((h) => /de-online\/lop-1\/toan\/.+/.test(h) && h !== 'de-online/lop-1/toan');
console.log('detail candidate:', detail);
if (detail) {
  const u = detail.startsWith('http') ? detail : 'https://thuviennhatruong.edu.vn/' + detail.replace(/^\//, '');
  const r2 = await get(u);
  console.log('detail page:', r2.status, r2.html.length);
  const b2 = r2.html.replace(/<script[\s\S]*?<\/script>/gi, '');
  for (const kw of ['Câu 1', 'Đáp án', 'đáp án', 'lời giải', 'Lời giải', 'Đăng nhập để']) {
    const j = b2.indexOf(kw);
    if (j >= 0) console.log(`[${kw}] @${j}: ...${b2.slice(j - 120, j + 420).replace(/\s+/g, ' ')}...`);
  }
  // Tìm khối đáp án cuối trang
  const k = b2.search(/dap-an|dapAn|DAP_AN|ket-qua|ketQua/i);
  if (k >= 0) console.log('[dap-an block]', b2.slice(k - 100, k + 800).replace(/\s+/g, ' '));
}