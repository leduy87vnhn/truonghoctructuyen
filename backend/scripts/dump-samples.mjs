// Tải vài trang mẫu (danh sách + chi tiết) từ 2 nguồn để xem cấu trúc HTML.
import fsp from 'node:fs/promises';
import path from 'node:path';

const OUT = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';
await fsp.mkdir(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function save(name, url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
    const html = await res.text();
    await fsp.writeFile(path.join(OUT, name), html);
    console.log(`${name}: ${res.status} ${html.length} bytes  <- ${url}`);
    return html;
  } catch (e) {
    console.log(`${name}: ERROR ${e.message} <- ${url}`);
    return null;
  }
}

// 1) Danh sách lớp 1 + trang lọc theo môn (đoán URL)
const l1 = await save('tnr-lop1.html', 'https://thuviennhatruong.edu.vn/de-thi/lop-1');
if (l1) {
  // In các link chứa 'de-' hoặc 'sach-' để hiểu pattern URL chi tiết
  const links = [...l1.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  const uniq = [...new Set(links)].filter((h) => /de-kiem-tra|de-thi|sach-|de-thi-online/i.test(h)).slice(0, 40);
  console.log('--- TNR lop1 links ---');
  console.log(uniq.join('\n'));
  const subjLinks = [...new Set(links)].filter((h) => /mon|toan|tieng-viet|lop-1/i.test(h)).slice(0, 40);
  console.log('--- TNR lop1 subject/filter links ---');
  console.log(subjLinks.join('\n'));
}

// 2) Danh sách phongthi Toán 8 + link "Xem tất cả"
const p8 = await save('phongthi-toan8.html', 'https://phongthi.edu.vn/de-thi/toan/8');
if (p8) {
  const links = [...p8.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  const uniq = [...new Set(links)].filter((h) => /de-thi|kiem-tra|giua|cuoi|hoc-ky/i.test(h)).slice(0, 60);
  console.log('--- phongthi links ---');
  console.log(uniq.join('\n'));
}

// 3) Thử vài URL trang chi tiết猜测
await save('tnr-detail-try.html', 'https://thuviennhatruong.edu.vn/de-thi/lop-1/toan');
await save('phongthi-giua1.html', 'https://phongthi.edu.vn/de-thi/toan/8/giua-ki-1');
await save('phongthi-cuoi1.html', 'https://phongthi.edu.vn/de-thi/toan/8/cuoi-ki-1');