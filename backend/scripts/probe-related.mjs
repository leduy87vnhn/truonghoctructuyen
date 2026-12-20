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

// 1) Đề thi thật của trường (không phải ngân hàng HanoiSoft)
const h = await save('tnr-school-exam.html', 'https://thpttrungvuonghungyen.thuviennhatruong.edu.vn/thuviendientu_moi/sach-337154-de-thi-hoc-ki-1-toan-8-nam-2025-2026-truong-thcs-huynh-thuc-khang-tinh-da-nang');
if (h) {
  const body = h.replace(/<script[\s\S]*?<\/script>/gi, '');
  // Có hiển thị nội dung công khai không, hay "Đăng nhập để đọc"?
  for (const kw of ['Đăng nhập để đọc', 'Nội dung đề', 'Câu 1', 'PHẦN', 'docviewer', 'docs.google', 'viewjss', 'flipbook', 'tve_doc']) {
    const i = body.indexOf(kw);
    if (i >= 0) console.log(`[${kw}] @${i}: ...${body.slice(i - 60, i + 240).replace(/\s+/g, ' ')}...`);
  }
}

// 2) Cây kiến thức — cấu trúc + link câu ôn tập có lời giải
const c = await fsp.readFile(`${dir}/../scrape-probe/tnr-cay.html`, 'utf8').catch(() => null) ?? await save('tnr-cay.html', 'https://thuviennhatruong.edu.vn/cay-kien-thuc');
if (c) {
  const links = [...new Set([...c.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))].filter((x) => /cay|on-tap|ly-thuyet|lop-/.test(x)).slice(0, 30);
  console.log('CAY links:', links.join('\n'));
}