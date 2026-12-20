// Dò dữ liệu nhúng (Next.js __NEXT_DATA__ / JSON) trong trang chi tiết phongthi.edu.vn
import fsp from 'node:fs/promises';

const dir = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';
const html = await fsp.readFile(`${dir}/phongthi-detail.html`, 'utf8');

// 1) __NEXT_DATA__?
const nd = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
if (nd) {
  console.log('__NEXT_DATA__ found, length', nd[1].length);
  const data = JSON.parse(nd[1]);
  await fsp.writeFile(`${dir}/phongthi-next-data.json`, JSON.stringify(data, null, 1));
  // In cấu trúc prop pageProps
  const pp = data?.props?.pageProps;
  console.log('pageProps keys:', pp ? Object.keys(pp) : 'none');
  console.log(JSON.stringify(pp, null, 1).slice(0, 3000));
} else {
  console.log('no __NEXT_DATA__');
  // 2) Tìm các script json khác / self.__next_f (RSC payload)
  const rsc = html.match(/self\.__next_f\.push/);
  console.log('RSC payload:', !!rsc);
  // Tìm chuỗi chứa "options" hoặc "correct" hoặc "answer"
  for (const kw of ['"correct"', 'answer', 'explanation', '"options"']) {
    const i = html.indexOf(kw);
    console.log(`kw ${kw}: ${i}`);
    if (i >= 0) console.log(html.slice(i - 200, i + 600).replace(/\s+/g, ' '));
  }
}