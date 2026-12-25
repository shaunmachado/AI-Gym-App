/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // `npm run dev:phone` serves the app over HTTPS to the home network on port 5174, with a
  // self-signed certificate. Browsers only open the camera on HTTPS or localhost, so this is
  // what lets a phone scan a barcode live. Plain `npm run dev` stays on localhost only.
  const phone = mode === 'phone'

  return {
    plugins: [react(), tailwindcss(), ...(phone ? [basicSsl()] : [])],
    server: {
      port: phone ? 5174 : 5173,
      strictPort: phone,
      host: phone,
      // The API is served from the same origin in development, so the HttpOnly
      // refresh-token cookie works without cross-site cookie settings.
      proxy: {
        '/api': 'http://localhost:8000',
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
    },
  }
})
