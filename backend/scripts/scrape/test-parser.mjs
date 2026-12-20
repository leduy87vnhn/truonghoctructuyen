// Test parser với HTML đã tải sẵn.
import fsp from 'node:fs/promises';
import { parseExamDetail } from './tnr-parser.mjs';

const html = await fsp.readFile('d:/Projects/truonghoctructuyen/localdev/scrape-probe/tnr-detail.html', 'utf8');
const r = parseExamDetail(html, 'https://thuviennhatruong.edu.vn/thuviendientu_moi/sach-370137-test');
await fsp.writeFile('d:/Projects/truonghoctructuyen/localdev/scrape-probe/parsed-sample.json', JSON.stringify(r, null, 1));
console.log('TITLE:', r.title);
console.log('META:', JSON.stringify(r.meta));
console.log('SECTIONS:', JSON.stringify(r.sections));
console.log('QUESTIONS:', r.questionCount);
for (const q of r.questions) {
  console.log(`--- Câu ${q.number} [${q.type}] (${q.level}, ${q.points}đ) ---`);
}