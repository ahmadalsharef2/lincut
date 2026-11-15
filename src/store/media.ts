// src/store/media.ts — W1. Derived media state pushed from main (media:derived events), plus lazy peaks.
import { create } from 'zustand'
import type { ImportResult, MediaDerived, PeaksData, ThumbSheet } from '../../shared/ipc'
import type { ID } from '../../shared/model/types'
import { addAssets } from '../../shared/commands/project'
import { useProjectStore } from './project'

export interface MediaState {
  derived: Record<ID, MediaDerived>
  thumbs: Record<ID, ThumbSheet[]>
  peaks: Record<ID, PeaksData>
}

export interface MediaActions {
  /** Merge one derived record (also updates thumbs). */
  setDerived(d: MediaDerived): void
  setDerivedMany(list: MediaDerived[]): void
  /** Fetch waveform peaks once (no-op when loaded or in flight). */
  ensurePeaks(assetId: ID): Promise<PeaksData | null>
  /** Ask main for the current derived state of assets (e.g. after import). */
  refreshDerived(assetIds: ID[]): Promise<void>
  reset(): void
}

const peaksInFlight = new Map<ID, Promise<PeaksData | null>>()
const api = () => (typeof window !== 'undefined' ? window.lincut : undefined)

export const useMediaStore = create<MediaState & MediaActions>()((set, get) => ({
  derived: {},
  thumbs: {},
  peaks: {},

  setDerived(d) {
    if (!d || !d.assetId) return
    set((s) => ({ derived: { ...s.derived, [d.assetId]: d }, thumbs: { ...s.thumbs, [d.assetId]: d.thumbs ?? [] } }))
    // A finished peaks job invalidates a stale/empty cached copy.
    if (d.peaks?.status === 'done' && !get().peaks[d.assetId]) void get().ensurePeaks(d.assetId)
  },

  setDerivedMany(list) {
    if (!list.length) return
    set((s) => {
      const derived = { ...s.derived }
      const thumbs = { ...s.thumbs }
      for (const d of list) {
        if (!d?.assetId) continue
        derived[d.assetId] = d
        thumbs[d.assetId] = d.thumbs ?? []
      }
      return { derived, thumbs }
    })
  },

  ensurePeaks(assetId) {
    const have = get().peaks[assetId]
    if (have) return Promise.resolve(have)
    const pending = peaksInFlight.get(assetId)
    if (pending) return pending
    const lc = api()
    if (!lc?.media?.peaks) return Promise.resolve(null)
    const job = lc.media.peaks(assetId)
      .then((pk) => {
        if (pk && pk.data && pk.data.length) set((s) => ({ peaks: { ...s.peaks, [assetId]: pk } }))
        return pk ?? null
      })
      .catch(() => null)
      .finally(() => { peaksInFlight.delete(assetId) })
    peaksInFlight.set(assetId, job)
    return job
  },

  async refreshDerived(assetIds) {
    const lc = api()
    if (!lc?.media?.derived || !assetIds.length) return
    try {
      get().setDerivedMany(await lc.media.derived(assetIds))
    } catch (e) {
      console.warn('[lincut] media.derived failed', e)
    }
  },

  reset() {
    peaksInFlight.clear()
    set({ derived: {}, thumbs: {}, peaks: {} })
  },
}))

let mediaInstalled = false
/** Subscribe to media:derived events once (called by the store barrel). */
export function installMediaEvents(): void {
  if (mediaInstalled) return
  const lc = api()
  if (!lc?.media?.onDerived) return
  mediaInstalled = true
  lc.media.onDerived((d) => useMediaStore.getState().setDerived(d))
  // Drop cached derived state when the project closes.
  let lastId: ID | null = useProjectStore.getState().project?.id ?? null
  useProjectStore.subscribe((s) => {
    const id = s.project?.id ?? null
    if (id !== lastId) {
      if (lastId !== null && id === null) useMediaStore.getState().reset()
      lastId = id
    }
  })
}

/** Import files into the open project: media.import → addAssets (one undo step) → derived refresh. */
export async function importMediaPaths(paths: string[]): Promise<ImportResult[]> {
  const lc = api()
  const p = useProjectStore.getState().project
  if (!lc || !p || !paths.length) return []
  const results = await lc.media.import(p.id, paths)
  const assets = results.flatMap((r) => (r.asset ? [r.asset] : []))
  if (assets.length) {
    useProjectStore.getState().apply(addAssets, { assets }, 'Import media')
    void useMediaStore.getState().refreshDerived(assets.map((a) => a.id))
  }
  return results
}
