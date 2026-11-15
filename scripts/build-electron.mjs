// Bundles the Electron main + preload processes with esbuild.
import { build, context } from 'esbuild'

const watch = process.argv.includes('--watch')
const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  sourcemap: true,
  external: ['electron'],
  outdir: 'dist-electron',
  logLevel: 'info',
  alias: { '@shared': './shared' },
}
const configs = [
  { ...common, entryPoints: { main: 'electron/main/index.ts' }, format: 'esm', outExtension: { '.js': '.js' } },
  { ...common, entryPoints: { preload: 'electron/preload/index.ts' }, format: 'cjs', outExtension: { '.js': '.cjs' } },
]
if (watch) {
  for (const c of configs) await (await context(c)).watch()
} else {
  await Promise.all(configs.map((c) => build(c)))
}
