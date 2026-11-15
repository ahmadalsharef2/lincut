// Pure timeline geometry: track rows, time ↔ x mapping, zoom limits (SPEC §13.2 Timeline).
import type { Clip, ID, Project, Ticks, Track } from '../../../shared/model/types'
import { TPS } from '../../../shared/time'

export const RULER_H = 28
export const HEADER_W = 120
export const TRACK_GAP = 4
/** Content px left of t = 0. */
export const LEFT_PAD = 16
export const MIN_ZOOM = 2
export const MAX_ZOOM = 2400
/** Minimum free space above the top row / below the bottom row (new-track drop zones). */
export const EDGE_PAD = 24
/** The timeline always extends this far past the last clip (UI-REFERENCE §7). */
export const TAIL_SEC = 30

type Size = 'S' | 'M' | 'L'
const H_MAIN: Record<Size, number> = { S: 44, M: 56, L: 64 }
const H_VIDEO: Record<Size, number> = { S: 36, M: 48, L: 60 }
const H_SMALL: Record<Size, number> = { S: 24, M: 32, L: 40 }
const H_AUDIO: Record<Size, number> = { S: 32, M: 44, L: 56 }

export function trackHeight(track: Track): number {
  if (track.isMain) return H_MAIN[track.height] ?? 64
  if (track.kind === 'video') return H_VIDEO[track.height] ?? 48
  if (track.kind === 'audio') return H_AUDIO[track.height] ?? 44
  return H_SMALL[track.height] ?? 32
}

export interface Row {
  track: Track
  /** Content y of the row top (0 = top of the track area, below the ruler, before scrollY). */
  y: number
  h: number
  index: number
}

export interface Layout {
  rows: Row[]
  /** Total content height including edge padding. */
  contentH: number
  byTrack: Map<ID, Row>
}

export const EMPTY_LAYOUT: Layout = { rows: [], contentH: 0, byTrack: new Map() }

/** Display order top → bottom: visual tracks (top-most render first, main last), then audio tracks. */
export function displayTracks(project: Project): Track[] {
  const out: Track[] = []
  const vis = project.visualTrackOrder
  for (let i = vis.length - 1; i >= 0; i--) {
    const t = project.tracks[vis[i]]
    if (t) out.push(t)
  }
  for (const id of project.audioTrackOrder) {
    const t = project.tracks[id]
    if (t) out.push(t)
  }
  return out
}

/** Rows are vertically centred in the track area when they fit (CapCut-like). */
export function computeLayout(project: Project | null, areaH: number): Layout {
  if (!project) return EMPTY_LAYOUT
  const tracks = displayTracks(project)
  let stack = 0
  for (let i = 0; i < tracks.length; i++) stack += trackHeight(tracks[i]) + (i > 0 ? TRACK_GAP : 0)
  const top = Math.max(EDGE_PAD, Math.floor((areaH - stack) / 2))
  const rows: Row[] = []
  const byTrack = new Map<ID, Row>()
  let y = top
  tracks.forEach((track, index) => {
    const h = trackHeight(track)
    const row: Row = { track, y, h, index }
    rows.push(row)
    byTrack.set(track.id, row)
    y += h + TRACK_GAP
  })
  const contentH = Math.max(areaH, y - TRACK_GAP + EDGE_PAD)
  return { rows, contentH, byTrack }
}

export interface ViewState {
  /** px per second */
  zoom: number
  scrollX: number
  scrollY: number
  /** CSS px of the canvas */
  width: number
  height: number
}

export const timeToX = (t: Ticks, v: ViewState): number => LEFT_PAD + (t / TPS) * v.zoom - v.scrollX
export const xToTime = (x: number, v: ViewState): Ticks => ((x + v.scrollX - LEFT_PAD) / v.zoom) * TPS
export const pxToTicks = (px: number, zoom: number): Ticks => (px / zoom) * TPS
/** Screen (canvas) y of a row top. */
export const rowScreenY = (row: Row, v: ViewState): number => RULER_H + row.y - v.scrollY

export const clipEndOf = (c: Clip): Ticks => c.start + c.duration

export function projectDurationOf(project: Project | null): Ticks {
  if (!project) return 0
  let end = 0
  for (const id in project.clips) {
    const c = project.clips[id]
    const e = c.start + c.duration
    if (e > end) end = e
  }
  return end
}

export function contentWidth(project: Project | null, v: ViewState): number {
  const durSec = projectDurationOf(project) / TPS + TAIL_SEC
  return Math.max(v.width, LEFT_PAD + durSec * v.zoom + 40)
}

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

/** Fit = project duration in 90% of the width. */
export function fitZoom(project: Project | null, width: number): number {
  const dur = projectDurationOf(project) / TPS
  const usable = Math.max(100, width - LEFT_PAD) * 0.9
  if (dur <= 0) return clampZoom(usable / 60)
  return clampZoom(usable / dur)
}

/** Slider position 0..1 ↔ zoom (log scale). */
export const zoomToSlider = (z: number): number => Math.log(z / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)
export const sliderToZoom = (s: number): number => clampZoom(MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, s))

/** Index of the first clip on the track whose end is after t (binary search; clipIds sorted by start). */
export function firstVisibleIndex(project: Project, track: Track, t: Ticks): number {
  const ids = track.clipIds
  let lo = 0
  let hi = ids.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const c = project.clips[ids[mid]]
    if (!c || c.start + c.duration <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}
