// Preloaded images (thumbnail sheets, still images) and waveform peaks for canvas drawing.
import type { ID } from '../../../shared/model/types'
import type { PeaksData, ThumbSheet } from '../../../shared/ipc'
import { useMediaStore } from '../../store/media'

type Listener = () => void

const images = new Map<string, HTMLImageElement | 'error'>()
const peaksLocal = new Map<ID, PeaksData>()
const peaksPending = new Set<ID>()
const listeners = new Set<Listener>()

function notify(): void {
  for (const l of listeners) l()
}

/** Called whenever an image or peaks finished loading. */
export function onMediaCacheChange(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Returns the decoded image or null while it loads (a redraw is requested on load). */
export function getImage(url: string): HTMLImageElement | null {
  const hit = images.get(url)
  if (hit === 'error') return null
  if (hit) return hit.complete && hit.naturalWidth > 0 ? hit : null
  const img = new Image()
  img.decoding = 'async'
  img.onload = () => notify()
  img.onerror = () => {
    images.set(url, 'error')
  }
  img.src = url
  images.set(url, img)
  return null
}

export function thumbSheetsFor(assetId: ID): ThumbSheet[] {
  const st = useMediaStore.getState()
  const fromStore = st.thumbs?.[assetId]
  if (fromStore && fromStore.length) return fromStore
  return st.derived?.[assetId]?.thumbs ?? []
}

/** Pick the tier whose spacing is closest to the source seconds one tile spans. Exact tiers win over the keyframe pass. */
export function pickSheet(sheets: ThumbSheet[], secPerTile: number): ThumbSheet | null {
  let best: ThumbSheet | null = null
  let bestScore = Infinity
  for (const s of sheets) {
    if (!s.urls.length || s.count <= 0) continue
    const every = s.every > 0 ? s.every : 1
    const score = Math.abs(Math.log(every / Math.max(0.001, secPerTile))) + (s.approx ? 3 : 0)
    if (score < bestScore) {
      bestScore = score
      best = s
    }
  }
  return best
}

/** Peaks from the media store, else fetched once via IPC when the derived peaks job is done. */
export function getPeaks(assetId: ID): PeaksData | null {
  const st = useMediaStore.getState()
  const fromStore = st.peaks?.[assetId]
  if (fromStore) return fromStore
  const local = peaksLocal.get(assetId)
  if (local) return local
  const d = st.derived?.[assetId]
  if (d?.peaks?.status !== 'done' || peaksPending.has(assetId)) return null
  // Prefer the media store's own lazy loader when it has one (it fills st.peaks).
  const ensure = (st as unknown as { ensurePeaks?: (id: ID) => unknown }).ensurePeaks
  if (typeof ensure === 'function') {
    peaksPending.add(assetId)
    ensure(assetId)
    return null
  }
  if (typeof window !== 'undefined' && window.lincut) {
    peaksPending.add(assetId)
    window.lincut.media
      .peaks(assetId)
      .then((p) => {
        if (p && p.data) {
          // IPC may deliver a plain array / Uint8Array; normalise to Int8Array.
          const data = p.data instanceof Int8Array ? p.data : new Int8Array(p.data as ArrayLike<number>)
          peaksLocal.set(assetId, { peaksPerSec: p.peaksPerSec || 100, data })
          notify()
        }
      })
      .catch(() => {
        // keep pending so we do not hammer a failing channel
      })
  }
  return null
}
