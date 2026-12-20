// Probe nhanh: kết nối DB + khả năng fetch trực tiếp 2 nguồn đề thi.
import pg from 'pg';

const pool = new pg.Pool({ connectionString: 'postgres://postgres:postgres@localhost:5432/teacher_workspace', max: 2 });
try {
  const r = await pool.query(`select count(*)::int n from exams where status='published'`);
  console.log('DB OK, published exams:', r.rows[0].n);
  const s = await pool.query(`select code, name, levels from subjects where status='ACTIVE' order by sort_order`);
  console.log(s.rows.map((x) => `${x.code} | ${x.name} | ${JSON.stringify(x.levels)}`).join('\n'));
  const w = await pool.query(`select id, name from workspaces where name like '%công khai%'`);
  console.log('workspaces:', JSON.stringify(w.rows));
} catch (e) {
  console.log('DB ERROR:', e.message);
} finally {
  await pool.end();
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
for (const url of [
  'https://thuviennhatruong.edu.vn/de-thi/lop-1',
  'https://phongthi.edu.vn/de-thi/toan/8',
]) {
  try {
    const t0 = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    const html = await res.text();
    console.log(`FETCH ${url} -> ${res.status}, ${html.length} bytes, ${Date.now() - t0}ms`);
  } catch (e) {
    console.log(`FETCH ${url} -> ERROR: ${e.message}`);
  }
}