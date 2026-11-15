import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { X } from 'lucide-react'
import type { Crop } from '../../../shared/model/types.ts'
import { updateClip } from '../../../shared/commands/index.ts'
import { ticksToSec } from '../../../shared/time.ts'
import { useProjectStore } from '../../store/project'
import { playheadStore } from '../../store/playhead'
import { useMediaStore } from '../../store/media'
import { closeCropDialog, getCropClipId, subscribePlayerBus } from './bus'

const RATIOS: { id: string; label: string; r: number | 'original' | null }[] = [
  { id: 'free', label: 'Free', r: null },
  { id: 'original', label: 'Original', r: 'original' },
  { id: '16:9', label: '16:9', r: 16 / 9 },
  { id: '9:16', label: '9:16', r: 9 / 16 },
  { id: '1:1', label: '1:1', r: 1 },
  { id: '4:3', label: '4:3', r: 4 / 3 },
  { id: '3:4', label: '3:4', r: 3 / 4 },
  { id: '4:5', label: '4:5', r: 4 / 5 },
]
const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 }
const MAX_REMOVE = 0.94
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Largest centred crop of aspect `ar` (w/h, in px) for a source of aspect `srcAr`. */
function cropForRatio(ar: number, srcAr: number): Crop {
  if (ar >= srcAr) {
    const h = srcAr / ar // fraction of height kept
    const m = (1 - h) / 2
    return { l: 0, r: 0, t: m, b: m }
  }
  const w = ar / srcAr
  const m = (1 - w) / 2
  return { l: m, r: m, t: 0, b: 0 }
}

/** Crop dialog (SPEC §13.2): source frame, crop rectangle, ratio chips, Reset / Cancel / Confirm. */
export function CropDialog() {
  const clipId = useSyncExternalStore(subscribePlayerBus, getCropClipId)
  const project = useProjectStore((s) => s.project)
  const clip = clipId && project ? project.clips[clipId] : undefined
  const media = clip && (clip.type === 'video' || clip.type === 'image') ? clip : null
  const asset = media && project ? project.assets[media.assetId] : undefined
  const previewUrl = useMediaStore((s) => (media ? s.derived?.[media.assetId]?.preview?.url ?? null : null))
  const [crop, setCrop] = useState<Crop>(NO_CROP)
  const [ratio, setRatio] = useState('free')
  const frameRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (media) {
      setCrop({ ...media.crop })
      setRatio('free')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipId])

  useEffect(() => {
    if (!clipId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeCropDialog()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [clipId])

  const invalid = !!clipId && (!media || !asset)
  useEffect(() => {
    if (invalid) closeCropDialog()
  }, [invalid])

  if (!clipId || !media || !asset) return null

  const sw = asset.video?.width || 1920
  const sh = asset.video?.height || 1080
  const srcAr = sw / sh
  const boxW = 820
  const boxH = 440
  const k = Math.min(boxW / sw, boxH / sh)
  const fw = Math.round(sw * k)
  const fh = Math.round(sh * k)
  const ratioDef = RATIOS.find((r) => r.id === ratio)
  const fixedAr = ratioDef?.r === 'original' ? srcAr : typeof ratioDef?.r === 'number' ? ratioDef.r : null

  let sourceSec = 0
  if (media.type === 'video') {
    const t = playheadStore.getState().t
    const local = clamp(t - media.start, 0, media.duration)
    sourceSec = ticksToSec(media.sourceIn + local * (media.speed?.rate || 1))
  }

  const chooseRatio = (id: string) => {
    setRatio(id)
    const def = RATIOS.find((r) => r.id === id)
    if (!def || def.r === null) return
    setCrop(cropForRatio(def.r === 'original' ? srcAr : def.r, srcAr))
  }

  /** Drag: 'move' or a corner ('tl' | 'tr' | 'br' | 'bl'). */
  const startDrag = (mode: 'move' | 'tl' | 'tr' | 'br' | 'bl') => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const el = frameRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const c0 = { ...crop }
    const x0 = e.clientX
    const y0 = e.clientY
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / rect.width
      const dy = (ev.clientY - y0) / rect.height
      if (mode === 'move') {
        const ddx = clamp(dx, -c0.l, c0.r)
        const ddy = clamp(dy, -c0.t, c0.b)
        setCrop({ l: c0.l + ddx, r: c0.r - ddx, t: c0.t + ddy, b: c0.b - ddy })
        return
      }
      const n = { ...c0 }
      if (mode === 'tl' || mode === 'bl') n.l = clamp(c0.l + dx, 0, MAX_REMOVE - c0.r)
      else n.r = clamp(c0.r - dx, 0, MAX_REMOVE - c0.l)
      if (mode === 'tl' || mode === 'tr') n.t = clamp(c0.t + dy, 0, MAX_REMOVE - c0.b)
      else n.b = clamp(c0.b - dy, 0, MAX_REMOVE - c0.t)
      if (fixedAr) {
        // Keep the chosen aspect: derive the height from the width, anchored at the opposite edge.
        const wFrac = 1 - n.l - n.r
        let hFrac = (wFrac * srcAr) / fixedAr
        const maxH = mode === 'tl' || mode === 'tr' ? 1 - n.b : 1 - n.t
        if (hFrac > maxH) {
          hFrac = maxH
          const wKeep = (hFrac * fixedAr) / srcAr
          if (mode === 'tl' || mode === 'bl') n.l = 1 - n.r - wKeep
          else n.r = 1 - n.l - wKeep
        }
        if (mode === 'tl' || mode === 'tr') n.t = 1 - n.b - hFrac
        else n.b = 1 - n.t - hFrac
      }
      setCrop(n)
    }
    const onUp = () => {
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }

  const confirm = () => {
    const c: Crop = {
      l: clamp(crop.l, 0, 0.95), t: clamp(crop.t, 0, 0.95), r: clamp(crop.r, 0, 0.95), b: clamp(crop.b, 0, 0.95),
    }
    useProjectStore.getState().apply(updateClip, { clipId: media.id, patch: { crop: c } }, 'Crop')
    closeCropDialog()
  }

  const src = media.type === 'video' ? previewUrl ?? `media://asset/${asset.id}/preview` : `media://asset/${asset.id}/original`
  const box = { left: `${crop.l * 100}%`, top: `${crop.t * 100}%`, right: `${crop.r * 100}%`, bottom: `${crop.b * 100}%` }

  return (
    <div className="lc-crop__backdrop" onPointerDown={(e) => e.stopPropagation()}>
      <div className="lc-crop" role="dialog" aria-label="Crop" data-testid="crop-dialog">
        <div className="lc-crop__header">
          <span>Crop</span>
          <button type="button" className="lc-pbtn" title="Close" onClick={closeCropDialog}>
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
        <div className="lc-crop__body">
          <div className="lc-crop__frame" ref={frameRef} style={{ width: fw, height: fh }}>
            {media.type === 'video' ? (
              <video
                ref={videoRef}
                className="lc-crop__media"
                src={src}
                crossOrigin="anonymous"
                muted
                preload="auto"
                onLoadedMetadata={(e) => {
                  e.currentTarget.currentTime = sourceSec + 0.001
                }}
              />
            ) : (
              <img className="lc-crop__media" src={src} alt="" crossOrigin="anonymous" draggable={false} />
            )}
            <div className="lc-crop__shade" style={{ left: 0, top: 0, right: 0, height: box.top }} />
            <div className="lc-crop__shade" style={{ left: 0, bottom: 0, right: 0, height: box.bottom }} />
            <div className="lc-crop__shade" style={{ left: 0, top: box.top, bottom: box.bottom, width: box.left }} />
            <div className="lc-crop__shade" style={{ right: 0, top: box.top, bottom: box.bottom, width: box.right }} />
            <div className="lc-crop__rect" style={box} onPointerDown={startDrag('move')}>
              {(['tl', 'tr', 'br', 'bl'] as const).map((c) => (
                <div key={c} className={`lc-crop__handle lc-crop__handle--${c}`} onPointerDown={startDrag(c)} />
              ))}
            </div>
          </div>
          <div className="lc-crop__chips">
            {RATIOS.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`lc-crop__chip${ratio === r.id ? ' is-active' : ''}`}
                onClick={() => chooseRatio(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        <div className="lc-crop__footer">
          <button
            type="button"
            className="lc-crop__btn"
            onClick={() => {
              setCrop(NO_CROP)
              setRatio('free')
            }}
          >
            Reset
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" className="lc-crop__btn" onClick={closeCropDialog}>
            Cancel
          </button>
          <button type="button" className="lc-crop__btn lc-crop__btn--primary" data-testid="crop-confirm" onClick={confirm}>
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}
