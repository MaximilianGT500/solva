import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))
const at = (path: string) => resolve(here, path)

const replaced: Record<string, string> = {
  '../server/config.ts': 'config.ts',
  '../server/lib/crypto.ts': 'crypto.ts',
  '../server/lib/language.ts': 'language.ts',
  '../server/lib/storage.ts': 'storage.ts',
  '../server/mail/discover.ts': 'mail.ts',
  '../server/mail/engine.ts': 'mail.ts',
  '../server/mail/outbox.ts': 'mail.ts',
}

const swaps = new Map(Object.entries(replaced).map(([from, to]) => [at(from), at(to)]))

const inBrowser = (): Plugin => ({
  name: 'server-in-browser',
  enforce: 'pre',
  resolveId: (source, importer) => (importer && source.startsWith('.') ? swaps.get(resolve(dirname(importer), source)) : undefined),
})

export default defineConfig({
  root: here,
  base: './',
  publicDir: false,
  plugins: [inBrowser(), react(), tailwindcss()],
  resolve: { alias: { '@': at('../web'), '#shared': at('../shared') } },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: {
    outDir: at('dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: (path) => (path.endsWith('.woff2') ? true : undefined),
    rolldownOptions: {
      output: { codeSplitting: false, entryFileNames: 'solva.js', assetFileNames: '[name][extname]' },
    },
  },
})
