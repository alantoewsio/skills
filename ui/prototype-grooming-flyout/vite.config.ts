// PROTOTYPE, throwaway. Runs from ui/node_modules; serves this folder.
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  server: { port: 5198, strictPort: true, fs: { allow: ['..'] } },
})
