import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

import { cloudflare } from "@cloudflare/vite-plugin";

import { NAVIGATE_FALLBACK_DENYLIST, runtimeCaching } from './pwa.config.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png', 'en.hilali.txt'],
      manifest: {
        name: 'Quran Words',
        short_name: 'Quran Words',
        description: 'Learn the Quran\'s most frequent Arabic words, a few a day.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f8f1e4',
        theme_color: '#f8f1e4',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,txt,webmanifest}'],
        globIgnores: ['**/node_modules/**/*'],
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
        runtimeCaching,
      },
    }),
    cloudflare(),
  ],
})
