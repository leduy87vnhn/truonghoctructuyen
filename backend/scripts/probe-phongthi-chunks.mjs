import fsp from 'node:fs/promises';
const dir = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const html = await fsp.readFile(`${dir}/phongthi-detail.html`, 'utf8');

// 1) Liệt kê JS chunks
const chunks = [...new Set([...html.matchAll(/src="(\/_next\/[^"]+\.js)"/g)].map((m) => m[1]))];
console.log('chunks:', chunks.length);

// 2) Tải vài chunk liên quan (app/pages/main) và grep '/api/'
const interesting = chunks.filter((c) => /app|main|page|exam|de-thi/i.test(c)).slice(0, 12);
const found = new Set();
for (const c of interesting) {
  try {
    const res = await fetch('https://phongthi.edu.vn' + c, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const js = await res.text();
    for (const m of js.matchAll(/["'`](\/api\/[a-zA-Z0-9\/_\-\[\]\$\{\}\.]+)["'`]/g)) found.add(m[1]);
    for (const m of js.matchAll(/fetch\(["'`]([^"'`]+)["'`]/g)) if (!m[1].startsWith('data:')) found.add('fetch:' + m[1]);
  } catch (e) { console.log(c, 'ERR', e.message); }
}
console.log('API-ish strings:');
console.log([...found].join('\n'));

// 3) Thử thuvienhoclieu với header đầy đủ
try {
  const res = await fetch('https://thuvienhoclieu.com/', {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      Referer: 'https://www.google.com/',
      'Upgrade-Insecure-Requests': '1',
      'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site',
    },
    signal: AbortSignal.timeout(20000),
  });
  const t = await res.text();
  console.log('thuvienhoclieu retry:', res.status, t.length);
} catch (e) { console.log('thuvienhoclieu retry ERROR', e.message); }