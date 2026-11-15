// Local time formatting for the ruler and clip labels (kept here so the timeline does not depend on
// the implementation status of shared/time.ts formatters).
import type { Rational, Ticks } from '../../../shared/model/types'
import { TPS } from '../../../shared/time'

const pad2 = (n: number): string => (n < 10 ? '0' + n : String(n))

/** "HH:MM:SS:FF" */
export function fmtTimecode(t: Ticks, fps: Rational): string {
  const f = fps.num / fps.den || 30
  const totalFrames = Math.max(0, Math.floor((t / TPS) * f + 1e-6))
  const fpsInt = Math.round(f)
  const frames = totalFrames % fpsInt
  const totalSec = Math.floor(totalFrames / fpsInt)
  const s = totalSec % 60
  const m = Math.floor(totalSec / 60) % 60
  const h = Math.floor(totalSec / 3600)
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}:${pad2(frames)}`
}

/** "MM:SS" or "H:MM:SS" for ruler labels. */
export function fmtRuler(sec: number): string {
  const total = Math.round(sec)
  const s = total % 60
  const m = Math.floor(total / 60) % 60
  const h = Math.floor(total / 3600)
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`
}

/** Compact duration for small labels: "4.2s", "1:05". */
export function fmtShortDuration(t: Ticks): string {
  const sec = t / TPS
  if (sec < 60) return `${sec.toFixed(1)}s`
  return fmtRuler(sec)
}
