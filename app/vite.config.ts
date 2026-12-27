import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { parseAndWriteStories } from './scripts/parseStory.mjs'
import { buildMediaManifest } from './scripts/mediaManifest.mjs'

const APP_BASE = '/idea6_nb_en_story/'
const THEME_COLOR = '#7ec8c0'
const BACKGROUND_COLOR = '#f3ead8'

function parseStoriesPlugin(): Plugin {
  const storiesDir = fileURLToPath(new URL('../stories', import.meta.url))
  const interactionsDir = fileURLToPath(new URL('./public/stories/interactions', import.meta.url))

  return {
    name: 'parse-stories',
    buildStart() {
      parseAndWriteStories()
    },
    configureServer(server) {
      parseAndWriteStories()
      server.watcher.add(storiesDir)
      server.watcher.add(interactionsDir)
      server.watcher.on('all', (_event, file) => {
        if (
          (file.endsWith('.md') && file.includes(`${storiesDir}`)) ||
          (file.endsWith('.json') && file.includes(`${interactionsDir}`))
        ) {
          parseAndWriteStories()
        }
      })
    },
  }
}

const MEDIA_VIRTUAL = 'virtual:media-manifest'
const MEDIA_RESOLVED = `\0${MEDIA_VIRTUAL}`

function mediaManifestPlugin(): Plugin {
  const publicDir = fileURLToPath(new URL('./public', import.meta.url))
  const imagesDir = path.join(publicDir, 'images')
  const audioDir = path.join(publicDir, 'audio')
  const gamesDir = path.join(publicDir, 'games')
  const modelsDir = path.join(publicDir, 'models')
  let hashes: Record<string, string> = {}

  function refresh() {
    hashes = buildMediaManifest(publicDir)
  }

  return {
    name: 'media-manifest',
    buildStart() {
      refresh()
    },
    configureServer(server) {
      refresh()
      server.watcher.add(imagesDir)
      server.watcher.add(audioDir)
      server.watcher.add(gamesDir)
      server.watcher.add(modelsDir)
      server.watcher.on('all', (_event, file) => {
        if (
          !file.startsWith(imagesDir) &&
          !file.startsWith(audioDir) &&
          !file.startsWith(gamesDir) &&
          !file.startsWith(modelsDir)
        ) {
          return
        }
        refresh()
        const mod = server.moduleGraph.getModuleById(MEDIA_RESOLVED)
        if (mod) void server.reloadModule(mod)
      })
    },
    resolveId(id) {
      if (id === MEDIA_VIRTUAL) return MEDIA_RESOLVED
    },
    load(id) {
      if (id !== MEDIA_RESOLVED) return
      return `export default ${JSON.stringify(hashes)}`
    },
  }
}

export default defineConfig({
  base: APP_BASE,
  plugins: [
    vue(),
    parseStoriesPlugin(),
    mediaManifestPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      filename: 'sw.js',
      manifestFilename: 'manifest.json',
      includeAssets: ['favicon.png', 'appleTouchIcon.png', 'pwa192.png', 'pwa512.png'],
      manifest: {
        id: APP_BASE,
        name: 'Star Word Island',
        short_name: 'Star Words',
        description: 'Interactive illustrated English picture books and phonics practice games for kids.',
        lang: 'en',
        start_url: APP_BASE,
        scope: APP_BASE,
        display: 'standalone',
        orientation: 'any',
        background_color: BACKGROUND_COLOR,
        theme_color: THEME_COLOR,
        categories: ['education', 'kids'],
        icons: [
          {
            src: 'pwa192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: [
          'index.html',
          'manifest.json',
          '**/*.{js,css,woff,woff2}',
          'stories/**/*.json',
          'games/**/*.json',
        ],
        globIgnores: ['**/*.{mp3,ogg,m4a,wav,glb}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/images\/.*\.(?:webp|png|jpe?g|json)(?:\?|$)/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'story-image-cache-first-v0.6.28',
              expiration: {
                maxEntries: 1500,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /\/models\/.*\.glb(?:\?|$)/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'trophy-models-cache-first-v0.6.114',
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /\/audio\/.*(?:\.(?:mp3|ogg|m4a|wav)|\/timings\.json)(?:\?|$)/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'story-audio-cache-first-v0.6.28',
              rangeRequests: true,
              expiration: {
                maxEntries: 3000,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /\/games\/.*\.(?:webp|png|jpe?g|svg|mp3|json)(?:\?|$)/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'games-media-cache-first-v0.6.69',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /\/versions\.json$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'app-versions-network-first',
              networkTimeoutSeconds: 3,
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              matchOptions: {
                ignoreSearch: true,
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) {
            return 'three'
          }
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
