import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { Maximize, Minimize, MoreHorizontal, Pause, Play, RectangleHorizontal, ScanSearch } from 'lucide-react'
import type { AspectPreset } from '../../../shared/model/types.ts'
import { setCanvas } from '../../../shared/commands/index.ts'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { playheadStore } from '../../store/playhead'
import { previewEngine, projectDuration, type PreviewQuality } from '../../engine'
import { DropMenu, type DropItem } from './DropMenu'
import { TransformGizmo, computeBox, type FrameRect } from './TransformGizmo'
import { hitBox, visualLayersTopFirst } from './geometry'
import { timecode } from './timecode'
import { CropDialog } from './CropDialog'
import { isPicking, openCropDialog, resolvePick, subscribePlayerBus } from './bus'
import './player.css'

type Zoom = 'fit' | 0.5 | 1 | 2
type SafeArea = 'off' | 'action' | 'title'

const MIN_PAD = 12
const RATIOS: { value: AspectPreset; label: string; hint?: string }[] = [
  { value: 'original', label: 'Original' },
  { value: '16:9', label: '16:9', hint: 'YouTube' },
  { value: '9:16', label: '9:16', hint: 'Shorts · Reels · TikTok' },
  { value: '1:1', label: '1:1', hint: 'Square' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '4:5', label: '4:5', hint: 'Instagram' },
  { value: '21:9', label: '21:9', hint: 'Cinema' },
]
const QUALITY_LABEL: Record<PreviewQuality, string> = { full: 'Full', half: '½', quarter: '¼' }
const ZOOM_LABEL = (z: Zoom) => (z === 'fit' ? 'Fit' : `${z * 100}%`)

function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}
function writePref(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // ignore
  }
}

const subscribePlayhead = (cb: () => void) => playheadStore.subscribe(cb)
const getPlaying = () => playheadStore.getState().playing
const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')

export function PlayerPanel() {
  const project = useProjectStore((s) => s.project)
  const stageRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const curRef = useRef<HTMLSpanElement>(null)
  const [stage, setStage] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<Zoom>('fit')
  const [quality, setQualityState] = useState<PreviewQuality>(
    () => (useEditorStore.getState().previewQuality as PreviewQuality | undefined) ?? 'full',
  )
  const [snap, setSnap] = useState<boolean>(() => readPref('lincut.player.snap', true))
  const [safe, setSafe] = useState<SafeArea>(() => readPref('lincut.player.safe', 'off' as SafeArea))
  const [fullscreen, setFullscreen] = useState(false)
  const [idle, setIdle] = useState(false)
  const playing = useSyncExternalStore(subscribePlayhead, getPlaying)
  const picking = useSyncExternalStore(subscribePlayerBus, isPicking)
  const selectedIds = useEditorStore((s) => s.selection.clipIds)

  const cw = project?.canvas.width ?? 1920
  const ch = project?.canvas.height ?? 1080
  const fps = project?.canvas.fps ?? { num: 30, den: 1 }
  const duration = project ? projectDuration(project) : 0

  // Engine attach/detach.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    previewEngine.attach(canvas)
    previewEngine.setQuality(quality)
    return () => previewEngine.detach()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Stage size.
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setStage({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  // Current timecode, written outside React (SPEC §8.5 #8).
  useEffect(() => {
    const write = () => {
      const p = useProjectStore.getState().project
      if (curRef.current) curRef.current.textContent = timecode(playheadStore.getState().t, p?.canvas.fps ?? fps)
    }
    write()
    let last = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = playheadStore.subscribe(() => {
      const now = performance.now()
      if (now - last >= 33) {
        last = now
        write()
      } else if (!timer) {
        // Trailing write so the final position after fast stepping is never dropped.
        timer = setTimeout(() => {
          timer = null
          last = performance.now()
          write()
        }, 33)
      }
    })
    return () => {
      unsub()
      if (timer) clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fps.num, fps.den])

  useEffect(() => {
    if (!picking) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        resolvePick(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picking])

  useEffect(() => {
    const onFs = () => {
      const on = document.fullscreenElement === bodyRef.current
      setFullscreen(on)
      if (!on && useEditorStore.getState().fullscreenPreview) useEditorStore.getState().setFullscreenPreview(false)
    }
    document.addEventListener('fullscreenchange', onFs)
    // Shortcut 'view.fullscreen' (W7a) sets editor.fullscreenPreview.
    const unsub = useEditorStore.subscribe((s, prev) => {
      if (s.fullscreenPreview && !prev.fullscreenPreview && !document.fullscreenElement) {
        void bodyRef.current?.requestFullscreen().catch(() => useEditorStore.getState().setFullscreenPreview(false))
      }
    })
    // Shortcut 'clip.crop' (W7a broadcast) opens the crop dialog for the selected video/image clip.
    const onAction = (e: Event) => {
      if ((e as CustomEvent<{ id?: string }>).detail?.id !== 'clip.crop') return
      const ids = useEditorStore.getState().selection.clipIds
      const c = ids.length === 1 ? useProjectStore.getState().project?.clips[ids[0]!] : undefined
      if (c && (c.type === 'video' || c.type === 'image')) openCropDialog(c.id)
    }
    window.addEventListener('lincut:action', onAction)
    return () => {
      document.removeEventListener('fullscreenchange', onFs)
      window.removeEventListener('lincut:action', onAction)
      unsub()
    }
  }, [])

  const k =
    zoom === 'fit'
      ? Math.max(0.01, Math.min((stage.w - MIN_PAD * 2) / cw, (stage.h - MIN_PAD * 2) / ch))
      : zoom * (1 / (window.devicePixelRatio || 1))
  const fw = Math.max(1, Math.round(cw * k))
  const fh = Math.max(1, Math.round(ch * k))
  const frame: FrameRect = { left: Math.round((stage.w - fw) / 2), top: Math.round((stage.h - fh) / 2), k: fw / cw }

  const setQuality = (q: PreviewQuality) => {
    setQualityState(q)
    previewEngine.setQuality(q)
    useEditorStore.getState().setPreviewQuality(q)
  }

  // Full screen: the control bar overlays the frame and hides after 2 s without pointer movement.
  useEffect(() => {
    if (!fullscreen) {
      setIdle(false)
      return
    }
    let timer = setTimeout(() => setIdle(true), 2000)
    const wake = () => {
      setIdle(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), 2000)
    }
    const el = bodyRef.current
    el?.addEventListener('pointermove', wake)
    return () => {
      clearTimeout(timer)
      el?.removeEventListener('pointermove', wake)
    }
  }, [fullscreen])

  const toggleFullscreen = () => {
    const el = bodyRef.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    else void el.requestFullscreen().catch(() => undefined)
  }

  /** Click in the preview selects the top-most visual layer under the pointer (empty area clears). */
  const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !project) return
    const plan = previewEngine.getLastPlan()
    const rect = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - rect.left - frame.left) / frame.k
    const py = (e.clientY - rect.top - frame.top) / frame.k
    let hit: string | null = null
    if (plan) {
      for (const layer of visualLayersTopFirst(plan)) {
        const clip = project.clips[layer.clipId]
        if (!clip || project.tracks[clip.trackId]?.locked) continue
        if (hitBox(computeBox(project, layer), px, py)) {
          hit = layer.clipId
          break
        }
      }
    }
    const editor = useEditorStore.getState()
    const sel = editor.selection
    const next = hit ? [hit] : []
    if (sel.clipIds.length === next.length && sel.clipIds.every((id, i) => id === next[i])) return
    if (hit) editor.select([hit])
    else editor.clearSelection()
  }

  const ratioItems: DropItem<AspectPreset>[] = RATIOS.map((r) => ({
    value: r.value, label: r.label, hint: r.hint, checked: project?.canvas.aspect === r.value,
  }))
  const aspectLabel = project ? (project.canvas.aspect === 'original' ? 'Original' : project.canvas.aspect === 'custom' ? `${cw}×${ch}` : project.canvas.aspect) : '16:9'

  const safeInset = safe === 'action' ? 0.05 : safe === 'title' ? 0.1 : 0
  const selectedClip = selectedIds.length === 1 && project ? project.clips[selectedIds[0]!] : undefined
  const croppable = !!selectedClip && (selectedClip.type === 'video' || selectedClip.type === 'image')

  const onPick = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - rect.left - frame.left) / frame.k
    const py = (e.clientY - rect.top - frame.top) / frame.k
    if (px < 0 || py < 0 || px > cw || py > ch) return
    previewEngine
      .samplePixel(px, py)
      .then(([r, g, b]) => resolvePick(`#${hex2(r)}${hex2(g)}${hex2(b)}`))
      .catch(() => resolvePick(null))
  }

  return (
    <div className="lc-player" data-testid="player-panel">
      <div className="lc-player__header">
        <span>Player</span>
        <DropMenu<string>
          title="Player options"
          direction="down"
          trigger={<MoreHorizontal size={16} strokeWidth={1.75} />}
          items={[
            ...(croppable ? [{ value: 'crop', label: 'Crop selected clip…' }] : []),
            { value: 'snap', label: 'Snap guides', checked: snap, dividerBefore: croppable },
            { value: 'safe:off', label: 'Safe area: off', checked: safe === 'off', dividerBefore: true },
            { value: 'safe:action', label: 'Safe area: action 90%', checked: safe === 'action' },
            { value: 'safe:title', label: 'Safe area: title 80%', checked: safe === 'title' },
            { value: 'q:full', label: 'Preview quality: Full', checked: quality === 'full', dividerBefore: true },
            { value: 'q:half', label: 'Preview quality: Half', checked: quality === 'half' },
            { value: 'q:quarter', label: 'Preview quality: Quarter', checked: quality === 'quarter' },
          ]}
          onSelect={(v) => {
            if (v === 'crop' && selectedClip) openCropDialog(selectedClip.id)
            else if (v === 'snap') {
              setSnap(!snap)
              writePref('lincut.player.snap', !snap)
            } else if (v.startsWith('safe:')) {
              const s = v.slice(5) as SafeArea
              setSafe(s)
              writePref('lincut.player.safe', s)
            } else if (v.startsWith('q:')) setQuality(v.slice(2) as PreviewQuality)
          }}
        />
      </div>
      <div className={`lc-player__body${fullscreen && idle ? ' is-idle' : ''}`} ref={bodyRef}>
        <div className="lc-player__stage" ref={stageRef} onPointerDown={onStagePointerDown}>
          <canvas
            ref={canvasRef}
            className="lc-player__canvas"
            data-testid="preview-canvas"
            style={{ left: frame.left, top: frame.top, width: fw, height: fh }}
          />
          {safeInset > 0 && (
            <div
              className="lc-player__safe"
              style={{
                left: frame.left + fw * safeInset,
                top: frame.top + fh * safeInset,
                width: fw * (1 - 2 * safeInset),
                height: fh * (1 - 2 * safeInset),
              }}
            />
          )}
          {!project && <div className="lc-player__empty">No project open</div>}
          <TransformGizmo frame={frame} snap={snap} />
          {picking && (
            <div className="lc-player__pick" data-testid="player-eyedropper" onPointerDown={onPick}>
              <div className="lc-player__pick-hint">Click the preview to pick a colour · Esc to cancel</div>
            </div>
          )}
        </div>
        <div className="lc-player__controls">
          <div className="lc-player__tc" data-testid="player-timecode">
            <span className="lc-player__tc-cur" ref={curRef}>
              00:00:00:00
            </span>
            <span className="lc-player__tc-sep"> / </span>
            <span className="lc-player__tc-total">{timecode(duration, fps)}</span>
          </div>
          <button
            type="button"
            className="lc-player__play"
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            data-testid="player-play"
            disabled={duration <= 0}
            onMouseDown={(e) => e.preventDefault() /* keep focus off: Space must reach the global shortcut only */}
            onClick={() => previewEngine.toggle()}
          >
            {playing ? <Pause size={16} strokeWidth={2} fill="currentColor" /> : <Play size={16} strokeWidth={2} fill="currentColor" />}
          </button>
          <div className="lc-player__right">
            <DropMenu<PreviewQuality>
              title="Preview quality"
              trigger={<span>{QUALITY_LABEL[quality]}</span>}
              items={(['full', 'half', 'quarter'] as const).map((q) => ({
                value: q, label: q === 'full' ? 'Full' : q === 'half' ? 'Half (½)' : 'Quarter (¼)', checked: quality === q,
              }))}
              onSelect={setQuality}
            />
            <DropMenu<AspectPreset>
              title="Aspect ratio"
              testId="player-ratio"
              trigger={
                <>
                  <RectangleHorizontal size={14} strokeWidth={1.75} />
                  <span>{aspectLabel}</span>
                </>
              }
              items={ratioItems}
              onSelect={(aspect) => {
                if (!project || project.canvas.aspect === aspect) return
                useProjectStore.getState().apply(setCanvas, { patch: { aspect } }, 'Change ratio')
              }}
            />
            <DropMenu<Zoom>
              title="Zoom"
              trigger={
                <>
                  <ScanSearch size={14} strokeWidth={1.75} />
                  <span>{ZOOM_LABEL(zoom)}</span>
                </>
              }
              items={(['fit', 0.5, 1, 2] as Zoom[]).map((z) => ({ value: z, label: ZOOM_LABEL(z), checked: zoom === z }))}
              onSelect={setZoom}
            />
            <button
              type="button"
              className="lc-pbtn"
              title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize size={16} strokeWidth={1.75} /> : <Maximize size={16} strokeWidth={1.75} />}
            </button>
          </div>
        </div>
      </div>
      <CropDialog />
    </div>
  )
}
