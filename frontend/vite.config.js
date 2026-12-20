import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = process.env.VITE_PROXY_TARGET || 'http://localhost:4000';
const here = path.dirname(fileURLToPath(import.meta.url));

function copyExamTemplates() {
  return {
    name: 'copy-exam-templates',
    closeBundle() {
      const source = path.resolve(here, '../templates/Ma_tran_va_dac_ta_de_kiem_tra_Template.xlsx');
      const targetDir = path.resolve(here, 'dist/templates');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.copyFileSync(source, path.join(targetDir, path.basename(source)));
    },
  };
}

export default defineConfig({
  plugins: [react(), copyExamTemplates()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.includes('react-router') || /node_modules[\\/]react[\\/]/.test(id)) return 'react';
          if (id.includes('recharts')) return 'charts';
          if (id.includes('react-markdown') || id.includes('remark-') || id.includes('micromark')) return 'markdown';
          if (id.includes('lucide-react')) return 'icons';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true, // cho phép mở từ điện thoại trong cùng mạng LAN
    proxy: {
      '/api': API,
      '/uploads': API,
      '/ws': { target: API, ws: true }, // WebSocket chat (production: nginx chuyển /ws)
    },
  },
});
