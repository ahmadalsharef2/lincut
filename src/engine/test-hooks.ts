import { registerTestHook } from '../testing/hooks'
import { playheadStore } from '../store/playhead'
import type { PreviewEngine } from './types'

/** SPEC §4.2 hooks owned by W5: seek, play, pause, getPlayhead, renderStill, getAvStats. */
export function registerEngineTestHooks(engine: PreviewEngine): void {
  try {
    registerTestHook('seek', (...args: unknown[]) => engine.seek(Number(args[0]) || 0))
    registerTestHook('play', () => engine.play())
    registerTestHook('pause', () => engine.pause())
    registerTestHook('getPlayhead', () => playheadStore.getState().t)
    registerTestHook('renderStill', (...args: unknown[]) => {
      const size = args[1] as { width: number; height: number } | undefined
      return engine.renderStill(Number(args[0]) || 0, size)
    })
    registerTestHook('getAvStats', () => ({ ...engine.getStats(), playing: engine.playing, t: playheadStore.getState().t }))
  } catch (err) {
    console.warn('[preview] test hooks unavailable', err)
  }
}
