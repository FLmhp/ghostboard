import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

import { isPrivilegedSupabaseKey } from './src/lib/supabase-key.ts'

// Use one base for asset URLs, the manifest, and the service worker scope.
export default defineConfig(({ mode }) => {
  const appBase = process.env.GHOSTBOARD_BASE_PATH?.trim() || '/'
  if (!/^\/(?:[\w-]+(?:\/[\w-]+)*\/?)?$/.test(appBase)) {
    throw new Error('GHOSTBOARD_BASE_PATH must be a root-relative path such as /ghostboard/.')
  }
  const base = appBase.endsWith('/') ? appBase : `${appBase}/`
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (env.VITE_LLM_API_KEY || env.VITE_SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_SECRET_KEY
    || isPrivilegedSupabaseKey(env.VITE_SUPABASE_ANON_KEY?.trim() ?? '')) {
    throw new Error('VITE_* variables must not contain LLM keys or privileged Supabase keys.')
  }

  // Mock builds keep the in-memory repository and must never generate a
  // worker, manifest or registration script. The disabled plugin still
  // resolves `virtual:pwa-register` to its no-op stub.
  const mockRepository = env.VITE_GHOSTBOARD_REPOSITORY === 'mock'

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        disable: mockRepository,
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'icons.svg'],
        manifest: {
          name: 'GhostBoard — Offline-first BBS',
          short_name: 'GhostBoard',
          description: 'A resurrected BBS that keeps working when the network disappears.',
          theme_color: '#08110b',
          background_color: '#050805',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            { src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
            { src: `${base}icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
            {
              src: `${base}icons/icon-512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
          // autoUpdate implies both, but state them so the first load is
          // controlled without waiting for a second navigation.
          skipWaiting: true,
          clientsClaim: true,
        },
      }),
    ],
  }
})
