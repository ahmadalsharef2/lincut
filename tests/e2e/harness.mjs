// Playwright _electron launch helper (SPEC §16). Usage:
//   import { launch } from './harness.mjs'
//   const { app, page, dirs, close } = await launch()
//   await page.evaluate(() => window.__lincutTest.createProject({}))
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const FIXTURES = join(ROOT, 'tests', 'fixtures')
export const fixture = (name) => join(FIXTURES, name)

/**
 * Launch the built app (dist/ + dist-electron/) with LINCUT_TEST=1 and throwaway data/cache/config dirs.
 * @param {{ env?: Record<string,string>, keepDirs?: boolean, args?: string[], timeout?: number, dirs?: {data:string,cache:string,config:string} }} [opts]
 */
export async function launch(opts = {}) {
  const base = opts.dirs ? null : mkdtempSync(join(tmpdir(), 'lincut-e2e-'))
  const dirs = opts.dirs ?? { data: join(base, 'data'), cache: join(base, 'cache'), config: join(base, 'config') }
  const env = { ...process.env, LINCUT_TEST: '1', LINCUT_DATA_DIR: dirs.data, LINCUT_CACHE_DIR: dirs.cache, LINCUT_CONFIG_DIR: dirs.config, ...opts.env }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: [ROOT, ...(opts.args ?? [])], cwd: ROOT, env, timeout: opts.timeout ?? 30_000 })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.waitForLoadState('domcontentloaded')
  // wait until the renderer exposed its hooks
  await page.waitForFunction(() => !!window.__lincutTest && typeof window.__lincutTest.getProject === 'function', null, { timeout: opts.timeout ?? 30_000 })
  const close = async () => {
    await app.close().catch(() => {})
    if (base && !opts.keepDirs) rmSync(base, { recursive: true, force: true })
  }
  /** Call a window.__lincutTest hook by name. */
  const hook = (name, ...args) => page.evaluate(([n, a]) => window.__lincutTest[n](...a), [name, args])
  return { app, page, dirs, errors, close, hook }
}
