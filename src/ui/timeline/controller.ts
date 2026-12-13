// Imperative timeline view: owns the canvas, viewport (zoom/scroll), the rAF render loop, hit-testing and
// every pointer / wheel / drag-and-drop gesture. React only renders the chrome around it.
import type { Clip, ID, MediaAsset, Project, StickerSource, TextStyle, Ticks, TrackKind } from '../../../shared/model/types'
import { TPS, ticksPerFrame, secToTicks } from '../../../shared/time'
import { snapCandidates } from '../../../shared/model/selectors'
import {
  addAssets,
  insertMediaClip,
  addTextClip,
  addStickerClip,
  addEffectClip,
  addFilterClip,
  addAdjustmentClip,
  addEffectToClip,
  applyFilterToClip,
  addTransition,
  moveClips,
  trimClip,
  pasteClips,
} from '../../../shared/commands/index'
import { useProjectStore, type Command } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { playheadStore } from '../../store/playhead'
import { useMediaStore } from '../../store/media'
import { previewEngine } from '../../engine'
import { toast } from '../common'
import {
  type Layout,
  type Row,
  type ViewState,
  EMPTY_LAYOUT,
  RULER_H,
  LEFT_PAD,
  TRACK_GAP,
  clampZoom,
  computeLayout,
  contentWidth,
  firstVisibleIndex,
  fitZoom,
  projectDurationOf,
  rowScreenY,
  timeToX,
  xToTime,
} from './layout'
import { type Cut, type DrawState, drawTimeline } from './draw'
import { readPalette, type Palette } from './palette'
import { onMediaCacheChange } from './media-cache'
import { DEFAULT_TRANSITION_SEC, DEFAULT_TRANSITION_TYPE, clearSelection, setSelection, selectTransition, timelineActions } from './actions'

export const DND_TYPES = {
  asset: 'application/x-lincut-asset',
  text: 'application/x-lincut-text',
  sticker: 'application/x-lincut-sticker',
  effect: 'application/x-lincut-effect',
  filter: 'application/x-lincut-filter',
  transition: 'application/x-lincut-transition',
  adjustment: 'application/x-lincut-adjustment',
} as const
type DndKind = keyof typeof DND_TYPES

const DRAG_THRESHOLD = 3
const SNAP_PX = 8
const EDGE_PX = 6

interface NewTrackTarget {
  relativeTo: ID
  where: 'above' | 'below'
  lineY: number
}

type Gesture =
  | { kind: 'ruler'; pointerId: number }
  | { kind: 'pending-clip'; pointerId: number; clipId: ID; x0: number; y0: number; additive: boolean; wasSelected: boolean; ctrl: boolean }
  | {
      kind: 'move'
      pointerId: number
      ids: ID[]
      anchorId: ID
      anchorType: Clip['type']
      anchorStart: Ticks
      anchorDur: Ticks
      anchorTrackId: ID
      minStart: Ticks
      maxEnd: Ticks
      x0: number
      layout: Layout
      cands: Ticks[]
      fromMain: boolean
      /** Ctrl+drag: leave a copy at the original position. */
      duplicate: boolean
      /** Midpoints of the non-moving main clips laid out gaplessly (for magnetic reorder slots). */
      mainMids: Ticks[]
    }
  | { kind: 'trim'; pointerId: number; clipId: ID; edge: 'start' | 'end'; origStart: Ticks; origEnd: Ticks; x0: number; cands: Ticks[] }
  | { kind: 'pending-empty'; pointerId: number; x0: number; y0: number; additive: boolean; base: ID[] }
  | { kind: 'marquee'; pointerId: number; x0: number; y0: number; base: ID[] }

export interface TimelineUi {
  layout: Layout
  scrollX: number
  scrollY: number
  zoom: number
  width: number
  height: number
  contentW: number
}

const KIND_OF: Record<Clip['type'], TrackKind> = {
  video: 'video',
  image: 'video',
  audio: 'audio',
  text: 'text',
  sticker: 'sticker',
  effect: 'effect',
  filter: 'filter',
  adjustment: 'adjustment',
}

type MoveArgs = Parameters<typeof moveClips>[1]

/** Ctrl+drag: move the dragged clips and paste copies back at their original place (one undo step). */
const duplicateMove: Command<MoveArgs> = (draft, args, ctx) => {
  const ids: readonly ID[] = args.clipIds
  const originals: Clip[] = []
  for (const id of ids) {
    const c = draft.clips[id]
    if (c) originals.push(JSON.parse(JSON.stringify(c)) as Clip)
  }
  if (!originals.length) return { ok: false, error: 'Nothing to duplicate' }
  const at = Math.min(...originals.map((c: Clip) => c.start))
  const r = moveClips(draft, args, ctx)
  if (r && !r.ok) return r
  return pasteClips(draft, { clips: originals, at }, ctx)
}

let active: TimelineController | null = null
/** The mounted timeline (for zoom shortcuts wired by the shortcut dispatcher). */
export const getTimelineController = (): TimelineController | null => active

export class TimelineController {
  view: ViewState = { zoom: 100, scrollX: 0, scrollY: 0, width: 0, height: 0 }
  layout: Layout = EMPTY_LAYOUT
  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private ro: ResizeObserver | null = null
  private raf = 0
  private dirty = true
  private pal: Palette | null = null
  private unsubs: Array<() => void> = []
  private uiListeners = new Set<() => void>()
  private ui: TimelineUi = { layout: EMPTY_LAYOUT, scrollX: 0, scrollY: 0, zoom: 100, width: 0, height: 0, contentW: 0 }
  private gesture: Gesture | null = null
  private hoverClip: ID | null = null
  private hoverCut: Cut | null = null
  private bladeX: number | null = null
  private snapT: Ticks | null = null
  private marquee: DrawState['marquee'] = null
  private insertLineY: number | null = null
  private dropHint: DrawState['dropHint'] = null
  private ghost: DrawState['ghost'] = null
  private dragIds = new Set<ID>()
  private selectedSet = new Set<ID>()
  private selRef: unknown = null
  private lastPlayhead = -1
  private projectId: ID | null = null
  private lastDuration = 0
  private prefZoom = 0
  private zoomSaveTimer = 0
  private pendingSeek: Ticks | null = null
  private lastPointer: { x: number; y: number; e: PointerEvent } | null = null

  /* ───────── lifecycle ───────── */

  mount(canvas: HTMLCanvasElement): void {
    active = this
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.pal = readPalette(canvas)
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas.parentElement ?? canvas)
    this.resize()

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerCancel)
    canvas.addEventListener('pointerleave', this.onPointerLeave)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('contextmenu', this.onContextMenu)
    canvas.addEventListener('dragover', this.onDragOver)
    canvas.addEventListener('dragleave', this.onDragLeave)
    canvas.addEventListener('drop', this.onDrop)
    window.addEventListener('keydown', this.onKeyDownDuringGesture, true)

    this.unsubs.push(
      useProjectStore.subscribe((s, prev) => {
        if (s.project !== prev.project) this.onProject()
      }),
      useEditorStore.subscribe((s, prev) => {
        if (s.selection !== prev.selection || s.tool !== prev.tool) this.invalidate()
      }),
      useMediaStore.subscribe(() => this.invalidate()),
      playheadStore.subscribe(() => this.invalidate()),
      onMediaCacheChange(() => this.invalidate()),
    )
    this.onProject()
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      this.tick()
    }
    this.raf = requestAnimationFrame(loop)
  }

  unmount(): void {
    if (active === this) active = null
    cancelAnimationFrame(this.raf)
    this.ro?.disconnect()
    for (const u of this.unsubs) u()
    this.unsubs = []
    const c = this.canvas
    if (c) {
      c.removeEventListener('pointerdown', this.onPointerDown)
      c.removeEventListener('pointermove', this.onPointerMove)
      c.removeEventListener('pointerup', this.onPointerUp)
      c.removeEventListener('pointercancel', this.onPointerCancel)
      c.removeEventListener('pointerleave', this.onPointerLeave)
      c.removeEventListener('wheel', this.onWheel)
      c.removeEventListener('contextmenu', this.onContextMenu)
      c.removeEventListener('dragover', this.onDragOver)
      c.removeEventListener('dragleave', this.onDragLeave)
      c.removeEventListener('drop', this.onDrop)
    }
    window.removeEventListener('keydown', this.onKeyDownDuringGesture, true)
    if (this.gesture && (this.gesture.kind === 'move' || this.gesture.kind === 'trim')) useProjectStore.getState().cancel()
    this.gesture = null
    this.canvas = null
    this.ctx = null
  }

  /* ───────── React bridge ───────── */

  subscribeUi = (l: () => void): (() => void) => {
    this.uiListeners.add(l)
    return () => this.uiListeners.delete(l)
  }

  getUi = (): TimelineUi => this.ui

  private emitUi(): void {
    const p = this.project()
    const v = this.view
    const next: TimelineUi = {
      layout: this.layout,
      scrollX: v.scrollX,
      scrollY: v.scrollY,
      zoom: v.zoom,
      width: v.width,
      height: v.height,
      contentW: contentWidth(p, v),
    }
    const u = this.ui
    if (
      u.layout === next.layout &&
      u.scrollX === next.scrollX &&
      u.scrollY === next.scrollY &&
      u.zoom === next.zoom &&
      u.width === next.width &&
      u.height === next.height &&
      u.contentW === next.contentW
    )
      return
    this.ui = next
    for (const l of this.uiListeners) l()
  }

  invalidate(): void {
    this.dirty = true
  }

  private project(): Project | null {
    return useProjectStore.getState().project
  }

  private onProject(): void {
    const p = this.project()
    const newId = p?.id ?? null
    const dur = projectDurationOf(p)
    const prefZoom = p?.editor.zoom ?? 0
    if (newId === this.projectId && prefZoom !== this.prefZoom) {
      // zoom changed from outside (shortcut dispatcher writes editor.zoom)
      this.prefZoom = prefZoom
      if (prefZoom > 0 && Math.abs(prefZoom - this.view.zoom) / this.view.zoom > 0.005) this.setZoom(prefZoom, undefined, false)
    }
    if (newId !== this.projectId) {
      this.projectId = newId
      this.prefZoom = prefZoom
      const z = p?.editor.zoom
      this.view.zoom = z && z > 0 && Number.isFinite(z) ? clampZoom(z) : fitZoom(p, this.view.width || 800)
      this.view.scrollX = 0
      this.view.scrollY = 0
    } else if (this.lastDuration === 0 && dur > 0 && !this.gesture) {
      this.view.zoom = fitZoom(p, this.view.width || 800)
      this.view.scrollX = 0
    }
    this.lastDuration = dur
    this.relayout()
  }

  private relayout(): void {
    const next = computeLayout(this.project(), Math.max(0, this.view.height - RULER_H))
    const prev = this.layout
    // keep the old object when nothing visible changed, so React headers do not re-render on every clip edit
    const same =
      prev.rows.length === next.rows.length &&
      prev.contentH === next.contentH &&
      prev.rows.every((r, i) => r.track === next.rows[i].track && r.y === next.rows[i].y && r.h === next.rows[i].h)
    if (!same) this.layout = next
    this.clampScroll()
    this.invalidate()
    this.emitUi()
  }

  private resize(): void {
    const c = this.canvas
    if (!c) return
    const host = c.parentElement ?? c
    const r = host.getBoundingClientRect()
    const w = Math.max(1, Math.floor(r.width))
    const h = Math.max(1, Math.floor(r.height))
    const dpr = window.devicePixelRatio || 1
    c.style.width = `${w}px`
    c.style.height = `${h}px`
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
    const firstSize = this.view.width === 0
    this.view.width = w
    this.view.height = h
    if (firstSize) {
      const p = this.project()
      if (!(p?.editor.zoom && p.editor.zoom > 0)) this.view.zoom = fitZoom(p, w)
    }
    this.relayout()
  }

  /* ───────── viewport ───────── */

  private clampScroll(): void {
    const v = this.view
    const maxX = Math.max(0, contentWidth(this.project(), v) - v.width)
    v.scrollX = Math.min(maxX, Math.max(0, v.scrollX))
    const areaH = Math.max(0, v.height - RULER_H)
    const maxY = Math.max(0, this.layout.contentH - areaH)
    v.scrollY = Math.min(maxY, Math.max(0, v.scrollY))
  }

  setScrollX(x: number): void {
    this.view.scrollX = x
    this.clampScroll()
    this.invalidate()
    this.emitUi()
  }

  setScrollY(y: number): void {
    this.view.scrollY = y
    this.clampScroll()
    this.invalidate()
    this.emitUi()
  }

  /** Zoom keeping the time under screen x fixed (defaults to the playhead, else the centre). */
  setZoom(z: number, anchorX?: number, persist = true): void {
    const v = this.view
    const nz = clampZoom(z)
    if (nz === v.zoom) return
    let ax = anchorX
    if (ax === undefined) {
      const px = timeToX(playheadStore.getState().t, v)
      ax = px >= 0 && px <= v.width ? px : v.width / 2
    }
    const t = xToTime(ax, v)
    v.zoom = nz
    v.scrollX = LEFT_PAD + (t / TPS) * nz - ax
    this.clampScroll()
    this.invalidate()
    this.emitUi()
    if (!persist) return
    window.clearTimeout(this.zoomSaveTimer)
    this.zoomSaveTimer = window.setTimeout(() => {
      const st = useProjectStore.getState()
      if (st.project && st.project.editor.zoom !== this.view.zoom) {
        this.prefZoom = this.view.zoom
        st.setEditorPref('zoom', this.view.zoom)
      }
    }, 400)
  }

  zoomIn(): void {
    this.setZoom(this.view.zoom * 1.25)
  }
  zoomOut(): void {
    this.setZoom(this.view.zoom / 1.25)
  }
  zoomFit(): void {
    this.setZoom(fitZoom(this.project(), this.view.width))
    this.setScrollX(0)
  }

  /* ───────── render loop ───────── */

  private tick(): void {
    const ph = playheadStore.getState()
    const t = ph.t
    if (ph.playing) this.followPlayhead(t)
    this.edgeAutoScroll()
    if (this.pendingSeek !== null) {
      const seekT = this.pendingSeek
      this.pendingSeek = null
      try {
        previewEngine.seek(seekT)
      } catch (err) {
        this.reportOnce('seek', err)
      }
    }
    if (!this.dirty && t === this.lastPlayhead) return
    this.dirty = false
    this.lastPlayhead = t
    try {
      this.draw(t)
    } catch (err) {
      this.reportOnce('draw', err)
    }
  }

  private reported = new Set<string>()
  private reportOnce(what: string, err: unknown): void {
    if (this.reported.has(what)) return
    this.reported.add(what)
    console.error(`[timeline] ${what} failed`, err)
  }

  /** While moving/trimming near the left/right edge, scroll and re-run the gesture update. */
  private edgeAutoScroll(): void {
    const g = this.gesture
    const lp = this.lastPointer
    if (!g || !lp || (g.kind !== 'move' && g.kind !== 'trim')) return
    const zone = 28
    const w = this.view.width
    let speed = 0
    if (lp.x < zone) speed = -(zone - lp.x) * 0.6
    else if (lp.x > w - zone) speed = (lp.x - (w - zone)) * 0.6
    if (!speed) return
    const before = this.view.scrollX
    this.setScrollX(before + speed)
    if (this.view.scrollX === before) return
    if (g.kind === 'move') this.updateMove(lp.x, lp.y, lp.e)
    else this.updateTrim(lp.x, lp.e)
  }

  private followPlayhead(t: Ticks): void {
    const v = this.view
    const x = timeToX(t, v)
    if (x > v.width * 0.9 || x < 0) {
      v.scrollX = LEFT_PAD + (t / TPS) * v.zoom - v.width * 0.1
      this.clampScroll()
      this.invalidate()
      this.emitUi()
    }
  }

  private draw(t: Ticks): void {
    const ctx = this.ctx
    const c = this.canvas
    if (!ctx || !c || !this.pal) return
    const dpr = c.width / Math.max(1, this.view.width)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const ed = useEditorStore.getState()
    const sel = ed.selection
    if (sel !== this.selRef) {
      this.selRef = sel
      this.selectedSet = new Set(sel?.clipIds ?? [])
    }
    drawTimeline(ctx, {
      project: this.project(),
      layout: this.layout,
      view: this.view,
      pal: this.pal,
      selected: this.selectedSet,
      selectedTransition: sel?.transitionId ?? null,
      selectedKeyframe: sel?.keyframe ? { clipId: sel.keyframe.clipId, keyId: sel.keyframe.keyId } : null,
      hoverClip: this.hoverClip,
      hoverCut: this.hoverCut,
      playheadT: t,
      snapT: this.snapT,
      marquee: this.marquee,
      insertLineY: this.insertLineY,
      dropHint: this.dropHint,
      ghost: this.ghost,
      dragIds: this.dragIds,
      bladeX: this.bladeX,
      derived: useMediaStore.getState().derived ?? {},
    })
  }

  /** Client-space rectangle of a clip as currently drawn (tests, tooltips). Null when not laid out or scrolled away. */
  clipClientRect(clipId: ID): { x: number; y: number; width: number; height: number } | null {
    const p = this.project()
    const c = p?.clips[clipId]
    const canvas = this.canvas
    if (!p || !c || !canvas) return null
    const row = this.layout.byTrack.get(c.trackId)
    if (!row) return null
    const r = canvas.getBoundingClientRect()
    const x0 = Math.max(0, timeToX(c.start, this.view))
    const x1 = Math.min(this.view.width, timeToX(c.start + c.duration, this.view))
    if (x1 <= x0) return null
    return { x: r.left + x0, y: r.top + rowScreenY(row, this.view), width: x1 - x0, height: row.h }
  }

  /** Client x of timeline time `t` (tests). */
  timeClientX(t: Ticks): number {
    const r = this.canvas?.getBoundingClientRect()
    return (r?.left ?? 0) + timeToX(t, this.view)
  }

  /* ───────── hit testing ───────── */

  private local(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.canvas!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  private rowAt(y: number, layout: Layout = this.layout): Row | null {
    const cy = y - RULER_H + this.view.scrollY
    for (const row of layout.rows) if (cy >= row.y && cy < row.y + row.h) return row
    return null
  }

  /** A new-track slot when y lies in a gap between rows, above the top row or below the bottom row. */
  private newTrackAt(y: number, layout: Layout = this.layout): NewTrackTarget | null {
    const rows = layout.rows
    if (!rows.length) return null
    const v = this.view
    const cy = y - RULER_H + v.scrollY
    const first = rows[0]
    if (cy < first.y - 1) return { relativeTo: first.track.id, where: 'above', lineY: rowScreenY(first, v) - TRACK_GAP / 2 }
    const last = rows[rows.length - 1]
    if (cy > last.y + last.h + 1) return { relativeTo: last.track.id, where: 'below', lineY: rowScreenY(last, v) + last.h + TRACK_GAP / 2 }
    for (let i = 0; i + 1 < rows.length; i++) {
      const gapMid = rows[i].y + rows[i].h + TRACK_GAP / 2
      if (Math.abs(cy - gapMid) <= 4) {
        const lower = rows[i + 1]
        return { relativeTo: lower.track.id, where: 'above', lineY: rowScreenY(lower, v) - TRACK_GAP / 2 }
      }
    }
    return null
  }

  /** New-track slots are only valid inside the matching area: visual tracks above main, audio tracks below. */
  private slotValid(kind: TrackKind, nt: NewTrackTarget): boolean {
    const t = this.project()?.tracks[nt.relativeTo]
    if (!t) return false
    if (kind === 'audio') return t.kind === 'audio'
    return t.kind !== 'audio' && !(t.isMain && nt.where === 'below')
  }

  private clipAt(row: Row, x: number): { clip: Clip; edge: 'start' | 'end' | null } | null {
    const p = this.project()
    if (!p) return null
    const v = this.view
    const ids = row.track.clipIds
    const t = xToTime(x - EDGE_PX, v)
    let best: { clip: Clip; edge: 'start' | 'end' | null } | null = null
    for (let i = firstVisibleIndex(p, row.track, t); i < ids.length; i++) {
      const c = p.clips[ids[i]]
      if (!c) continue
      const x0 = timeToX(c.start, v)
      const x1 = timeToX(c.start + c.duration, v)
      if (x0 > x + EDGE_PX) break
      const w = x1 - x0
      const edgeW = Math.min(EDGE_PX, Math.max(2, w / 4))
      if (x >= x0 && x < x1) {
        let edge: 'start' | 'end' | null = null
        if (x - x0 <= edgeW) edge = 'start'
        else if (x1 - x <= edgeW) edge = 'end'
        return { clip: c, edge }
      }
      if (!best && x >= x1 && x - x1 <= 3) best = { clip: c, edge: 'end' }
      if (x < x0 && x0 - x <= 3) return { clip: c, edge: 'start' }
    }
    return best
  }

  private cutAt(row: Row, x: number, tolPx: number): Cut | null {
    const p = this.project()
    if (!p || row.track.kind !== 'video') return null
    const v = this.view
    const ids = row.track.clipIds
    const i0 = Math.max(0, firstVisibleIndex(p, row.track, xToTime(x - tolPx, v)) - 1)
    for (let i = i0; i + 1 < ids.length && i < i0 + 4; i++) {
      const a = p.clips[ids[i]]
      const b = p.clips[ids[i + 1]]
      if (!a || !b) continue
      const cut = a.start + a.duration
      if (cut !== b.start) continue
      if (Math.abs(timeToX(cut, v) - x) <= tolPx) return { trackId: row.track.id, fromId: a.id, toId: b.id, t: cut }
    }
    return null
  }

  private transitionAt(row: Row, x: number, y: number): ID | null {
    const p = this.project()
    if (!p) return null
    const v = this.view
    const cy = rowScreenY(row, v) + row.h / 2
    if (Math.abs(y - cy) > 10) return null
    for (const id in p.transitions) {
      const tr = p.transitions[id]
      if (tr.trackId !== row.track.id) continue
      const from = p.clips[tr.fromClipId]
      if (!from) continue
      if (Math.abs(timeToX(from.start + from.duration, v) - x) <= 10) return id
    }
    return null
  }

  /** Timeline time of a keyframe diamond under (x, y) on the clip's bottom edge, if any. */
  private keyframeAt(row: Row, c: Clip, x: number, y: number): Ticks | null {
    const bottom = rowScreenY(row, this.view) + row.h - 2
    if (y < bottom - 10 || y > bottom) return null
    for (const prop in c.keyframes) {
      const track = c.keyframes[prop as keyof typeof c.keyframes]
      if (!track) continue
      for (const k of track) {
        if (k.t < 0 || k.t > c.duration) continue
        if (Math.abs(timeToX(c.start + k.t, this.view) - x) <= 5) return c.start + k.t
      }
    }
    return null
  }

  private hasTransition(cut: Cut): boolean {
    const p = this.project()
    if (!p) return false
    for (const id in p.transitions) {
      const tr = p.transitions[id]
      if (tr.fromClipId === cut.fromId && tr.toClipId === cut.toId) return true
    }
    return false
  }

  /* ───────── snapping ───────── */

  private snappingOn(e: { altKey: boolean }): boolean {
    return !!this.project()?.editor.snapping && !e.altKey
  }

  private candidates(exclude: readonly ID[]): Ticks[] {
    const p = this.project()
    if (!p) return []
    return snapCandidates(p, exclude, playheadStore.getState().t)
  }

  /** Returns the best snap target for any of `edges` within SNAP_PX. */
  private snap(edges: Ticks[], cands: Ticks[]): { target: Ticks; edge: Ticks } | null {
    const thr = (SNAP_PX / this.view.zoom) * TPS
    let best: { target: Ticks; edge: Ticks } | null = null
    let bestD = thr
    for (const e of edges) {
      for (const c of cands) {
        const d = Math.abs(c - e)
        if (d < bestD) {
          bestD = d
          best = { target: c, edge: e }
        }
      }
    }
    return best
  }

  private frame(p: Project): Ticks {
    return ticksPerFrame(p.canvas.fps)
  }

  private frameRound(p: Project, t: Ticks): Ticks {
    const f = this.frame(p)
    return Math.round(t / f) * f
  }

  /* ───────── pointer gestures ───────── */

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !this.canvas) return
    const p = this.project()
    const { x, y } = this.local(e)
    this.canvas.focus({ preventScroll: true })
    if (y < RULER_H) {
      this.canvas.setPointerCapture(e.pointerId)
      this.gesture = { kind: 'ruler', pointerId: e.pointerId }
      this.seekToX(x)
      return
    }
    if (!p) return
    const row = this.rowAt(y)
    const additive = e.ctrlKey || e.metaKey || e.shiftKey
    if (row) {
      const trId = this.transitionAt(row, x, y)
      if (trId) {
        selectTransition(trId)
        return
      }
      if (this.hoverCut && this.hoverCut.trackId === row.track.id) {
        const cx = timeToX(this.hoverCut.t, this.view)
        const cy = rowScreenY(row, this.view) + row.h / 2
        if (Math.abs(cx - x) <= 9 && Math.abs(cy - y) <= 9) {
          const cut = this.hoverCut
          this.hoverCut = null
          timelineActions.addDefaultTransition(cut.trackId, cut.fromId, cut.toId)
          return
        }
      }
      const hit = this.clipAt(row, x)
      if (hit && !row.track.locked) {
        const c = hit.clip
        const tool = useEditorStore.getState().tool
        if (tool === 'blade') {
          let t = xToTime(x, this.view)
          if (this.snappingOn(e)) {
            const s = this.snap([t], [playheadStore.getState().t])
            if (s) t = s.target
          }
          timelineActions.splitAt(c.id, t)
          return
        }
        const keyT = this.keyframeAt(row, c, x, y)
        if (keyT !== null) {
          // keyframe diamonds: click to seek (and select the clip)
          setSelection([c.id])
          this.pendingSeek = keyT
          return
        }
        this.canvas.setPointerCapture(e.pointerId)
        const selIds = useEditorStore.getState().selection?.clipIds ?? []
        if (hit.edge) {
          if (!selIds.includes(c.id) || selIds.length !== 1) setSelection([c.id])
          useProjectStore.getState().begin('Trim')
          this.gesture = {
            kind: 'trim',
            pointerId: e.pointerId,
            clipId: c.id,
            edge: hit.edge,
            origStart: c.start,
            origEnd: c.start + c.duration,
            x0: x + this.view.scrollX,
            cands: this.candidates([c.id]),
          }
          return
        }
        const wasSelected = selIds.includes(c.id)
        const ctrlKey = e.ctrlKey || e.metaKey
        // Shift toggles now; Ctrl adds now but only removes on a click (Ctrl+drag duplicates the selection)
        if (e.shiftKey) setSelection(wasSelected ? selIds.filter((id) => id !== c.id) : [...selIds, c.id])
        else if (ctrlKey) {
          if (!wasSelected) setSelection([...selIds, c.id])
        } else if (!wasSelected) setSelection([c.id])
        this.gesture = { kind: 'pending-clip', pointerId: e.pointerId, clipId: c.id, x0: x, y0: y, additive, wasSelected, ctrl: ctrlKey && !e.shiftKey }
        return
      }
    }
    this.canvas.setPointerCapture(e.pointerId)
    this.gesture = {
      kind: 'pending-empty',
      pointerId: e.pointerId,
      x0: x,
      y0: y,
      additive,
      base: additive ? [...(useEditorStore.getState().selection?.clipIds ?? [])] : [],
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    const { x, y } = this.local(e)
    const g = this.gesture
    if (!g) {
      this.updateHover(x, y)
      return
    }
    switch (g.kind) {
      case 'ruler':
        this.seekToX(x)
        return
      case 'pending-clip': {
        if (Math.hypot(x - g.x0, y - g.y0) < DRAG_THRESHOLD) return
        this.startMove(g)
        this.updateMove(x, y, e)
        return
      }
      case 'move':
        this.lastPointer = { x, y, e }
        this.updateMove(x, y, e)
        return
      case 'trim':
        this.lastPointer = { x, y, e }
        this.updateTrim(x, e)
        return
      case 'pending-empty': {
        if (Math.hypot(x - g.x0, y - g.y0) < DRAG_THRESHOLD) return
        this.gesture = { kind: 'marquee', pointerId: g.pointerId, x0: g.x0, y0: g.y0, base: g.base }
        this.updateMarquee(x, y)
        return
      }
      case 'marquee':
        this.updateMarquee(x, y)
        return
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    const g = this.gesture
    if (!g) return
    const { x } = this.local(e)
    this.gesture = null
    try {
      this.canvas?.releasePointerCapture(e.pointerId)
    } catch {
      // capture may already be gone
    }
    switch (g.kind) {
      case 'pending-clip': {
        const cur = useEditorStore.getState().selection?.clipIds ?? []
        if (g.ctrl && g.wasSelected) setSelection(cur.filter((id) => id !== g.clipId))
        else if (!g.additive && g.wasSelected) setSelection([g.clipId])
        break
      }
      case 'move':
      case 'trim':
        useProjectStore.getState().commit()
        break
      case 'pending-empty':
        if (!g.additive) clearSelection()
        this.seekToX(x)
        break
      case 'marquee':
        break
      case 'ruler':
        break
    }
    this.clearGestureVisuals()
  }

  private onPointerCancel = (): void => {
    const g = this.gesture
    this.gesture = null
    if (g && (g.kind === 'move' || g.kind === 'trim')) useProjectStore.getState().cancel()
    this.clearGestureVisuals()
  }

  private onKeyDownDuringGesture = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.gesture) return
    e.preventDefault()
    e.stopPropagation()
    this.onPointerCancel()
  }

  private onPointerLeave = (): void => {
    if (this.gesture) return
    if (this.hoverClip || this.hoverCut || this.bladeX !== null) {
      this.hoverClip = null
      this.hoverCut = null
      this.bladeX = null
      this.invalidate()
    }
  }

  private clearGestureVisuals(): void {
    this.lastPointer = null
    this.snapT = null
    this.marquee = null
    this.insertLineY = null
    this.ghost = null
    this.dragIds = new Set()
    this.invalidate()
  }

  private seekToX(x: number): void {
    const p = this.project()
    let t = Math.max(0, xToTime(x, this.view))
    if (p) t = Math.min(this.frameRound(p, t), Math.max(projectDurationOf(p), 0))
    this.pendingSeek = t
  }

  private updateHover(x: number, y: number): void {
    const c = this.canvas
    if (!c) return
    let hoverClip: ID | null = null
    let hoverCut: Cut | null = null
    let cursor = 'default'
    let bladeX: number | null = null
    const tool = useEditorStore.getState().tool
    if (y >= RULER_H) {
      const row = this.rowAt(y)
      if (row) {
        const cut = this.cutAt(row, x, 8)
        if (cut && !this.hasTransition(cut) && !row.track.locked && tool !== 'blade') hoverCut = cut
        const hit = this.clipAt(row, x)
        if (hit && !row.track.locked) {
          hoverClip = hit.clip.id
          if (tool === 'blade') {
            cursor = 'crosshair'
            bladeX = x
          } else if (hit.edge) cursor = 'ew-resize'
          else cursor = 'grab'
        }
        if (hoverCut && Math.abs(timeToX(hoverCut.t, this.view) - x) <= 9 && Math.abs(rowScreenY(row, this.view) + row.h / 2 - y) <= 9)
          cursor = 'pointer'
        if (this.transitionAt(row, x, y)) cursor = 'pointer'
      }
    } else cursor = 'pointer'
    if (c.style.cursor !== cursor) c.style.cursor = cursor
    const sameCut =
      (hoverCut === null && this.hoverCut === null) ||
      (hoverCut !== null && this.hoverCut !== null && hoverCut.fromId === this.hoverCut.fromId && hoverCut.toId === this.hoverCut.toId)
    if (hoverClip !== this.hoverClip || !sameCut || bladeX !== this.bladeX) {
      this.hoverClip = hoverClip
      this.hoverCut = hoverCut
      this.bladeX = bladeX
      this.invalidate()
    }
  }

  private startMove(g: Extract<Gesture, { kind: 'pending-clip' }>): void {
    const p = this.project()
    if (!p) return
    const anchor = p.clips[g.clipId]
    if (!anchor) return
    const sel = useEditorStore.getState().selection?.clipIds ?? []
    // anchor first: moveClips uses ids[0] as the primary clip for new-track moves
    const ids = (sel.includes(anchor.id) ? [anchor.id, ...sel.filter((id) => id !== anchor.id)] : [anchor.id]).filter((id) => {
      const c = p.clips[id]
      return c && !p.tracks[c.trackId]?.locked
    })
    if (!ids.length) return
    let minStart = Infinity
    let maxEnd = 0
    for (const id of ids) {
      const c = p.clips[id]
      minStart = Math.min(minStart, c.start)
      maxEnd = Math.max(maxEnd, c.start + c.duration)
    }
    const moving = new Set(ids)
    const mainMids: Ticks[] = []
    const main = p.tracks[p.visualTrackOrder[0]]
    let cursor = 0
    for (const id of main?.clipIds ?? []) {
      const c = p.clips[id]
      if (!c || moving.has(id)) continue
      mainMids.push(cursor + c.duration / 2)
      cursor += c.duration
    }
    useProjectStore.getState().begin('Move')
    this.dragIds = moving
    this.gesture = {
      kind: 'move',
      pointerId: g.pointerId,
      ids,
      anchorId: anchor.id,
      anchorType: anchor.type,
      anchorStart: anchor.start,
      anchorDur: anchor.duration,
      anchorTrackId: anchor.trackId,
      minStart,
      maxEnd,
      x0: g.x0 + this.view.scrollX,
      layout: this.layout,
      cands: this.candidates(ids),
      fromMain: !!p.tracks[anchor.trackId]?.isMain,
      mainMids,
      duplicate: g.ctrl,
    }
    this.hoverCut = null
  }

  private updateMove(x: number, y: number, e: PointerEvent): void {
    const g = this.gesture
    const p = this.project()
    if (!g || g.kind !== 'move' || !p) return
    let delta = ((x + this.view.scrollX - g.x0) / this.view.zoom) * TPS
    this.snapT = null
    if (this.snappingOn(e)) {
      const s = this.snap([g.minStart + delta, g.maxEnd + delta], g.cands)
      if (s) {
        delta += s.target - s.edge
        this.snapT = s.target
      }
    }
    delta = this.frameRound(p, delta)
    if (g.minStart + delta < 0) delta = -g.minStart

    // vertical target, resolved against the layout frozen at drag start
    const kind = KIND_OF[g.anchorType]
    const ntRaw = this.newTrackAt(y, g.layout)
    const nt = ntRaw && this.slotValid(kind, ntRaw) ? ntRaw : null
    const row = ntRaw ? null : this.rowAt(y, g.layout)
    let targetTrackId: ID | undefined
    let newTrack: 'above' | 'below' | undefined
    this.insertLineY = null
    if (nt) {
      targetTrackId = nt.relativeTo
      newTrack = nt.where
      this.insertLineY = nt.lineY
    } else if (row && row.track.id !== g.anchorTrackId && row.track.kind === kind) {
      targetTrackId = row.track.id
    }
    const onMainTarget = targetTrackId
      ? !newTrack && !!p.tracks[targetTrackId]?.isMain
      : g.fromMain && !newTrack
    const args: Parameters<typeof moveClips>[1] = { clipIds: g.ids, delta }
    if (targetTrackId) args.targetTrackId = targetTrackId
    if (newTrack) args.newTrack = newTrack
    this.ghost = null
    if (onMainTarget && p.editor.magnet) {
      const mainId = p.visualTrackOrder[0]
      // unsnapped pointer position: magnetic slots, not edges, decide the result
      const ghostStart = Math.max(0, g.anchorStart + ((x + this.view.scrollX - g.x0) / this.view.zoom) * TPS)
      const ghostMid = ghostStart + g.anchorDur / 2
      let idx = 0
      while (idx < g.mainMids.length && g.mainMids[idx] < ghostMid) idx++
      args.insertIndex = idx
      const mainRow = g.layout.byTrack.get(mainId)
      if (mainRow) {
        const anchor = p.clips[g.anchorId]
        this.ghost = {
          x: timeToX(ghostStart, this.view),
          y: rowScreenY(mainRow, this.view) + 2,
          w: Math.max(4, (g.anchorDur / TPS) * this.view.zoom),
          h: mainRow.h - 4,
          label: anchor?.name ?? '',
        }
      }
      this.snapT = null
    }
    useProjectStore.getState().update(g.duplicate ? duplicateMove : moveClips, args)
    this.invalidate()
  }

  private updateTrim(x: number, e: PointerEvent): void {
    const g = this.gesture
    const p = this.project()
    if (!g || g.kind !== 'trim' || !p) return
    const f = this.frame(p)
    let to = (g.edge === 'start' ? g.origStart : g.origEnd) + ((x + this.view.scrollX - g.x0) / this.view.zoom) * TPS
    this.snapT = null
    if (this.snappingOn(e)) {
      const s = this.snap([to], g.cands)
      if (s) {
        to = s.target
        this.snapT = s.target
      }
    }
    to = this.frameRound(p, to)
    if (g.edge === 'start') to = Math.max(0, Math.min(to, g.origEnd - f))
    else to = Math.max(to, g.origStart + f)
    useProjectStore.getState().update(trimClip, { clipId: g.clipId, edge: g.edge, to })
    this.invalidate()
  }

  private updateMarquee(x: number, y: number): void {
    const g = this.gesture
    const p = this.project()
    if (!g || g.kind !== 'marquee' || !p) return
    this.marquee = { x0: g.x0, y0: Math.max(RULER_H, g.y0), x1: x, y1: Math.max(RULER_H, y) }
    const v = this.view
    const xa = Math.min(g.x0, x)
    const xb = Math.max(g.x0, x)
    const ya = Math.min(g.y0, y)
    const yb = Math.max(g.y0, y)
    const ta = xToTime(xa, v)
    const tb = xToTime(xb, v)
    const hits = new Set<ID>(g.base)
    for (const row of this.layout.rows) {
      const ry = rowScreenY(row, v)
      if (ry + row.h < ya || ry > yb || row.track.locked) continue
      for (const id of row.track.clipIds) {
        const c = p.clips[id]
        if (c && c.start < tb && c.start + c.duration > ta) hits.add(id)
      }
    }
    const next = [...hits]
    const cur = useEditorStore.getState().selection?.clipIds ?? []
    if (next.length !== cur.length || next.some((id, i) => id !== cur[i])) setSelection(next)
    this.invalidate()
  }

  /* ───────── wheel ───────── */

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.view.height : 1
    const dx = e.deltaX * unit
    const dy = e.deltaY * unit
    if (e.ctrlKey || e.metaKey) {
      const { x } = this.local(e)
      this.setZoom(this.view.zoom * Math.exp(-dy * 0.0015), x)
      return
    }
    if (e.shiftKey || e.altKey) {
      this.setScrollX(this.view.scrollX + (dy || dx))
      return
    }
    if (Math.abs(dx) > Math.abs(dy)) {
      this.setScrollX(this.view.scrollX + dx)
      return
    }
    const areaH = this.view.height - RULER_H
    if (this.layout.contentH > areaH + 1) this.setScrollY(this.view.scrollY + dy)
    else this.setScrollX(this.view.scrollX + dy)
  }

  /* ───────── context menu ───────── */

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault()
    if (this.gesture) return
    const { x, y } = this.local(e)
    const row = y >= RULER_H ? this.rowAt(y) : null
    const hit = row ? this.clipAt(row, x) : null
    if (hit && row && !row.track.locked) {
      const sel = useEditorStore.getState().selection?.clipIds ?? []
      if (!sel.includes(hit.clip.id)) setSelection([hit.clip.id])
      this.onClipMenu?.({ clientX: e.clientX, clientY: e.clientY, clipId: hit.clip.id })
    } else {
      this.onClipMenu?.({ clientX: e.clientX, clientY: e.clientY, clipId: null })
    }
  }

  /** Set by the React layer to open the clip context menu. */
  onClipMenu: ((info: { clientX: number; clientY: number; clipId: ID | null }) => void) | null = null

  /* ───────── drag & drop ───────── */

  private dndKind(dt: DataTransfer | null): DndKind | 'files' | null {
    if (!dt) return null
    const types = Array.from(dt.types)
    for (const k of Object.keys(DND_TYPES) as DndKind[]) if (types.includes(DND_TYPES[k])) return k
    if (types.includes('Files')) return 'files'
    return null
  }

  private dropTime(x: number, e: { altKey: boolean }): Ticks {
    const p = this.project()
    let t = Math.max(0, xToTime(x, this.view))
    if (p && this.snappingOn(e)) {
      const s = this.snap([t], this.candidates([]))
      if (s) t = s.target
    }
    return p ? this.frameRound(p, t) : t
  }

  private onDragOver = (e: DragEvent): void => {
    const kind = this.dndKind(e.dataTransfer)
    if (!kind || !this.project()) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    const { x, y } = this.local(e)
    const t = this.dropTime(x, e)
    const nt = this.newTrackAt(y)
    const row = nt ? null : this.rowAt(y)
    this.insertLineY = nt ? nt.lineY : null
    if (kind === 'transition') {
      const cut = row ? this.cutAt(row, x, 14) : null
      this.dropHint = { row: null, t, cut }
      this.insertLineY = null
    } else {
      const p = this.project()
      const main = p ? this.layout.byTrack.get(p.visualTrackOrder[0]) : undefined
      if ((kind === 'asset' || kind === 'files') && main && main.track.clipIds.length === 0) {
        this.dropHint = { row: main, t: 0, cut: null }
        this.insertLineY = null
      } else this.dropHint = { row: row && this.rowAccepts(row, kind) ? row : null, t, cut: null }
    }
    this.invalidate()
  }

  private rowAccepts(row: Row, kind: DndKind | 'files'): boolean {
    const k = row.track.kind
    switch (kind) {
      case 'asset':
      case 'files':
        return k === 'video' || k === 'audio'
      case 'text':
        return k === 'text'
      case 'sticker':
        return k === 'sticker'
      case 'effect':
        return k === 'effect' || k === 'video'
      case 'filter':
        return k === 'filter' || k === 'video'
      case 'adjustment':
        return k === 'adjustment'
      default:
        return false
    }
  }

  private onDragLeave = (): void => {
    this.dropHint = null
    this.insertLineY = null
    this.invalidate()
  }

  private onDrop = (e: DragEvent): void => {
    const kind = this.dndKind(e.dataTransfer)
    const p = this.project()
    this.dropHint = null
    this.insertLineY = null
    this.invalidate()
    if (!kind || !p || !e.dataTransfer) return
    e.preventDefault()
    const { x, y } = this.local(e)
    const at = this.dropTime(x, e)
    const nt = this.newTrackAt(y)
    const row = nt ? null : this.rowAt(y)
    const dt = e.dataTransfer
    const read = <T,>(type: string): T | null => {
      try {
        const raw = dt.getData(type)
        return raw ? (JSON.parse(raw) as T) : ({} as T)
      } catch {
        return null
      }
    }
    const apply = useProjectStore.getState().apply
    const selectCreated = (r: { ok: boolean; createdIds?: ID[] } | undefined | void) => {
      if (r && r.ok && r.createdIds?.length) setSelection(r.createdIds)
    }
    const trackIdIf = (k: TrackKind): ID | undefined => (row && row.track.kind === k && !row.track.locked ? row.track.id : undefined)
    const hitClip = row ? this.clipAt(row, x) : null

    switch (kind) {
      case 'asset': {
        const d = read<{ assetId?: ID }>(DND_TYPES.asset)
        const asset = d?.assetId ? p.assets[d.assetId] : undefined
        if (!asset) return
        selectCreated(apply(insertMediaClip, { assetId: asset.id, target: this.mediaTarget(asset, row, nt), at }, 'Add media'))
        return
      }
      case 'text': {
        const d = read<{ style?: Partial<TextStyle>; text?: string }>(DND_TYPES.text)
        const args: Parameters<typeof addTextClip>[1] = { at }
        if (d?.style) args.style = d.style
        if (d?.text) args.text = d.text
        const tid = trackIdIf('text')
        if (tid) args.trackId = tid
        selectCreated(apply(addTextClip, args, 'Add text'))
        return
      }
      case 'sticker': {
        const d = read<{ source?: StickerSource }>(DND_TYPES.sticker)
        if (!d?.source) return
        const args: Parameters<typeof addStickerClip>[1] = { at, source: d.source }
        const tid = trackIdIf('sticker')
        if (tid) args.trackId = tid
        selectCreated(apply(addStickerClip, args, 'Add sticker'))
        return
      }
      case 'effect': {
        const d = read<{ effectType?: string }>(DND_TYPES.effect)
        if (!d?.effectType) return
        if (hitClip && (hitClip.clip.type === 'video' || hitClip.clip.type === 'image') && !row?.track.locked) {
          apply(addEffectToClip, { clipId: hitClip.clip.id, effectType: d.effectType }, 'Add effect')
          setSelection([hitClip.clip.id])
          return
        }
        const args: Parameters<typeof addEffectClip>[1] = { at, effectType: d.effectType }
        const tid = trackIdIf('effect')
        if (tid) args.trackId = tid
        selectCreated(apply(addEffectClip, args, 'Add effect'))
        return
      }
      case 'filter': {
        const d = read<{ presetId?: string }>(DND_TYPES.filter)
        if (!d?.presetId) return
        if (hitClip && (hitClip.clip.type === 'video' || hitClip.clip.type === 'image') && !row?.track.locked) {
          apply(applyFilterToClip, { clipId: hitClip.clip.id, presetId: d.presetId }, 'Apply filter')
          setSelection([hitClip.clip.id])
          return
        }
        const args: Parameters<typeof addFilterClip>[1] = { at, presetId: d.presetId }
        const tid = trackIdIf('filter')
        if (tid) args.trackId = tid
        selectCreated(apply(addFilterClip, args, 'Add filter'))
        return
      }
      case 'adjustment': {
        const args: Parameters<typeof addAdjustmentClip>[1] = { at }
        const tid = trackIdIf('adjustment')
        if (tid) args.trackId = tid
        selectCreated(apply(addAdjustmentClip, args, 'Add adjustment'))
        return
      }
      case 'transition': {
        const d = read<{ type?: string }>(DND_TYPES.transition)
        const cut = row ? this.cutAt(row, x, 14) : null
        if (!cut) {
          toast('Drop transitions between two clips')
          return
        }
        const duration = this.frameRound(p, secToTicks(DEFAULT_TRANSITION_SEC))
        const r = apply(
          addTransition,
          { trackId: cut.trackId, fromClipId: cut.fromId, toClipId: cut.toId, type: d?.type || DEFAULT_TRANSITION_TYPE, duration },
          'Add transition',
        )
        if (r?.ok) {
          const tr = Object.values(useProjectStore.getState().project?.transitions ?? {}).find(
            (q) => q.fromClipId === cut.fromId && q.toClipId === cut.toId,
          )
          if (tr) selectTransition(tr.id)
        }
        return
      }
      case 'files':
        void this.dropFiles(Array.from(dt.files), at, row, nt)
        return
    }
  }

  private mediaTarget(asset: MediaAsset, row: Row | null, nt: NewTrackTarget | null): Parameters<typeof insertMediaClip>[1]['target'] {
    const kind: TrackKind = asset.kind === 'audio' ? 'audio' : 'video'
    const p = this.project()
    // the first visual clip always lands on the (empty) main track
    if (kind === 'video' && p && (p.tracks[p.visualTrackOrder[0]]?.clipIds.length ?? 0) === 0) return 'main'
    if (nt) return this.slotValid(kind, nt) ? { newTrack: nt.where, relativeTo: nt.relativeTo } : 'auto'
    if (row && !row.track.locked) {
      if (row.track.isMain && kind === 'video') return 'main'
      if (row.track.kind === kind) return { trackId: row.track.id }
    }
    return kind === 'video' && !row ? 'main' : 'auto'
  }

  private async dropFiles(files: File[], at: Ticks, row: Row | null, nt: NewTrackTarget | null): Promise<void> {
    const p = this.project()
    const api = typeof window !== 'undefined' ? window.lincut : undefined
    if (!p || !api || !files.length) return
    const paths = files.map((f) => api.media.pathForFile(f)).filter((s): s is string => !!s)
    if (!paths.length) return
    let results: Awaited<ReturnType<typeof api.media.import>>
    try {
      results = await api.media.import(p.id, paths)
    } catch (err) {
      toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    const assets = results.map((r) => r.asset).filter((a): a is MediaAsset => !!a)
    const failed = results.filter((r) => !r.asset)
    if (failed.length) toast(`${failed.length} file(s) could not be imported`)
    if (!assets.length) return
    const targetFor = (a: MediaAsset) => this.mediaTarget(a, row, nt)
    const insertAll: Command<null> = (draft, _args, ctx) => {
      addAssets(draft, { assets }, ctx)
      let t = at
      const created: ID[] = []
      for (const a of assets) {
        const added = Object.values(draft.assets).find((x) => x.fingerprint === a.fingerprint && x.path === a.path) ?? a
        const r = insertMediaClip(draft, { assetId: added.id, target: targetFor(a), at: t }, ctx)
        const id = r && r.createdIds?.[0]
        const c = id ? draft.clips[id] : undefined
        if (c) {
          created.push(c.id)
          t = c.start + c.duration
        }
      }
      return { ok: true, createdIds: created }
    }
    const r = useProjectStore.getState().apply(insertAll, null, 'Import media')
    if (r?.ok && r.createdIds?.length) setSelection(r.createdIds)
    void useMediaStore
      .getState()
      .refreshDerived(assets.map((a) => a.id))
      .catch(() => undefined)
  }
}
