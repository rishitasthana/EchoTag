import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.png', 'favicon.ico', 'logo-mark.png', 'pcm-worklet.js'],
      manifest: {
        name: 'EchoTag — Audio & Video Intelligence',
        short_name: 'EchoTag',
        description: 'Transcribe, chapter, search, and explore recordings across lenses with offline read-only access.',
        theme_color: '#0e0e11',
        background_color: '#0e0e11',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/logo-mark.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/logo-mark.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/ws\//],
        runtimeCaching: [
          {
            // NEVER cache auth tokens, API keys, secrets, webhooks, or binary audio/video media
            urlPattern: /^\/api\/v1\/(auth|media|audio|api-keys|webhooks|integrations|subscriptions|ws\/|shared\/.*\/audio)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\/v1\/evaluation$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'echotag-public-meta',
              expiration: { maxEntries: 5, maxAgeSeconds: 86400 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        ws: true,
      },
      '/ws': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
