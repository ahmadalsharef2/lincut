// Dev runner: vite dev server + esbuild watch for electron main/preload + electron (restarted on rebuild).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, watch } from 'node:fs'
import path from 'node:path'
import { createServer } from 'vite'

const server = await createServer({ configFile: 'vite.config.ts' })
await server.listen()
const url = `http://localhost:${server.config.server.port}`
console.log(`[dev] renderer at ${url}`)
const builder = spawn(process.execPath, ['scripts/build-electron.mjs', '--watch'], { stdio: 'inherit' })

// VS Code terminals export ELECTRON_RUN_AS_NODE=1, which turns electron into plain node.
function cleanEnv(extra) {
  const env = { ...process.env, ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

const localElectron = path.resolve('node_modules/.bin/electron')
const electronBin = existsSync(localElectron) ? localElectron : 'electron'

let child = null
let restarting = false
let timer = null
function launch() {
  if (!existsSync('dist-electron/main.js') || !existsSync('dist-electron/preload.cjs')) { timer = setTimeout(launch, 300); return }
  if (child) {
    // Wait for the old instance to exit so it releases its locks before the new one starts.
    const old = child
    child = null
    restarting = true
    old.once('exit', () => launch())
    old.kill()
    return
  }
  child = spawn(electronBin, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env: cleanEnv({ VITE_DEV_SERVER_URL: url }) })
  child.on('exit', (code) => {
    if (restarting) { restarting = false; return }
    shutdown(code ?? 0)
  })
}
function shutdown(code) {
  builder.kill()
  void server.close().finally(() => process.exit(code))
}
process.on('SIGINT', () => { if (child) child.kill(); shutdown(0) })
process.on('SIGTERM', () => { if (child) child.kill(); shutdown(0) })

setTimeout(() => { if (!child) launch() }, 1200)
mkdirSync('dist-electron', { recursive: true })
watch('dist-electron', (_ev, file) => {
  if (!file || file.endsWith('.map')) return
  clearTimeout(timer)
  timer = setTimeout(launch, 400)
})
