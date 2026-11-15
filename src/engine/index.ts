// Preview engine singleton (SPEC §8.6). Everyone seeks via previewEngine.seek(t) and plays via previewEngine.toggle().
import { PreviewEngineImpl } from './engine'
import { registerEngineTestHooks } from './test-hooks'

export type { PreviewEngine, PreviewQuality, PreviewStats, PreviewViewport } from './types'
export { projectDuration } from './engine'

/** Concrete type: the §8.6 PreviewEngine plus a few helpers used by src/ui/player. */
export const previewEngine: PreviewEngineImpl = new PreviewEngineImpl()

registerEngineTestHooks(previewEngine)
