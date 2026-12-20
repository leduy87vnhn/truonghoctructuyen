// Dò cách TNR phục vụ đáp án: JS onclick, file js, PDF đáp án.
import fsp from 'node:fs/promises';

const dir = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const html = await fsp.readFile(`${dir}/tnr-detail.html`, 'utf8');

// 1) Các onclick / hàm JS trong trang
const fns = [...new Set([...html.matchAll(/onclick="([^"]+)"/g)].map((m) => m[1]))];
console.log('ONCLICKS:', fns.slice(0, 20).join('\n'));

// 2) Định nghĩa hàm dds_mo_de / tve_de_pdf nằm ở file js nào
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
console.log('SCRIPT FILES:', scripts.join('\n'));
for (const src of scripts.filter((s) => /\.js$/.test(s) && !/owl|select2|toastify|lightbox/i.test(s))) {
  const url = src.startsWith('http') ? src : `https://thuviennhatruong.edu.vn/thuviendientu_moi/${src.replace(/^\.\//, '')}`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const js = await res.text();
    const hits = [];
    for (const kw of ['dds_mo_de', 'tve_de_pdf', 'dap', 'answer', 'ajax', 'api/', 'lam_bai', 'lambai']) {
      const idxs = [];
      let i = -1;
      while ((i = js.indexOf(kw, i + 1)) >= 0 && idxs.length < 3) idxs.push(i);
      for (const j of idxs) hits.push(`[${kw}] ...${js.slice(Math.max(0, j - 100), j + 200).replace(/\s+/g, ' ')}...`);
    }
    console.log(`\n=== ${url} (${res.status}, ${js.length} bytes) ===`);
    console.log(hits.join('\n').slice(0, 4000));
  } catch (e) { console.log(`${url}: ERROR ${e.message}`); }
}

// 3) Đoán PDF đáp án
const base = 'tailieu/hotrorade/2026/12/de-kiem-tra-cuoi-hoc-ky-1-toan-lop-1-de-so-7-co-dap-an-lam-bai-online-nam-hoc-2026-2027-20261218';
const host = 'https://thuvienso.thuviennhatruong.edu.vn/';
for (const suffix of ['-de.pdf', '-da.pdf', '-dap-an.pdf', '-full.pdf', '.pdf', '-huong-dan.pdf', '-loigiai.pdf', '-dapan.pdf']) {
  try {
    const res = await fetch(host + base + suffix, { method: 'GET', headers: { 'User-Agent': UA, Range: 'bytes=0-200' }, signal: AbortSignal.timeout(12000) });
    console.log(`PDF ${suffix}: ${res.status} ${res.headers.get('content-type')} len=${res.headers.get('content-length')}`);
  } catch (e) { console.log(`PDF ${suffix}: ERROR ${e.message}`); }
}