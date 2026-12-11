import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { publicMatchShellHtml } from './src/lib/publicMatchOg'

export default defineConfig({
  plugins: [react(), {
    // Emits dist/partido.html (index.html with match share tags) for the public match page.
    name: 'public-match-shell',
    apply: 'build',
    // Runs after Vite wrote index.html, whose asset links partido.html must share.
    writeBundle({ dir }) {
      if (!dir) throw new Error('public-match-shell needs an output directory')
      writeFileSync(join(dir, 'partido.html'), publicMatchShellHtml(readFileSync(join(dir, 'index.html'), 'utf8')))
    },
  }],
  build: {
    // The production CSP only allows same-origin fonts, so font files must never become data: URIs.
    assetsInlineLimit: (filePath) => (/\.(woff2?|ttf|otf)$/.test(filePath) ? false : undefined),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
