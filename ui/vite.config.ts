// Builds the browser client into dist/, which ships in the plugin: the
// server serves it, so an install needs no build step. Rebuild with
// `npm --prefix ui run build` after changing client/.
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'client',
  base: '/_/',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
})
