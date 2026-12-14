import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Data aplikasi: the dev server proxies /sources/<app> to each app's /api/portal/summary and adds the token.
// The token stays on the server side (no VITE_ prefix, so it is never bundled into the browser).
// shortcut: dev-only proxy, replace with the portal backend before deploying the portal.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxy = {}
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
