import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: { fs: { allow: ['..'] }, proxy: { '/api': 'http://127.0.0.1:4280' } },
  build: { chunkSizeWarningLimit: 800 },
})
