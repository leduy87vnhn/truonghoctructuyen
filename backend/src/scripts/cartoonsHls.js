// Đóng gói HLS mã hóa cho mọi tập phim có video trên server nhưng chưa đóng gói (vd. sau khi chép bằng scp).
//   APP_ENV=deploy node src/scripts/cartoonsHls.js [--all]   (--all: đóng gói lại cả tập đã có)
import { query, pool } from '../db/pool.js';
import { buildHls } from '../modules/cartoons.js';

const all = process.argv.includes('--all');
const { rows } = await query(`SELECT e.*, s.name AS subject_name FROM cartoon_episodes e JOIN subjects s ON s.id=e.subject_id
  WHERE e.video_file IS NOT NULL ${all ? '' : 'AND e.hls_ready_at IS NULL'} ORDER BY e.grade_level, e.episode_no`);
for (const ep of rows) {
  try {
    const r = await buildHls(ep);
    console.log('✔', `lớp ${ep.grade_level}`, ep.subject_name, `tập ${ep.episode_no}`, '→', r.dir, `(${r.segments} đoạn)`);
  } catch (e) { console.error('✖', ep.title, e.message); process.exitCode = 1; }
}
console.log(`xong ${rows.length} tập`);
await pool?.end?.();
