// Xem phần đầu trang chi tiết TNR (title/h1/meta) + cấu trúc Across subjects
import fsp from 'node:fs/promises';
const html = await fsp.readFile('d:/Projects/truonghoctructuyen/localdev/scrape-probe/tnr-detail.html', 'utf8');
const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
// h1/h2 đầu trang
const h1 = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
console.log('H1:', h1 ? h1[1].replace(/<[^>]+>/g, '').trim() : 'none');
const h2 = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
console.log('H2 first:', h2 ? h2[1].replace(/<[^>]+>/g, ' ').trim() : 'none');
// meta line
const meta = body.match(/<p class="meta">([\s\S]*?)<\/p>/);
console.log('META:', meta ? meta[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : 'none');
// og:title
const og = html.match(/property="og:title" content="([^"]+)"/);
console.log('OG TITLE:', og ? og[1] : 'none');
// section headers (PHẦN)
const secs = [...body.matchAll(/<h3>(PHẦN[^<]*)/g)].map((m) => m[1].trim());
console.log('SECTIONS:', JSON.stringify(secs));
// câu mẫu có "Mức" và câu có "[Biết" (loại khác?)
const mucs = [...body.matchAll(/<span class="muc">\[([^\]]+)\]/g)].map((m) => m[1]);
console.log('MUC sample:', JSON.stringify(mucs.slice(0, 12)));