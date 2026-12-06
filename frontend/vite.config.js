import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.VITE_PROXY_TARGET || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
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
    },
  },
});
