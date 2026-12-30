import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command, mode }) => {
  const isServe = command === 'serve';
  const env = loadEnv(mode, process.cwd(), '');
  const appBuildId = isServe
    ? 'dev'
    : `${(
        process.env.CF_PAGES_COMMIT_SHA ||
        process.env.VERCEL_GIT_COMMIT_SHA ||
        process.env.GITHUB_SHA ||
        'build'
      ).slice(0, 10)}-${Date.now()}`;

  const resolvedGasWebAppUrl = (
    process.env.VITE_GAS_WEBAPP_URL ||
    env.VITE_GAS_WEBAPP_URL ||
    process.env.GAS_WEBAPP_URL ||
    env.GAS_WEBAPP_URL ||
    ''
  )
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
      __SISMA_GAS_WEBAPP_URL__: JSON.stringify(resolvedGasWebAppUrl),
      ...(resolvedGasWebAppUrl
        ? { 'import.meta.env.VITE_GAS_WEBAPP_URL': JSON.stringify(resolvedGasWebAppUrl) }
        : {}),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'pwa-badge-96x96.png',
          'assets/aistudio/sisma-logo.png',
          'sisma-notif.mp3',
          'push-sw.js',
          'offline.html',
        ],
        manifest: {
          id: '/',
          name: "SISMA | Majlis Maulid Wat Ta'lim Hijratulfata",
          short_name: 'SISMA',
          description:
            "Sistem Informasi Majlis Maulid Wat Ta'lim Hijratulfata untuk mengelola data anggota, kegiatan, iuran kas/arisan, dan laporan.",
          theme_color: '#1277C9',
          background_color: '#1277C9',
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png?v=3',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png?v=3',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png?v=3',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-badge-96x96.png?v=3',
              sizes: '96x96',
              type: 'image/png',
              purpose: 'monochrome',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          ignoreURLParametersMatching: [/^v$/],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          importScripts: ['/push-sw.js?v=7'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/ws\//, /^\/version\.json$/, /^\/offline\.html$/],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,mp3,mpeg}'],
          globIgnores: [
            '**/assets/aistudio/image_*.png',
            '**/assets/aistudio/Gemini_*.jpg',
            '**/version.json',
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
        },
      }),
      // Copies src/assets and emits dist/version.json for automatic OTA updates
      {
        name: 'copy-unbundled-src-assets-and-version',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.join(distDir, 'version.json'),
              JSON.stringify({
                buildId: appBuildId,
                builtAt: new Date().toISOString(),
              }),
              'utf8'
            );
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
