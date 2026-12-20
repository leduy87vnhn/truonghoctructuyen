// Soi trang đề Tiếng Anh lớp 1: vì sao parse 0 câu?
import fsp from 'node:fs/promises';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const list = await (await fetch('https://thuviennhatruong.edu.vn/de-thi/lop-1/tieng-anh-phap-nga-trung-nhat', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })).text();
const links = [...new Set([...list.matchAll(/href="(\/thuviendientu_moi\/sach-[^"]+)"/g)].map((m) => m[1]))];
console.log('links:', links.length);
console.log('first 3:', links.slice(0, 3).join('\n'));

const det = await (await fetch('https://thuviennhatruong.edu.vn' + links[0], { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })).text();
await fsp.writeFile('d:/Projects/truonghoctructuyen/localdev/scrape-probe/tnr-tienganh-detail.html', det);
console.log('detail bytes:', det.length);

const body = det.replace(/<script[\s\S]*?<\/script>/gi, '');
console.log('has div.cau:', (body.match(/<div class="cau"/g) || []).length);
console.log('has de-than:', body.includes('de-than'));
console.log('has Nội dung đề:', body.includes('Nội dung đề'));
const h1 = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
console.log('H1:', h1 ? h1[1].replace(/<[^>]+>/g, '').trim() : 'none');
// tìm đoạn giữa "Nội dung" và cuối
const i = body.indexOf('de-than');
if (i >= 0) console.log('DE-THAN SAMPLE:', body.slice(i, i + 1500).replace(/\s+/g, ' '));
else {
  const j = body.search(/Đăng nhập để đọc|Nội dung tài liệu|tve-doc/);
  if (j >= 0) console.log('DOC VIEWER SAMPLE:', body.slice(j - 200, j + 800).replace(/\s+/g, ' '));
}