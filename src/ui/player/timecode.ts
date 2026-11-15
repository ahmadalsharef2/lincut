import type { Rational, Ticks } from '../../../shared/model/types.ts'
import { TPS, ticksPerFrame } from '../../../shared/time.ts'

const pad = (n: number) => String(n).padStart(2, '0')

/** "HH:MM:SS:FF" (same format as shared/time.ts formatTimecode; local so the player never depends on a stub). */
export function timecode(t: Ticks, fps: Rational): string {
  const v = Math.max(0, t)
  const s = Math.floor(v / TPS + 1e-9)
  const ff = Math.floor((v - s * TPS) / ticksPerFrame(fps) + 1e-9)
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(ff)}`
}
