// The browser-level tests: the client's components mounted in happy-dom over
// a fake API (client/test/fake-api.ts). The server's tests run apart, under
// node --test.
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: { environment: 'happy-dom', include: ['client/test/*.test.tsx'] },
})
