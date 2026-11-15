import { registerTestHook } from '../../testing/hooks'
import { importPaths } from './actions'

let registered = false

/** SPEC §4.2 `importPaths(paths)` → ImportResult[]; imports into the open project like the Import button. */
export function registerAssetTestHooks(): void {
  if (registered) return
  registered = true
  try {
    registerTestHook('importPaths', (paths: string[]) => importPaths(paths))
  } catch {
    // test hooks unavailable outside LINCUT_TEST builds
  }
}
