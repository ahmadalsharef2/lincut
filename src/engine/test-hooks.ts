import { registerTestHook } from '../testing/hooks'
import { playheadStore } from '../store/playhead'
import type { PreviewEngine } from './types'

type EngineWithDiagnostics = PreviewEngine & {
  measureAudio?: (ms?: number) => Promise<{ state: string; rmsDb: number; peak: number }>
}

/** SPEC §4.2 hooks owned by W5: seek, play, pause, getPlayhead, renderStill, getAvStats (+ measureAudio, stillStats). */
export function registerEngineTestHooks(engine: EngineWithDiagnostics): void {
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
    registerTestHook('measureAudio', (...args: unknown[]) =>
      engine.measureAudio ? engine.measureAudio(Number(args[0]) || 500) : Promise.resolve({ state: 'unavailable', rmsDb: -Infinity, peak: 0 }),
    )
    // renderStill + per-region statistics, so tests do not ship whole frames over the bridge.
    // regions: [{x0,y0,x1,y1}] as fractions of the frame (top-left origin).
    registerTestHook('stillStats', async (...args: unknown[]) => {
      const t = Number(args[0]) || 0
      const size = (args[1] as { width: number; height: number } | undefined) ?? { width: 480, height: 270 }
      const regions = (args[2] as { x0: number; y0: number; x1: number; y1: number }[] | undefined) ?? [{ x0: 0, y0: 0, x1: 1, y1: 1 }]
      const still = await engine.renderStill(t, size)
      return regions.map((r) => regionStats(still, r))
    })
  } catch (err) {
    console.warn('[preview] test hooks unavailable', err)
  }
}

/** Mean colour, mean saturation (max−min) and near-white pixel count of a region of an RGBA still (top-down rows). */
export function regionStats(
  still: { width: number; height: number; rgba: Uint8Array },
  r: { x0: number; y0: number; x1: number; y1: number },
): { r: number; g: number; b: number; sat: number; white: number; n: number } {
  const { width: w, height: h, rgba } = still
  const x0 = Math.max(0, Math.floor(r.x0 * w))
  const x1 = Math.min(w, Math.ceil(r.x1 * w))
  const y0 = Math.max(0, Math.floor(r.y0 * h))
  const y1 = Math.min(h, Math.ceil(r.y1 * h))
  let sr = 0
  let sg = 0
  let sb = 0
  let ss = 0
  let white = 0
  let n = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4
      const R = rgba[i]
      const G = rgba[i + 1]
      const B = rgba[i + 2]
      sr += R
      sg += G
      sb += B
      ss += Math.max(R, G, B) - Math.min(R, G, B)
      if (R > 235 && G > 235 && B > 235) white++
      n++
    }
  }
  const d = Math.max(1, n)
  return { r: sr / d, g: sg / d, b: sb / d, sat: ss / d, white, n }
}
