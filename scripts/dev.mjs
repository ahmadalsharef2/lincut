// Dev runner: vite dev server + esbuild watch for electron + electron (restarted on main rebuild).
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import { watch } from 'node:fs'

const server = await createServer({ configFile: 'vite.config.ts' })
await server.listen()
const url = `http://localhost:${server.config.server.port}`
spawn(process.execPath, ['scripts/build-electron.mjs', '--watch'], { stdio: 'inherit' })

// VS Code terminals export ELECTRON_RUN_AS_NODE=1, which turns electron into plain node.
function cleanEnv(extra) {
  const env = { ...process.env, ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

let child = null
let timer = null
function launch() {
  if (child) child.kill()
  child = spawn('npx', ['electron', '.'], { stdio: 'inherit', env: cleanEnv({ VITE_DEV_SERVER_URL: url }) })
}
setTimeout(launch, 1500)
watch('dist-electron', () => { clearTimeout(timer); timer = setTimeout(launch, 400) })
