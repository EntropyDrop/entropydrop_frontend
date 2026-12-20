import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { publicInfo } from './scripts/public-info'
import tailwindcss from '@tailwindcss/vite'
import { devTutorialLevel } from '../entropydrop_space/client/tools/dev-tutorial-level.mjs'

const spaceClientRoot = fileURLToPath(new URL('../entropydrop_space/client', import.meta.url))
const spaceIndexPath = fileURLToPath(new URL('../entropydrop_space/client/index.html', import.meta.url))
const spaceOfflineDistRoot = fileURLToPath(new URL('../entropydrop_space/dist/offline', import.meta.url))

const OFFLINE_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

function validateAnalyticsBuild(): Plugin {
  return {
    name: 'entropydrop-validate-analytics-build',
    apply: 'build',
    configResolved({ env }) {
      const scriptValue = env.VITE_UMAMI_SCRIPT_URL ?? ''
      const scriptUrl = URL.canParse(scriptValue) ? new URL(scriptValue) : null

      if (env.VITE_UMAMI_WEBSITE_ID && scriptValue) {
        const hostname = scriptUrl?.hostname.replace(/\.$/, '') ?? ''
        const isLoopback = hostname === 'localhost' || hostname.endsWith('.localhost') ||
          hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)

        if (scriptUrl?.protocol !== 'https:' || isLoopback) {
          throw new Error('VITE_UMAMI_SCRIPT_URL must be a non-loopback HTTPS URL for a build. Use npm run dev for a local tracker.')
        }
      }

      const apiUrl = env.VITE_API_BASE_URL ?? ''
      const isMainSiteRelease = URL.canParse(apiUrl) && new URL(apiUrl).origin === 'https://api.entropydrop.com'
      if (isMainSiteRelease && (
        !process.env.VITE_UMAMI_WEBSITE_ID?.trim() ||
        !process.env.VITE_UMAMI_SCRIPT_URL?.trim() ||
        scriptUrl?.origin !== 'https://analytics.entropydrop.com'
      )) {
        throw new Error('Use tools/deploy_aws.py to build the main site with UMAMI_WEBSITE_ID and an https://analytics.entropydrop.com script URL from the backend .env.prod.')
      }
    },
  }
}

/**
 * Mount the framework-independent Space document inside the main Vite server.
 * Production remains a separate build copied to dist/space/app, while development
 * uses one process and one browser origin for both applications.
 */
function spaceDevMount(): Plugin {
  return {
    name: 'entropydrop-space-dev-mount',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const requestUrl = request.url || '/'
        const url = new URL(requestUrl, 'http://vite.local')

        if (url.pathname === '/space/offline') {
          response.statusCode = 307
          response.setHeader('Location', `/space/offline/${url.search}`)
          response.end()
          return
        }

        if (url.pathname.startsWith('/space/offline/')) {
          const relativePath = decodeURIComponent(url.pathname.slice('/space/offline/'.length)) || 'index.html'
          const filePath = path.resolve(spaceOfflineDistRoot, relativePath)
          const normalizedRoot = spaceOfflineDistRoot.endsWith(path.sep) ? spaceOfflineDistRoot : `${spaceOfflineDistRoot}${path.sep}`
          if (filePath !== spaceOfflineDistRoot && !filePath.startsWith(normalizedRoot)) {
            response.statusCode = 403
            response.end('Forbidden')
            return
          }
          try {
            const info = await stat(filePath)
            if (!info.isFile()) {
              response.statusCode = 404
              response.end('Not found')
              return
            }
            const ext = path.extname(filePath).toLowerCase()
            response.statusCode = 200
            response.setHeader('Content-Type', OFFLINE_MIME_TYPES[ext] || 'application/octet-stream')
            response.end(await readFile(filePath))
          } catch {
            response.statusCode = 404
            response.setHeader('Content-Type', 'text/plain; charset=utf-8')
            response.end('Offline Space bundle not built yet. Run: npm run build:space-offline')
          }
          return
        }

        if (url.pathname !== '/space/app' && url.pathname !== '/space/app/' && url.pathname !== '/space/app/index.html') {
          next()
          return
        }

        const skyweaveAlias = url.searchParams.get('world') === 'skyweaver'
        if (skyweaveAlias) url.searchParams.set('world', 'skyweave')

        if (url.pathname === '/space/app' || skyweaveAlias) {
          response.statusCode = 307
          response.setHeader('Location', `/space/app/${url.search}`)
          response.end()
          return
        }

        try {
          const source = await readFile(spaceIndexPath, 'utf8')
          // Resolve Space's entry assets against its source tree, not the main site's.
          const mountedSource = source.replace(
            /(<(?:script|link)\b[^>]*?\s(?:src|href)=["'])\/src\//g,
            `$1/@fs/${spaceClientRoot}/src/`,
          )
          const html = await server.transformIndexHtml(requestUrl, mountedSource)
          response.statusCode = 200
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.end(html)
        } catch (error) {
          next(error as Error)
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    validateAnalyticsBuild(),
    publicInfo(),
    spaceDevMount(),
    devTutorialLevel({ root: spaceClientRoot }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    dedupe: ['three'],
  },
  server: {
    fs: {
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        fileURLToPath(new URL('../entropydrop_space', import.meta.url)),
      ],
    },
  },
  optimizeDeps: {
    // Space loads this WASM variant from a worker. Pre-bundling can strand the
    // module-relative WASM URL inside Vite's dependency cache.
    exclude: ['quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'],
  },
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id === '\0vite/preload-helper.js') {
            return 'vite-preload-helper';
          }
          if (id.includes('node_modules')) {
            // Keep Fiber's private scheduler here, but let Drei's shared helpers
            // split automatically so the post editor never imports the renderer.
            if (id.includes('/node_modules/@react-three/fiber/')) {
              return 'vendor-react-three';
            }
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/react-router/') ||
              id.includes('/node_modules/react-router-dom/') ||
              id.includes('/node_modules/scheduler/') ||
              // Recharts shares this shim with Fiber but must not pull in Three.js.
              id.includes('/node_modules/use-sync-external-store/')
            ) {
              return 'vendor-react';
            }
            // Allow examples, controls and loaders to follow their individual consumers.
            if (id.endsWith('/node_modules/three/build/three.core.js')) {
              return 'vendor-three-core';
            }
            if (id.endsWith('/node_modules/three/build/three.module.js')) {
              return 'vendor-three-webgl';
            }
            if (id.includes('/node_modules/lexical/') || id.includes('/node_modules/@lexical/')) {
              return 'vendor-lexical';
            }
            if (id.includes('framer-motion')) {
              return 'vendor-framer-motion';
            }
            if (id.includes('@iconify-json')) {
              return 'icons-pixelart';
            }
            if (id.includes('@iconify')) {
              return 'vendor-icons';
            }
            if (id.includes('@react-oauth/google')) {
              return 'vendor-google-auth';
            }
          }
        }
      }
    }
  }
})
