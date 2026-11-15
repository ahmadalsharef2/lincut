import { useEffect, useState } from 'react'
import type { Project, Ticks } from '../../../shared/model/types'
import { ticksPerFrame } from '../../../shared/time'
import { playheadStore } from '../../store/playhead'
import { useProjectStore } from '../../store/project'
import { previewEngine } from '../../engine'

/** Playhead time for React: immediate while paused, throttled to ~8 Hz during playback. */
export function usePlayheadT(): Ticks {
  const [t, setT] = useState<Ticks>(() => playheadStore.getState().t)
  useEffect(() => {
    let last = 0
    let pending: ReturnType<typeof setTimeout> | null = null
    const unsub = playheadStore.subscribe((s) => {
      if (!s.playing) {
        if (pending) {
          clearTimeout(pending)
          pending = null
        }
        setT(s.t)
        return
      }
      const now = performance.now()
      if (now - last > 120) {
        last = now
        setT(s.t)
      } else if (!pending) {
        pending = setTimeout(() => {
          pending = null
          last = performance.now()
          setT(playheadStore.getState().t)
        }, 120)
      }
    })
    return () => {
      unsub()
      if (pending) clearTimeout(pending)
    }
  }, [])
  return t
}

export function useProject(): Project | null {
  return useProjectStore((s) => s.project)
}

export function frameTicks(p: Project): Ticks {
  return ticksPerFrame(p.canvas.fps)
}

export function seekTo(t: Ticks): void {
  try {
    previewEngine.seek(t)
  } catch {
    // engine not attached yet
  }
}
