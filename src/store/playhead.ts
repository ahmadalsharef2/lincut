// src/store/playhead.ts — W1. Vanilla playhead store (SPEC §4.2). W5 writes `t`/`playing` during playback;
// everyone else seeks through previewEngine.seek(t). rAF loops read getState(); React subscribes sparingly.
import { createStore } from 'zustand/vanilla'
import { useCallback, useSyncExternalStore } from 'react'
import type { Ticks } from '../../shared/model/types'

export interface PlayheadState { t: Ticks; playing: boolean; skimT: Ticks | null }

export const playheadStore = createStore<PlayheadState>()(() => ({ t: 0, playing: false, skimT: null }))

/** React hook over the playhead, throttled to at most one re-render per `throttleMs` while playing. */
export function usePlayhead<T>(selector: (s: PlayheadState) => T, throttleMs = 50): T {
  const subscribe = useCallback((cb: () => void) => {
    let last = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = playheadStore.subscribe(() => {
      const now = Date.now()
      if (now - last >= throttleMs) { last = now; cb(); return }
      if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); cb() }, throttleMs - (now - last))
    })
    return () => { unsub(); if (timer) clearTimeout(timer) }
  }, [throttleMs])
  return useSyncExternalStore(subscribe, () => selector(playheadStore.getState()))
}

export const usePlayheadT = (throttleMs?: number): Ticks => usePlayhead((s) => s.t, throttleMs)
export const usePlaying = (): boolean => usePlayhead((s) => s.playing, 0)
