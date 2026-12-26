/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))

/** `npm run mobile`: inside the app there is no website to fall back on, so say at once what is missing. */
function checkMobileSettings() {
  const env = loadEnv('mobile', here, 'VITE_')
  const wrong = ['VITE_API_BASE_URL', 'VITE_APP_URL'].filter((name) => !/^https:\/\/[^/]+/.test(env[name] ?? '') || /[/.]example\.com/.test(env[name]))
  if (wrong.length > 0) throw new Error(`The phone app needs the https:// addresses of the deployed app in frontend/.env.mobile.local: ${wrong.join(', ')}. See docs/mobile-app.md.`)
}

/**
 * The security rules of the real website (vercel.json), so that `npm run preview` and the browser
 * tests notice when a page breaks them. A backend on this computer is allowed too.
 */
function hostingHeaders(): Record<string, string> {
  const hosting = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf-8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[]
  }
  const everyPage = hosting.headers.find(({ source }) => source === '/(.*)')?.headers ?? []
  return Object.fromEntries(everyPage.map(({ key, value }) => [key, value.replace('connect-src', 'connect-src http://127.0.0.1:* http://localhost:*')]))
}

// The dev server proxies /api to the FastAPI backend, so the browser talks to
// a single origin during development and no CORS round-trips are needed.
export default defineConfig(({ mode, command }) => {
  if (mode === 'mobile' && command === 'build') checkMobileSettings()
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
      rollupOptions: {
        output: {
          // Long-lived vendor chunks: app updates do not force re-downloading these.
          manualChunks: {
            react: ['react', 'react-dom', 'react-dom/client', 'react-router-dom'],
            supabase: ['@supabase/supabase-js'],
            forms: ['react-hook-form', '@hookform/resolvers', 'zod'],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      },
    },
    preview: { headers: hostingHeaders() },
    test: {
      globals: true,
      environment: 'jsdom',
      // The browser tests in e2e/ run with Playwright.
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      // Long forms are typed key by key; with all files running at once that takes longer than 5 seconds.
      testTimeout: 20_000,
      // Tests must never reach a real Supabase project.
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_API_BASE_URL: '' },
    },
  }
})
