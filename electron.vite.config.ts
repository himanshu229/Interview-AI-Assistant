import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: { build: { externalizeDeps: false } },
  renderer: {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'local-hmr-csp',
        apply: 'serve',
        transformIndexHtml(html) {
          return html
            .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
            .replace("connect-src 'none'", "connect-src 'self' ws://127.0.0.1:*")
        }
      }
    ],
    server: { host: '127.0.0.1' }
  }
})
