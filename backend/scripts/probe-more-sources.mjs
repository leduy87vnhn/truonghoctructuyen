// Dò các nguồn khác: có đáp án công khai trong HTML tĩnh không.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function probe(name, url, opts = {}) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'vi-VN,vi;q=0.9' }, signal: AbortSignal.timeout(20000), ...opts });
    const html = await res.text();
    console.log(`\n=== ${name}: ${res.status} ${html.length} bytes ${url}`);
    return html;
  } catch (e) { console.log(`\n=== ${name}: ERROR ${e.message} ${url}`); return null; }
}

function hasAnswers(html) {
  const marks = [];
  if (/đáp án/i.test(html)) marks.push('đáp án');
  if (/<div[^>]*>\s*<b>A\.<\/b>/i.test(html)) marks.push('A. inline');
  if (/Câu 1\./.test(html)) marks.push('Câu 1.');
  const i = html.search(/đáp án/i);
  if (i >= 0) marks.push('ctx: ' + html.slice(i - 80, i + 120).replace(/\s+/g, ' '));
  console.log('MARKS:', marks.join(' | ').slice(0, 400));
}

// 1) thuvienhoclieu — tìm trang đề kiểm tra
const thl = await probe('thuvienhoclieu trang chủ', 'https://thuvienhoclieu.com/');
if (thl) {
  const links = [...new Set([...thl.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))].filter((h) => /de-kiem-tra|de-thi|de-giua|de-cuoi/i.test(h)).slice(0, 15);
  console.log('links:', links.join('\n'));
  const one = links.find((h) => /de-kiem-tra|de-giua|de-cuoi/i.test(h));
  if (one) {
    const d = await probe('thuvienhoclieu chi tiết', one.startsWith('http') ? one : 'https://thuvienhoclieu.com/' + one.replace(/^\//, ''));
    if (d) hasAnswers(d);
  }
}

// 2) dethi.com.vn
const d1 = await probe('dethi.com.vn', 'https://dethi.com.vn/');
if (d1) hasAnswers(d1);

// 3) de.thuctap.vn (trước đó fail qua tool, thử trực tiếp)
const d2 = await probe('de.thuctap.vn', 'https://de.thuctap.vn/');

// 4) TNR "Đề thi online" + "Cây kiến thức"
const d3 = await probe('TNR de-thi-online', 'https://thuviennhatruong.edu.vn/de-thi-online');
const d4 = await probe('TNR cay-kien-thuc', 'https://thuviennhatruong.edu.vn/cay-kien-thuc');

// 5) Trang "Đề thi Học kì 1 Toán 8 trường THCS Huỳnh Thúc Kháng" — tìm link trong subdomain page trước
//    (liên quan: đây có thể là tài liệu doc có đáp án)
const d5 = await probe('TNR subdomain related', 'https://thpttrungvuonghungyen.thuviennhatruong.edu.vn/thuviendientu_moi/sach-369219-de-kiem-tra-cuoi-hoc-ky-1-toan-lop-8-de-so-1-co-dap-an-lam-bai-online-nam-hoc');
if (d5) {
  const rel = [...new Set([...d5.matchAll(/href="([^"]*huynh-thuc-khang[^"]*|[^"]*php-an[^"]*)"/gi)].map((m) => m[1]))].slice(0, 5);
  console.log('related links:', rel.join('\n'));
}