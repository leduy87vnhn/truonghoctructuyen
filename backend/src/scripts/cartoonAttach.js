// Gắn file video (đã chép lên server, vd. bằng scp) vào một tập Bài Giảng Qua Phim, giống như tải lên qua giao diện admin:
// chép vào MEDIA_DIR/cartoons/lop-<khối>/<bộ-môn>/tap-NN.mp4, đóng gói HLS mã hóa, chụp ảnh bìa nếu chưa có.
// Không đổi trạng thái tập (tập NHÁP vẫn chỉ admin thấy; admin tự bật hiển thị).
//
//   APP_ENV=deploy node src/scripts/cartoonAttach.js <khối> <NATURE_SOCIETY|MORAL> <số tập> <file.mp4>
import fs from 'node:fs';
import path from 'node:path';
import { query, pool } from '../db/pool.js';
import { buildHls, episodeBase, episodeDir } from '../modules/cartoons.js';
import { extractThumbnail } from '../lib/hls.js';
import { MEDIA_DIR } from '../modules/siteMedia.js';

const [grade, code, no, file] = process.argv.slice(2);
if (!grade || !code || !no || !file || !fs.existsSync(file)) {
  console.error('Cách dùng: node src/scripts/cartoonAttach.js <khối> <NATURE_SOCIETY|MORAL> <số tập> <file.mp4>');
  process.exit(2);
}
const abs = (rel) => path.join(MEDIA_DIR, ...rel.split('/'));
try {
  const { rows } = await query(
    `SELECT e.*, s.name AS subject_name FROM cartoon_episodes e JOIN subjects s ON s.id=e.subject_id
      WHERE e.grade_level=$1 AND s.code=$2 AND e.episode_no=$3`, [Number(grade), code, Number(no)]);
  const ep = rows[0];
  if (!ep) throw new Error('Không tìm thấy tập');
  const dir = episodeDir(ep.grade_level, ep.subject_name);
  const rel = `${dir}/${episodeBase(ep.episode_no)}${path.extname(file).toLowerCase()}`;
  fs.mkdirSync(abs(dir), { recursive: true });
  fs.copyFileSync(file, abs(rel));
  // thời lượng tính lại theo video mới
  await query(`UPDATE cartoon_episodes SET video_file=$2, video_source='server', duration_sec=NULL, updated_at=now() WHERE id=$1`, [ep.id, rel]);
  const r = await buildHls({ ...ep, video_file: rel });
  console.log('✔ HLS', r.dir, `(${r.segments} đoạn)`);
  const thumb = `${dir}/${episodeBase(ep.episode_no)}.jpg`;
  if (!ep.thumbnail_file || !fs.existsSync(abs(ep.thumbnail_file))) {
    await extractThumbnail(abs(rel), abs(thumb));
    await query(`UPDATE cartoon_episodes SET thumbnail_file=$2 WHERE id=$1`, [ep.id, thumb]);
    console.log('✔ ảnh bìa', thumb);
  }
  const { rows: [out] } = await query(`SELECT status, video_file, duration_sec FROM cartoon_episodes WHERE id=$1`, [ep.id]);
  console.log('✔', ep.title, out);
} catch (e) { console.error('✖', e.message); process.exitCode = 1; }
await pool?.end?.();
