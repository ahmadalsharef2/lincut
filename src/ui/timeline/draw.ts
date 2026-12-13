// Canvas renderer for the timeline: ruler, lanes, clips (filmstrips, waveforms, badges, keyframes),
// transitions, overlays and the playhead. Pure function of DrawState (SPEC §13.2 Timeline).
import type { Clip, ID, Project, Ticks, Transition } from '../../../shared/model/types'
import { TPS, dbToGain } from '../../../shared/time'
import type { MediaDerived } from '../../../shared/ipc'
import {
  type Layout,
  type Row,
  type ViewState,
  RULER_H,
  LEFT_PAD,
  firstVisibleIndex,
  rowScreenY,
  timeToX,
  xToTime,
} from './layout'
import type { Palette } from './palette'
import { fmtRuler, fmtShortDuration, fmtTimecode } from './format'
import { getImage, getPeaks, pickSheet, thumbSheetsFor } from './media-cache'

export interface Cut {
  trackId: ID
  fromId: ID
  toId: ID
  t: Ticks
}

export interface DrawState {
  project: Project | null
  layout: Layout
  view: ViewState
  pal: Palette
  selected: Set<ID>
  selectedTransition: ID | null
  selectedKeyframe: { clipId: ID; keyId: ID } | null
  hoverClip: ID | null
  hoverCut: Cut | null
  playheadT: Ticks
  snapT: Ticks | null
  marquee: { x0: number; y0: number; x1: number; y1: number } | null
  /** Screen y of a 2 px new-track insertion line. */
  insertLineY: number | null
  /** Asset-panel drop hint. */
  dropHint: { row: Row | null; t: Ticks; cut: Cut | null } | null
  /** Floating ghost for magnetic main-track reorders (screen coordinates). */
  ghost: { x: number; y: number; w: number; h: number; label: string } | null
  /** Clips being moved (drawn ghost-style). */
  dragIds: Set<ID>
  bladeX: number | null
  derived: Record<ID, MediaDerived>
}

const LABEL_H = 16
const FONT_11 = '11px Inter, system-ui, sans-serif'
const FONT_10 = '10px Inter, system-ui, sans-serif'
const FONT_12 = '12px Inter, system-ui, sans-serif'

let stripePattern: CanvasPattern | null = null
function stripes(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (stripePattern) return stripePattern
  const c = document.createElement('canvas')
  c.width = 12
  c.height = 12
  const g = c.getContext('2d')
  if (!g) return null
  g.strokeStyle = 'rgba(255,255,255,0.07)'
  g.lineWidth = 4
  g.beginPath()
  g.moveTo(-3, 15)
  g.lineTo(15, -3)
  g.moveTo(-9, 9)
  g.lineTo(9, -9)
  g.moveTo(3, 21)
  g.lineTo(21, 3)
  g.stroke()
  stripePattern = ctx.createPattern(c, 'repeat')
  return stripePattern
}

const GLYPH: Record<string, string> = { text: 'T', sticker: '☺', effect: '✦', filter: '◐', adjustment: '◑' }

export function drawTimeline(ctx: CanvasRenderingContext2D, s: DrawState): void {
  const { view: v, pal } = s
  const W = v.width
  const H = v.height
  ctx.fillStyle = pal.bgApp
  ctx.fillRect(0, 0, W, H)
  const p = s.project

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, RULER_H, W, H - RULER_H)
  ctx.clip()
  if (p) {
    const byTrack = new Map<ID, Transition[]>()
    for (const id in p.transitions) {
      const tr = p.transitions[id]
      const arr = byTrack.get(tr.trackId)
      if (arr) arr.push(tr)
      else byTrack.set(tr.trackId, [tr])
    }
    for (const row of s.layout.rows) {
      const y = rowScreenY(row, v)
      if (y > H || y + row.h < RULER_H) continue
      drawRow(ctx, s, p, row, y)
      const trs = byTrack.get(row.track.id)
      if (trs) for (const tr of trs) drawTransition(ctx, s, p, tr, y, row.h)
      if (s.hoverCut && s.hoverCut.trackId === row.track.id) drawPlusChip(ctx, s, s.hoverCut, y, row.h)
    }
  }
  drawOverlays(ctx, s)
  ctx.restore()

  drawRuler(ctx, s)
  drawPlayhead(ctx, s)
}

function drawRow(ctx: CanvasRenderingContext2D, s: DrawState, p: Project, row: Row, y: number): void {
  const { view: v, pal } = s
  const track = row.track
  const W = v.width
  ctx.fillStyle = track.isMain ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.022)'
  ctx.fillRect(0, y, W, row.h)

  if (track.isMain && track.clipIds.length === 0) {
    const x0 = Math.max(timeToX(0, v), 4)
    const x1 = W - 16
    if (x1 - x0 > 40) {
      ctx.save()
      ctx.setLineDash([5, 4])
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.roundRect(x0 + 0.5, y + 2.5, x1 - x0 - 1, row.h - 5, 6)
      ctx.stroke()
      ctx.restore()
      ctx.fillStyle = pal.text2
      ctx.font = FONT_12
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText('🎞  Drag material here and start to create', (x0 + x1) / 2, y + row.h / 2)
      ctx.textAlign = 'left'
    }
  }

  const t0 = xToTime(-4, v)
  const t1 = xToTime(W + 4, v)
  const ids = track.clipIds
  for (let i = firstVisibleIndex(p, track, t0); i < ids.length; i++) {
    const c = p.clips[ids[i]]
    if (!c) continue
    if (c.start > t1) break
    drawClip(ctx, s, p, row, y, c)
  }

  if (track.locked) {
    const pat = stripes(ctx)
    if (pat) {
      ctx.fillStyle = pat
      ctx.fillRect(0, y, W, row.h)
    }
  }
}

function drawClip(ctx: CanvasRenderingContext2D, s: DrawState, p: Project, row: Row, rowY: number, c: Clip): void {
  const { view: v, pal } = s
  const W = v.width
  const x0 = timeToX(c.start, v)
  const x1 = timeToX(c.start + c.duration, v)
  if (x1 < -2 || x0 > W + 2) return
  const y = rowY + 2
  const h = row.h - 4
  const dx0 = Math.max(x0, -8)
  const dx1 = Math.min(x1, W + 8)
  const dw = Math.max(1, dx1 - dx0)
  const rl = x0 >= -8 ? 4 : 0
  const rr = x1 <= W + 8 ? 4 : 0
  const dragging = s.dragIds.has(c.id)
  const hidden = row.track.hidden

  ctx.save()
  if (dragging) ctx.globalAlpha = 0.6
  else if (hidden || !c.enabled) ctx.globalAlpha = 0.45
  ctx.beginPath()
  ctx.roundRect(dx0, y, dw, h, [rl, rr, rr, rl])
  ctx.save()
  ctx.clip()
  ctx.fillStyle = pal.clip[c.type] ?? pal.clip.video
  ctx.fillRect(dx0, y, dw, h)

  const isVisualMedia = c.type === 'video' || c.type === 'image'
  if (isVisualMedia) {
    drawFilmstrip(ctx, s, p, c, x0, dx0, dx1, y, h)
    const asset = p.assets[c.assetId]
    if (c.type === 'video' && asset?.audio && h >= 56) {
      const wy = y + h - 12
      ctx.fillStyle = 'rgba(8,18,40,0.82)'
      ctx.fillRect(dx0, wy, dw, 12)
      const peaks = getPeaks(c.assetId)
      if (peaks) drawWave(ctx, s, c, peaks, x0, x1, dx0, dx1, wy, 12, pal.wave, c.muted || row.track.muted ? 0.35 : 1)
    }
    // label strip
    const grad = ctx.createLinearGradient(0, y, 0, y + LABEL_H)
    grad.addColorStop(0, 'rgba(0,0,0,0.55)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grad
    ctx.fillRect(dx0, y, dw, LABEL_H)
    drawLabel(ctx, `${c.name}  ${fmtTimecode(c.duration, p.canvas.fps)}`, Math.max(x0, 0) + 6, y + 9, pal.text1)
  } else if (c.type === 'audio') {
    const peaks = getPeaks(c.assetId)
    const top = y + LABEL_H
    const wh = h - LABEL_H - 2
    if (peaks && wh > 4) {
      const gain = Math.min(1.6, dbToGain(c.volumeDb))
      drawWave(ctx, s, c, peaks, x0, x1, dx0, dx1, top, wh, pal.wave, (c.muted || row.track.muted ? 0.35 : 1) * gain)
    } else if (wh > 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      ctx.fillRect(dx0, top + wh / 2, dw, 1)
    }
    if (wh > 8) {
      // volume line: −60 dB at the bottom, +20 dB at the top (0 dB at 25 % from the top)
      const level = Math.min(1, Math.max(0, (c.volumeDb + 60) / 80))
      ctx.fillStyle = 'rgba(255,255,255,0.6)'
      ctx.fillRect(dx0, Math.round(top + wh * (1 - level)), dw, 1)
    }
    drawLabel(ctx, `${c.name}  ${fmtShortDuration(c.duration)}`, Math.max(x0, 0) + 6, y + 9, pal.text1)
  } else {
    // text / sticker / effect / filter / adjustment: solid colour, glyph + name
    let label = c.name
    if (c.type === 'text') label = c.text.split('\n')[0] || c.name
    else if (c.type === 'sticker' && c.source.kind === 'emoji') label = `${c.source.char} ${c.name}`
    const glyph = GLYPH[c.type] ?? ''
    const ty = y + h / 2 + 0.5
    const tx = Math.max(x0, 0) + 6
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    ctx.font = '600 11px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(glyph, tx, ty)
    drawLabel(ctx, label, tx + 14, ty, pal.text1)
  }

  drawBadges(ctx, s, p, row, c, x0, x1, y)
  drawKeyframes(ctx, s, c, y, h)
  drawMediaStatus(ctx, s, c, dx0, dw, y, h)
  ctx.restore() // clip

  // outlines
  const sel = s.selected.has(c.id)
  if (dragging) {
    ctx.globalAlpha = 1
    ctx.strokeStyle = pal.accent
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(dx0 + 0.75, y + 0.75, Math.max(1, dw - 1.5), h - 1.5, [rl, rr, rr, rl])
    ctx.stroke()
  } else if (sel) {
    ctx.globalAlpha = 1
    ctx.strokeStyle = pal.selection
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(dx0 + 1, y + 1, Math.max(1, dw - 2), h - 2, [rl, rr, rr, rl])
    ctx.stroke()
    if (!row.track.locked && x1 - x0 >= 18) {
      drawHandle(ctx, x0, y, h, 'left')
      drawHandle(ctx, x1 - 8, y, h, 'right')
    }
  } else if (s.hoverClip === c.id) {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(dx0 + 0.5, y + 0.5, Math.max(1, dw - 1), h - 1, [rl, rr, rr, rl])
    ctx.stroke()
  }
  ctx.restore()
}

function drawHandle(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, side: 'left' | 'right'): void {
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(x, y, 8, h, side === 'left' ? [4, 0, 0, 4] : [0, 4, 4, 0])
  ctx.fill()
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  ctx.fillRect(x + 3, y + h / 2 - 6, 2, 12)
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  ctx.fillStyle = color
  ctx.font = FONT_11
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

function drawFilmstrip(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  p: Project,
  c: Clip & { type: 'video' | 'image' },
  x0: number,
  dx0: number,
  dx1: number,
  y: number,
  h: number,
): void {
  const v = s.view
  const sheets = thumbSheetsFor(c.assetId)
  const rate = c.type === 'video' ? c.speed.rate : 1
  const sourceIn = c.type === 'video' ? c.sourceIn : 0
  const tileH = h
  if (sheets.length) {
    const probe = sheets[0]
    const tileW = Math.max(8, (tileH * probe.tileW) / Math.max(1, probe.tileH))
    const secPerTile = (tileW / v.zoom) * rate
    const sheet = pickSheet(sheets, secPerTile)
    if (!sheet) return
    const every = sheet.every > 0 ? sheet.every : 1
    const perSheet = Math.max(1, sheet.cols * sheet.rows)
    const iStart = Math.max(0, Math.floor((dx0 - x0) / tileW))
    const iEnd = Math.ceil((dx1 - x0) / tileW)
    for (let i = iStart; i < iEnd; i++) {
      const dx = x0 + i * tileW
      let idx = 0
      if (c.type === 'video') {
        const local = ((i * tileW + tileW / 2) / v.zoom) * TPS
        const srcSec = (sourceIn + local * rate) / TPS
        idx = Math.min(sheet.count - 1, Math.max(0, Math.floor(srcSec / every + 1e-6)))
      }
      const sheetIdx = Math.min(sheet.urls.length - 1, Math.floor(idx / perSheet))
      const img = getImage(sheet.urls[sheetIdx])
      if (!img) continue
      const local = idx % perSheet
      const sx = (local % sheet.cols) * sheet.tileW
      const sy = Math.floor(local / sheet.cols) * sheet.tileH
      ctx.drawImage(img, sx, sy, sheet.tileW, sheet.tileH, dx, y, tileW + 0.5, tileH)
    }
    return
  }
  if (c.type === 'image') {
    const img = getImage(`media://asset/${c.assetId}/original`)
    if (!img) return
    const aspect = img.naturalWidth / Math.max(1, img.naturalHeight)
    const tileW = Math.max(8, Math.min(tileH * 3, tileH * aspect))
    const iStart = Math.max(0, Math.floor((dx0 - x0) / tileW))
    const iEnd = Math.ceil((dx1 - x0) / tileW)
    // cover-crop the image into each tile
    const srcAspect = tileW / tileH
    let sw = img.naturalWidth
    let sh = img.naturalHeight
    if (sw / sh > srcAspect) sw = sh * srcAspect
    else sh = sw / srcAspect
    const sx = (img.naturalWidth - sw) / 2
    const sy = (img.naturalHeight - sh) / 2
    for (let i = iStart; i < iEnd; i++) ctx.drawImage(img, sx, sy, sw, sh, x0 + i * tileW, y, tileW + 0.5, tileH)
    void p
  }
}

function drawWave(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  c: Clip,
  peaks: { peaksPerSec: number; data: Int8Array },
  x0: number,
  x1: number,
  dx0: number,
  dx1: number,
  top: number,
  height: number,
  color: string,
  gain: number,
): void {
  const v = s.view
  const pps = peaks.peaksPerSec || 100
  const data = peaks.data
  const n = data.length >> 1
  if (!n) return
  const rate = c.type === 'video' || c.type === 'audio' ? c.speed.rate : 1
  const sourceIn = c.type === 'video' || c.type === 'audio' ? c.sourceIn : 0
  const mid = top + height / 2
  const half = (height / 2) * Math.max(0, gain)
  ctx.fillStyle = color
  const xa = Math.floor(Math.max(dx0, x0, 0))
  const xb = Math.ceil(Math.min(dx1, x1, v.width))
  const ticksPerPx = TPS / v.zoom
  const tAtXa = xToTime(xa, v)
  for (let x = xa; x < xb; x++) {
    const tA = tAtXa + (x - xa) * ticksPerPx - c.start
    const sA = ((sourceIn + tA * rate) / TPS) * pps
    const sB = ((sourceIn + (tA + ticksPerPx) * rate) / TPS) * pps
    let i0 = Math.floor(sA)
    let i1 = Math.max(i0 + 1, Math.floor(sB))
    if (i0 >= n || i1 <= 0) continue
    if (i0 < 0) i0 = 0
    if (i1 > n) i1 = n
    const step = i1 - i0 > 64 ? Math.ceil((i1 - i0) / 64) : 1
    let mn = 0
    let mx = 0
    for (let i = i0; i < i1; i += step) {
      const a = data[i * 2]
      const b = data[i * 2 + 1]
      if (a < mn) mn = a
      if (b > mx) mx = b
    }
    const up = Math.min(height / 2, waveScale(mx / 127) * half)
    const dn = Math.min(height / 2, waveScale(-mn / 128) * half)
    ctx.fillRect(x, mid - up, 1, Math.max(1, up + dn))
  }
}

/** Peak amplitude (0..1) → display height (0..1) on a 48 dB log scale, so quiet music is still readable. */
const WAVE_RANGE_DB = 48
function waveScale(a: number): number {
  if (a <= 0) return 0
  const db = 20 * Math.log10(Math.min(1, a))
  return Math.max(0, (db + WAVE_RANGE_DB) / WAVE_RANGE_DB)
}

function drawBadges(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  p: Project,
  row: Row,
  c: Clip,
  x0: number,
  x1: number,
  y: number,
): void {
  const badges: string[] = []
  if ((c.type === 'video' || c.type === 'audio') && Math.abs(c.speed.rate - 1) > 1e-6) badges.push(`${c.speed.rate.toFixed(1)}×`)
  if ((c.type === 'video' || c.type === 'audio') && c.muted) badges.push('🔇')
  if ((c.type === 'video' || c.type === 'image') && c.effects.length) badges.push(`fx ${c.effects.length}`)
  if ((c.type === 'video' || c.type === 'image') && c.filter) badges.push('◐')
  if (!badges.length) return
  ctx.font = FONT_10
  ctx.textBaseline = 'middle'
  let right = Math.min(x1, s.view.width) - 4
  for (const b of badges) {
    const w = ctx.measureText(b).width + 8
    const left = right - w
    if (left < x0 + 24) break
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.beginPath()
    ctx.roundRect(left, y + 2, w, 13, 3)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(b, left + 4, y + 9)
    right = left - 3
  }
  void p
  void row
}

function drawKeyframes(ctx: CanvasRenderingContext2D, s: DrawState, c: Clip, y: number, h: number): void {
  const kf = c.keyframes
  if (!kf) return
  const seen = new Set<number>()
  const selKey = s.selectedKeyframe && s.selectedKeyframe.clipId === c.id ? s.selectedKeyframe.keyId : null
  const cy = y + h - 5
  for (const prop in kf) {
    const track = kf[prop as keyof typeof kf]
    if (!track) continue
    for (const k of track) {
      if (k.t < 0 || k.t > c.duration) continue
      const x = Math.round(timeToX(c.start + k.t, s.view))
      if (seen.has(x) && k.id !== selKey) continue
      seen.add(x)
      ctx.save()
      ctx.translate(x, cy)
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = k.id === selKey ? s.pal.keyframeSelected : s.pal.keyframe
      ctx.fillRect(-3.5, -3.5, 7, 7)
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'
      ctx.lineWidth = 1
      ctx.strokeRect(-3.5, -3.5, 7, 7)
      ctx.restore()
    }
  }
}

function drawMediaStatus(ctx: CanvasRenderingContext2D, s: DrawState, c: Clip, dx0: number, dw: number, y: number, h: number): void {
  if (c.type !== 'video' && c.type !== 'image' && c.type !== 'audio') return
  const d = s.derived[c.assetId]
  if (!d) return
  let text: string | null = null
  let fill = ''
  if (d.missing) {
    text = 'Missing'
    fill = 'rgba(255,93,108,0.35)'
  } else if (d.preview && d.preview.source === 'transcode' && (d.preview.status === 'queued' || d.preview.status === 'running')) {
    const pr = d.preview.progress > 1 ? d.preview.progress : d.preview.progress * 100
    text = `Preparing ${Math.round(pr)}%`
    fill = s.pal.accentSoft
  }
  if (!text) return
  ctx.fillStyle = fill
  ctx.fillRect(dx0, y, dw, h)
  ctx.fillStyle = '#ffffff'
  ctx.font = FONT_11
  ctx.textBaseline = 'middle'
  ctx.fillText(text, Math.max(dx0, 0) + 6, y + h / 2 + 4)
}

function drawTransition(ctx: CanvasRenderingContext2D, s: DrawState, p: Project, tr: Transition, rowY: number, rowH: number): void {
  const from = p.clips[tr.fromClipId]
  if (!from) return
  const v = s.view
  const cut = from.start + from.duration
  const cx = timeToX(cut, v)
  if (cx < -60 || cx > v.width + 60) return
  const y = rowY + 2
  const h = rowH - 4
  const half = tr.duration / 2
  const bx0 = timeToX(cut - half, v)
  const bx1 = timeToX(cut + half, v)
  ctx.fillStyle = 'rgba(255,255,255,0.2)'
  ctx.fillRect(bx0, y, Math.max(1, bx1 - bx0), h)
  const sel = s.selectedTransition === tr.id
  const hot = s.dropHint?.cut && s.dropHint.cut.fromId === tr.fromClipId
  drawChip(ctx, s, cx, y + h / 2, 18, sel || !!hot ? (sel ? s.pal.selection : s.pal.accent) : null)
  // bow-tie glyph
  ctx.fillStyle = s.pal.chipFg
  const cy = y + h / 2
  ctx.beginPath()
  ctx.moveTo(cx - 5, cy - 4)
  ctx.lineTo(cx, cy)
  ctx.lineTo(cx - 5, cy + 4)
  ctx.closePath()
  ctx.moveTo(cx + 5, cy - 4)
  ctx.lineTo(cx, cy)
  ctx.lineTo(cx + 5, cy + 4)
  ctx.closePath()
  ctx.fill()
}

function drawChip(ctx: CanvasRenderingContext2D, s: DrawState, cx: number, cy: number, size: number, outline: string | null): void {
  ctx.fillStyle = s.pal.chipBg
  ctx.beginPath()
  ctx.roundRect(cx - size / 2, cy - size / 2, size, size, 4)
  ctx.fill()
  if (outline) {
    ctx.strokeStyle = outline
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
}

function drawPlusChip(ctx: CanvasRenderingContext2D, s: DrawState, cut: Cut, rowY: number, rowH: number): void {
  const cx = timeToX(cut.t, s.view)
  const cy = rowY + rowH / 2
  drawChip(ctx, s, cx, cy, 16, s.pal.accent)
  ctx.strokeStyle = s.pal.chipFg
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(cx - 4, cy)
  ctx.lineTo(cx + 4, cy)
  ctx.moveTo(cx, cy - 4)
  ctx.lineTo(cx, cy + 4)
  ctx.stroke()
}

function drawOverlays(ctx: CanvasRenderingContext2D, s: DrawState): void {
  const { view: v, pal } = s
  const W = v.width
  const H = v.height
  if (s.dropHint) {
    const { row, t, cut } = s.dropHint
    if (cut) {
      const layoutRow = s.layout.byTrack.get(cut.trackId)
      if (layoutRow) {
        const y = rowScreenY(layoutRow, v)
        drawChip(ctx, s, timeToX(cut.t, v), y + layoutRow.h / 2, 20, pal.accent)
      }
    } else {
      const x = Math.round(timeToX(t, v)) + 0.5
      if (row) {
        const y = rowScreenY(row, v)
        ctx.fillStyle = pal.accentSoft
        ctx.fillRect(0, y, W, row.h)
        ctx.strokeStyle = pal.accent
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x, y + row.h)
        ctx.stroke()
      } else {
        ctx.strokeStyle = pal.accent
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x, RULER_H)
        ctx.lineTo(x, H)
        ctx.stroke()
      }
    }
  }
  if (s.insertLineY !== null) {
    ctx.fillStyle = pal.accent
    ctx.fillRect(0, Math.round(s.insertLineY) - 1, W, 2)
  }
  if (s.ghost) {
    const g = s.ghost
    ctx.save()
    ctx.globalAlpha = 0.6
    ctx.fillStyle = pal.clip.video
    ctx.beginPath()
    ctx.roundRect(g.x, g.y, g.w, g.h, 4)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = pal.accent
    ctx.lineWidth = 1.5
    ctx.stroke()
    drawLabel(ctx, g.label, g.x + 6, g.y + 9, pal.text1)
    ctx.restore()
  }
  if (s.marquee) {
    const m = s.marquee
    const x = Math.min(m.x0, m.x1)
    const y = Math.min(m.y0, m.y1)
    const w = Math.abs(m.x1 - m.x0)
    const h = Math.abs(m.y1 - m.y0)
    ctx.fillStyle = pal.marqueeFill
    ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = pal.marqueeStroke
    ctx.lineWidth = 1
    ctx.strokeRect(x + 0.5, y + 0.5, w, h)
  }
  if (s.snapT !== null) {
    const x = Math.round(timeToX(s.snapT, v)) + 0.5
    ctx.strokeStyle = pal.snap
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, RULER_H)
    ctx.lineTo(x, H)
    ctx.stroke()
  }
  if (s.bladeX !== null) {
    const x = Math.round(s.bladeX) + 0.5
    ctx.save()
    ctx.setLineDash([4, 3])
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, RULER_H)
    ctx.lineTo(x, H)
    ctx.stroke()
    ctx.restore()
  }
}

const STEPS_SEC = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]

function drawRuler(ctx: CanvasRenderingContext2D, s: DrawState): void {
  const { view: v, pal } = s
  const W = v.width
  ctx.fillStyle = pal.bgPanel
  ctx.fillRect(0, 0, W, RULER_H)
  ctx.fillStyle = pal.border
  ctx.fillRect(0, RULER_H - 1, W, 1)
  const fpsR = s.project?.canvas.fps ?? { num: 30, den: 1 }
  const fps = fpsR.num / fpsR.den || 30
  const frameSec = 1 / fps
  const minMajorPx = 80
  let major = 0
  let frameMode = false
  for (const k of [1, 2, 5, 10]) {
    if (k * frameSec * v.zoom >= minMajorPx && k < fps) {
      major = k * frameSec
      frameMode = true
      break
    }
  }
  if (!major) major = STEPS_SEC.find((st) => st * v.zoom >= minMajorPx) ?? 7200
  let minor = major
  for (const div of [10, 5, 4, 2]) {
    const m = major / div
    if (m * v.zoom >= 7 && (!frameMode || m >= frameSec - 1e-9)) {
      minor = m
      break
    }
  }
  const tStart = Math.max(0, (v.scrollX - LEFT_PAD) / v.zoom)
  const tEnd = (v.scrollX - LEFT_PAD + W) / v.zoom
  ctx.fillStyle = pal.text3
  ctx.font = FONT_10
  ctx.textBaseline = 'alphabetic'
  const first = Math.floor(tStart / minor) * minor
  const majorEvery = Math.max(1, Math.round(major / minor))
  let n = Math.round(first / minor)
  for (let t = first; t <= tEnd + minor; t += minor, n++) {
    if (t < -1e-9) continue
    const x = Math.round(LEFT_PAD + t * v.zoom - v.scrollX) + 0.5
    const isMajor = n % majorEvery === 0
    ctx.fillStyle = isMajor ? pal.text3 : 'rgba(255,255,255,0.18)'
    ctx.fillRect(x - 0.5, RULER_H - 1 - (isMajor ? 8 : 4), 1, isMajor ? 8 : 4)
    if (isMajor) {
      let label: string
      if (frameMode) {
        const whole = Math.round(t)
        const f = Math.round((t - Math.floor(t + 1e-9)) * fps)
        label = Math.abs(t - whole) < frameSec / 2 ? fmtRuler(whole) : `${f}f`
      } else label = fmtRuler(t)
      ctx.fillStyle = pal.text3
      ctx.fillText(label, x + 3, 12)
    }
  }
}

function drawPlayhead(ctx: CanvasRenderingContext2D, s: DrawState): void {
  const { view: v, pal } = s
  const x = Math.round(timeToX(s.playheadT, v)) + 0.5
  if (x < -10 || x > v.width + 10) return
  ctx.fillStyle = pal.playhead
  ctx.fillRect(x - 0.5, RULER_H - 6, 1, v.height - RULER_H + 6)
  ctx.beginPath()
  ctx.moveTo(x - 5.5, 12)
  ctx.lineTo(x + 5.5, 12)
  ctx.lineTo(x + 5.5, 21)
  ctx.lineTo(x, 26)
  ctx.lineTo(x - 5.5, 21)
  ctx.closePath()
  ctx.fill()
}
