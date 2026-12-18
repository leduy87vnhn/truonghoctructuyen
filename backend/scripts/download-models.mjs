// Tải model nhận diện bố cục trang đề (PP-DocLayoutV3, Apache-2.0, ~130 MB) dùng để cắt hình vẽ khi nhập đề có sẵn.
// Chạy trên CPU bằng onnxruntime-node. Chạy: npm run models:download
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const here = path.dirname(fileURLToPath(import.meta.url));
const MODELS = [{
  file: 'pp-doclayoutv3.onnx',
  url: 'https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx/resolve/main/inference.onnx',
  sha256: '45bf71750b00739a41fc209f132eb104a4d6b5bb29483c9078164d8b87cf28ba',
}];
const dir = path.resolve(here, '../models');
fs.mkdirSync(dir, { recursive: true });

const sha = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});

for (const m of MODELS) {
  const target = path.join(dir, m.file);
  if (fs.existsSync(target) && (await sha(target)) === m.sha256) { console.log(`✓ ${m.file} đã có`); continue; }
  console.log(`↓ Đang tải ${m.file} …`);
  const res = await fetch(m.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Tải ${m.url} thất bại: HTTP ${res.status}`);
  const tmp = `${target}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  const got = await sha(tmp);
  if (got !== m.sha256) { fs.rmSync(tmp, { force: true }); throw new Error(`${m.file}: sai SHA-256 (${got})`); }
  fs.renameSync(tmp, target);
  console.log(`✓ ${m.file} (${(fs.statSync(target).size / 1e6).toFixed(1)} MB)`);
}
