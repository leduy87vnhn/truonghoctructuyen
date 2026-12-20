// Kiểm tra "Cây kiến thức" TNR: câu ôn tập có lời giải công khai?
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  return { status: res.status, html: await res.text() };
}

const { status, html } = await get('https://thuviennhatruong.edu.vn/cay-kien-thuc/toan/1');
console.log('status', status, html.length);
const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

// Các link bên trong
const links = [...new Set([...body.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))].filter((h) => /cay-kien-thuc|bai-|chuong|lop-1/.test(h)).slice(0, 30);
console.log('LINKS:', links.join('\n'));

// Tìm dấu hiệu lời giải công khai
for (const kw of ['lời giải', 'Lời giải', 'đáp án', 'Đáp án', 'Đăng nhập', 'login']) {
  const i = body.indexOf(kw);
  if (i >= 0) console.log(`[${kw}] @${i}: ...${body.slice(i - 100, i + 250).replace(/\s+/g, ' ')}...`);
}

// Nếu có link bài lý thuyết → tải 1 trang để xem cấu trúc câu ôn tập
const lesson = links.find((h) => /bai-|chuong-|\.html$/.test(h) && !/cay-kien-thuc\/(toan|tieng|dao|tu-nhien)/.test(h));
console.log('lesson link candidate:', lesson);
if (lesson) {
  const u = lesson.startsWith('http') ? lesson : 'https://thuviennhatruong.edu.vn/' + lesson.replace(/^\//, '');
  const r2 = await get(u);
  console.log('lesson page:', r2.status, r2.html.length);
  const b2 = r2.html.replace(/<script[\s\S]*?<\/script>/gi, '');
  for (const kw of ['Câu 1', 'lời giải', 'Lời giải', 'Đáp án', 'Đăng nhập để']) {
    const i = b2.indexOf(kw);
    if (i >= 0) console.log(`[${kw}] @${i}: ...${b2.slice(i - 100, i + 400).replace(/\s+/g, ' ')}...`);
  }
}