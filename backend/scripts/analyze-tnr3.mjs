import fsp from 'node:fs/promises';
const dir = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';
const html = await fsp.readFile(`${dir}/tnr-detail.html`, 'utf8');
const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

// 1) Liệt kê tất cả <h2>/<h3> trong phần đề
const heads = [...body.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
console.log('HEADINGS:', JSON.stringify(heads, null, 1));

// 2) Đếm và in mẫu 1 câu tự luận (div.cau không có div.pa)
const causb = [...body.matchAll(/<div class="cau">([\s\S]*?)(?=<div class="cau">|<h3|$)/g)].map((m) => m[1]);
console.log('SO CAU:', causb.length);
const essay = causb.find((c) => !c.includes('class="pa"'));
if (essay) { console.log('--- ESSAY SAMPLE ---'); console.log(essay.replace(/<span class="katex[\s\S]*?<\/span><\/span><\/span>/g, '[KATEX]').replace(/\s+/g, ' ').slice(0, 1500)); }

// 3) Tìm khối có class chứa 'dap' hoặc 'huong' hoặc 'loi-giai' bất kể hoa thường
const cls = [...new Set([...body.matchAll(/class="([^"]*(?:dap|giai|huong|kq|ket)[^"]*)"/gi)].map((m) => m[1]))];
console.log('CLS candidates:', cls.join(' | '));

// 4) In 3000 ký tự ngay sau câu cuối cùng (sau div.cau cuối, trước footer)
const lastCau = body.lastIndexOf('<div class="cau">');
if (lastCau >= 0) {
  const after = body.slice(lastCau);
  const cut = after.search(/<div class="(tve|footer|gy-)/);
  console.log('--- AFTER LAST QUESTION (2500 chars) ---');
  console.log((cut > 0 ? after.slice(0, cut) : after).replace(/<span class="katex[\s\S]*?<\/span><\/span><\/span>/g, '[KATEX]').replace(/\s+/g, ' ').slice(0, 2500));
}