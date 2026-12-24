import { defineConfig, type ViteDevServer, type PreviewServer } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { devDB } from './scripts/local-db.mjs'
import { api } from './server/worker.ts'
import type { D1Database } from '@cloudflare/workers-types'

function localApi(server: ViteDevServer | PreviewServer) {
  const db = devDB()
  server.httpServer?.once('close', db.close)
  server.middlewares.use((req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next()
    const host = req.headers.host
    const scheme = host === process.env.CODEX_PREVIEW_HOST ? 'https' : 'http'
    const request = new Request(scheme + '://' + host + req.url, {
      headers: req.headers as Record<string, string>,
      method: req.method,
      ...(req.method === 'POST' ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {}),
    })
    api(request, db as unknown as D1Database, db.files)
      .then(async (response) => {
        res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
      .catch(next)
  })
}

export default defineConfig({
  build: {
    rolldownOptions: {
      input: {
        library: fileURLToPath(new URL('./index.html', import.meta.url)),
        studio: fileURLToPath(new URL('./studio/index.html', import.meta.url)),
      },
    },
  },
  plugins: [
    react(),
    { name: 'bookstore-local-api', configureServer: localApi, configurePreviewServer: localApi },
  ],
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**'] } },
})
