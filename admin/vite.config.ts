import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ mode }) => ({
  ...(mode === 'pages' && {
    base: '/school-bus/',
    resolve: {
      alias: [
        {
          find: /^\.\/platform\.ts$/,
          replacement: fileURLToPath(new URL('./pages/platform.ts', import.meta.url)),
        },
      ],
    },
  }),
  plugins: [vue(), tailwindcss()],
  server: { fs: { allow: ['..'] }, proxy: { '/api': 'http://127.0.0.1:4280' } },
  build: {
    chunkSizeWarningLimit: 800,
    ...(mode === 'pages' && { target: 'es2022', outDir: '../pages-dist', emptyOutDir: true }),
  },
}))
