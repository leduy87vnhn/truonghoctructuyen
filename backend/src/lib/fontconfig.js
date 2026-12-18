// Font cho sharp/librsvg khi dựng chữ trong SVG (nhãn hình, chữ trên ảnh): dùng Tinos (tương đương Times New Roman,
// đủ tiếng Việt) và DejaVu có sẵn trong node_modules, để không phụ thuộc font cài trên máy chủ (server Linux có thể
// không có font nào). Phải được nạp trước lần dựng chữ đầu tiên (fontconfig đọc biến môi trường khi khởi tạo).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function setup() {
  if (process.env.FONTCONFIG_FILE) return;
  try {
    const tinos = path.dirname(require.resolve('@expo-google-fonts/tinos/package.json'));
    const dejavu = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
    const cache = path.join(os.tmpdir(), 'tw-fontconfig-cache');
    fs.mkdirSync(cache, { recursive: true });
    const alias = (family, prefer) => `<alias><family>${family}</family><prefer><family>${prefer}</family></prefer></alias>`;
    const conf = `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
<dir>${tinos}</dir><dir>${dejavu}</dir><cachedir>${cache}</cachedir>
${alias('Times New Roman', 'Tinos')}${alias('serif', 'Tinos')}${alias('Arial', 'DejaVu Sans')}${alias('sans-serif', 'DejaVu Sans')}
</fontconfig>`;
    const file = path.join(os.tmpdir(), 'tw-fonts.conf');
    fs.writeFileSync(file, conf);
    process.env.FONTCONFIG_FILE = file;
  } catch (e) {
    console.warn('[fontconfig] không thiết lập được font cho sharp:', e?.message);
  }
}

setup();
