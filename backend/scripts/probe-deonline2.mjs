// Soi kỹ /de-online/lop-1/toan: dữ liệu nhúng trong script?
import fsp from 'node:fs/promises';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const res = await fetch('https://thuviennhatruong.edu.vn/de-online/lop-1/toan', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
const html = await res.text();
await fsp.writeFile('d:/Projects/truonghoctructuyen/localdev/scrape-probe/tnr-deonline.html', html);

// 1) Text content粗
const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
console.log('TEXT (first 1500):', text.slice(0, 1500));

// 2) Inline scripts có chứa câu hỏi/đáp án?
const inline = [...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
console.log('inline script count:', inline.length);
for (const s of inline) {
  if (/Câu|dapAn|dap_an|answer|correct|noiDung|questions/i.test(s)) {
    console.log('--- inline script with keywords (len', s.length, ') ---');
    console.log(s.replace(/\s+/g, ' ').slice(0, 1200));
  }
}

// 3) Khối "lam bai" / practice
const i = html.search(/lam-bai|lambai|practice|ckt-ontap|de-online/);
console.log('practice marker @', i);
if (i >= 0) console.log(html.slice(i - 200, i + 1000).replace(/\s+/g, ' '));