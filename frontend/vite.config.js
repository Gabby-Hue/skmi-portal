import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Saat dev, /api diteruskan ke backend Laravel (backend/, php artisan serve --port=8010).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8010' } },
})
