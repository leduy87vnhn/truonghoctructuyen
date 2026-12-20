// Phân tích cấu trúc 2 trang chi tiết đề: tìm khối chứa câu hỏi, phương án, đáp án.
import fsp from 'node:fs/promises';

const dir = 'd:/Projects/truonghoctructuyen/localdev/scrape-probe';

for (const file of ['phongthi-detail.html', 'tnr-detail.html']) {
  const html = await fsp.readFile(`${dir}/${file}`, 'utf8');
  console.log(`\n================ ${file} (${html.length} bytes) ================`);

  // Tách <body>
  const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

  // Tìm các đoạn quanh "Câu 1"
  const i1 = body.indexOf('Câu 1');
  if (i1 >= 0) {
    console.log('--- around "Câu 1" (raw html, 2500 chars) ---');
    console.log(body.slice(i1 - 300, i1 + 2200).replace(/\s+/g, ' '));
  } else {
    console.log('NO "Câu 1" found');
  }

  // Tìm đoạn quanh "Đáp án" / " đáp án"
  const m = body.match(/đáp án|dap-an|hướng dẫn|lời giải|CorrectAnswer/i);
  if (m) {
    const i2 = body.search(/đáp án|dap-an|hướng dẫn|lời giải/i);
    console.log('--- around answer keyword (raw html, 1500 chars) ---');
    console.log(body.slice(i2 - 200, i2 + 1300).replace(/\s+/g, ' '));
  }
}