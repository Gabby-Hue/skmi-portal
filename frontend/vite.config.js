import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Saat dev, /api diteruskan ke backend Laravel (backend/). `npm start` di root menyalakan keduanya.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    server: { proxy: { '/api': { target: env.PORTAL_BACKEND_URL || 'http://127.0.0.1:8010', changeOrigin: true } } },
  }
})
