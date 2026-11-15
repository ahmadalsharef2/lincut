import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const page = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url))

// Two renderer pages: the editor (index.html) and the hidden export window (export.html, W6).
const input: Record<string, string> = { main: page('index.html') }
if (existsSync(page('export.html'))) input.export = page('export.html')

export default defineConfig({
  plugins: [react()],
  base: './',
  root: '.',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)), '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
  server: { port: 5199, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome140',
    rolldownOptions: { input },
  },
  worker: { format: 'es' },
})
