import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// In dev: /api proxies to the local Laravel portal backend (127.0.0.1:8001).
// Optional /sources/<app> proxy is kept for standalone frontend testing with .env.local.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxy = {
    '/api': {
      target: env.PORTAL_BACKEND_URL || 'http://127.0.0.1:8001',
      changeOrigin: true,
    },
  }
  for (const app of ['marketing', 'presensi', 'quotation']) {
    const url = env[`${app.toUpperCase()}_URL`], token = env[`${app.toUpperCase()}_TOKEN`]
    if (!url || !token) continue
    proxy[`/sources/${app}`] = {
      target: url, changeOrigin: true, secure: true,
      rewrite: (p) => '/api/portal/summary' + (p.includes('?') ? p.slice(p.indexOf('?')) : ''),
      headers: { 'X-Portal-Token': token },
    }
  }
  return { plugins: [react()], server: { proxy } }
})
