// Đóng gói video thành HLS mã hóa AES-128 để người dùng chỉ xem được trong trình phát, không tải file .mp4 về.
// Đoạn video (.ts) mã hóa nằm công khai trong MEDIA_DIR; khóa giải mã lưu trong DB và chỉ cấp qua link ký số
// gắn với người dùng đã đăng nhập, hết hạn sau vài giờ.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

export const KEY_URI_PLACEHOLDER = 'KEY_URI';

/** Chạy ffmpeg (bản đi kèm gói ffmpeg-static, không cần cài trên server). */
export function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.FFMPEG_PATH || ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg lỗi (mã ${code}): ${err.split('\n').slice(-6).join(' ')}`))));
  });
}

/**
 * Cắt video thành các đoạn ~6 giây, mã hóa bằng một khóa ngẫu nhiên. Trả về { key, segments }.
 * Video nguồn đã là H.264/AAC thì sao chép luồng (nhanh), nếu không thì nén lại.
 */
export async function packageHls(srcFile, outDir) {
  const key = crypto.randomBytes(16);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hls-'));
  const keyFile = path.join(tmp, 'enc.key');
  const infoFile = path.join(tmp, 'enc.keyinfo');
  fs.writeFileSync(keyFile, key);
  fs.writeFileSync(infoFile, `${KEY_URI_PLACEHOLDER}\n${keyFile}\n${crypto.randomBytes(16).toString('hex')}\n`);
  const work = `${outDir}.tmp-${Date.now()}`;
  fs.mkdirSync(work, { recursive: true });
  const common = ['-hls_time', '6', '-hls_playlist_type', 'vod', '-hls_key_info_file', infoFile,
    '-hls_segment_filename', path.join(work, 'seg%03d.ts'), '-f', 'hls', path.join(work, 'index.m3u8')];
  try {
    try {
      await runFfmpeg(['-y', '-i', srcFile, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', ...common]);
    } catch {
      fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
      await runFfmpeg(['-y', '-i', srcFile, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', ...common]);
    }
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.renameSync(work, outDir);
  } catch (e) {
    fs.rmSync(work, { recursive: true, force: true });
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const segments = fs.readdirSync(outDir).filter((f) => f.endsWith('.ts')).length;
  return { key, segments };
}

/** Tổng thời lượng (giây) theo danh sách đoạn của index.m3u8. */
export function playlistDuration(dir) {
  try {
    const text = fs.readFileSync(path.join(dir, 'index.m3u8'), 'utf8');
    return Math.round([...text.matchAll(/#EXTINF:([\d.]+)/g)].reduce((t, m) => t + Number(m[1]), 0));
  } catch { return 0; }
}

/** Chụp một khung hình làm ảnh bìa (giây thứ `at`, rộng 1280px). */
export async function extractThumbnail(srcFile, outFile, at = 3) {
  await runFfmpeg(['-y', '-ss', String(at), '-i', srcFile, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '3', outFile]);
}
