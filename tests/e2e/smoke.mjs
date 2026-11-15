// Launches the built app and screenshots it. Usage: node tests/e2e/smoke.mjs [out.png]
import { _electron as electron } from 'playwright'
const out = process.argv[2] || 'smoke.png'
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
const errors = []
win.on('pageerror', (e) => errors.push(String(e)))
win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(2500)
await win.screenshot({ path: out })
console.log(JSON.stringify({ title: await win.title(), errors }, null, 2))
await app.close()
