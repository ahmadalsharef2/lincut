// Runs every tests/e2e/*.e2e.mjs sequentially (each launches its own app via harness.mjs).
// Usage: node tests/e2e/run.mjs [filter]
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const filter = process.argv[2] ?? ''
const files = readdirSync(here).filter((f) => f.endsWith('.e2e.mjs') && f.includes(filter)).sort()
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
let failed = 0
for (const f of files) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [join(here, f)], { stdio: 'inherit', env })
  const ok = r.status === 0
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${f} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
}
console.log(`${files.length - failed}/${files.length} e2e files passed`)
process.exit(failed ? 1 : 0)
