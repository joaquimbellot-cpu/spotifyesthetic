import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Spotify only accepts 127.0.0.1 (not "localhost") as a local redirect address,
// so the dev server is pinned to it and to port 5173.
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true, open: true },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
})
