import { useEffect, useReducer, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { MaskProp, Project, TransformProp } from '../../../shared/model/types.ts'
import type { VisualLayer } from '../../../shared/render/plan/types.ts'
import { setClipValue, updateClip } from '../../../shared/commands/index.ts'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { playheadStore } from '../../store/playhead'
import { previewEngine } from '../../engine'
import { boxBounds, layerBase, layerBox, rotate, type LayerBox } from './geometry'

/** Where the canvas frame sits inside the stage: stage px = left + canvasPx × k. */
export interface FrameRect {
  left: number
  top: number
  k: number
}

type SetClipValue = typeof setClipValue
type Draft = Parameters<SetClipValue>[0]
type ValueArgs = Parameters<SetClipValue>[1]
type Ctx = Parameters<SetClipValue>[2]

interface TransformArgs {
  clipId: string
  values: Partial<Record<TransformProp | MaskProp, number>>
  at: number
}

/** One gesture step = one command, so begin/update/commit stays a single undo entry (update re-applies from the snapshot). */
export function setTransformValues(draft: Draft, args: TransformArgs, ctx: Ctx): ReturnType<SetClipValue> | undefined {
  for (const [prop, value] of Object.entries(args.values) as [TransformProp | MaskProp, number | undefined][]) {
    if (value === undefined || !Number.isFinite(value)) continue
    const r = setClipValue(draft, { clipId: args.clipId, prop, value, at: args.at } as ValueArgs, ctx)
    if (r && typeof r === 'object' && 'ok' in r && r.ok === false) return r
  }
  return undefined
}

const SNAP_PX = 6
const VISUAL_TYPES = new Set(['video', 'image', 'text', 'sticker'])

interface Guides {
  v: number[] // canvas x
  h: number[] // canvas y
}

function findLayer(clipId: string): VisualLayer | null {
  const plan = previewEngine.getLastPlan()
  if (!plan) return null
  for (const l of plan.layers) if (l.kind === 'visual' && l.clipId === clipId) return l
  return null
}

export function computeBox(project: Project, layer: VisualLayer): LayerBox {
  const canvas = { width: project.canvas.width, height: project.canvas.height }
  const raster = layer.source.kind === 'video' ? null : previewEngine.getSourceSize(layer.source)
  return layerBox(canvas, layer, layerBase(canvas, layer, raster))
}

export function TransformGizmo({ frame, snap }: { frame: FrameRect; snap: boolean }) {
  const project = useProjectStore((s) => s.project)
  const selected = useEditorStore((s) => s.selection.clipIds)
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const [guides, setGuides] = useState<Guides | null>(null)
  const [playing, setPlaying] = useState(() => playheadStore.getState().playing)
  const [editing, setEditing] = useState<string | null>(null)

  useEffect(() => {
    const offRender = previewEngine.onRendered(() => {
      if (!previewEngine.playing) bump()
    })
    const offPlay = playheadStore.subscribe((s, prev) => {
      if (s.playing !== prev.playing) setPlaying(s.playing)
    })
    return () => {
      offRender()
      offPlay()
    }
  }, [])

  const clipId = selected.length === 1 ? selected[0]! : null
  const clip = clipId && project ? project.clips[clipId] : undefined
  if (editing && editing !== clipId) setEditing(null)
  if (!project || !clip || !VISUAL_TYPES.has(clip.type) || playing) return null
  const track = project.tracks[clip.trackId]
  const layer = findLayer(clip.id)
  if (!layer) return null
  const box = computeBox(project, layer)
  const W = project.canvas.width
  const H = project.canvas.height
  const locked = !!track?.locked
  const k = frame.k
  const toStage = (x: number, y: number): [number, number] => [frame.left + x * k, frame.top + y * k]

  const start = (kind: 'move' | 'scale' | 'rotate' | 'maskMove' | 'maskSize') => (e: ReactPointerEvent<SVGElement>) => {
    if (locked || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const svg = target.ownerSVGElement ?? (target as unknown as SVGSVGElement)
    const rect = svg.getBoundingClientRect()
    const toCanvas = (cx: number, cy: number): [number, number] => [
      (cx - rect.left - frame.left) / k,
      (cy - rect.top - frame.top) / k,
    ]
    const [p0x, p0y] = toCanvas(e.clientX, e.clientY)
    const tr0 = layer.transform
    const b0 = box
    const at = playheadStore.getState().t
    const sx0 = e.clientX
    const sy0 = e.clientY
    let begun = false

    const onMove = (ev: PointerEvent) => {
      if (!begun) {
        // Ignore click jitter so a plain click (or double-click to edit text) never creates an undo step.
        if (Math.hypot(ev.clientX - sx0, ev.clientY - sy0) < 3) return
        useProjectStore.getState().begin(kind === 'move' ? 'Move' : kind === 'scale' ? 'Scale' : kind === 'rotate' ? 'Rotate' : 'Mask')
        begun = true
      }
      const [px, py] = toCanvas(ev.clientX, ev.clientY)
      let values: Partial<Record<TransformProp | MaskProp, number>>
      if ((kind === 'maskMove' || kind === 'maskSize') && layer.mask) {
        const m0 = layer.mask
        // Pointer in layer-local units (fractions of the layer box), +y down.
        const [lx, ly] = rotate(px - b0.cx, py - b0.cy, -b0.rot)
        const ux = b0.w > 0 ? lx / b0.w : 0
        const uy = b0.h > 0 ? ly / b0.h : 0
        if (kind === 'maskMove') {
          const [l0x, l0y] = rotate(p0x - b0.cx, p0y - b0.cy, -b0.rot)
          const dx = b0.w > 0 ? (lx - l0x) / b0.w : 0
          const dy = b0.h > 0 ? (ly - l0y) / b0.h : 0
          values = { 'mask.cx': m0.cx + dx, 'mask.cy': m0.cy + dy }
        } else {
          const [mx, my] = rotate((ux - m0.cx) * b0.w, (uy - m0.cy) * b0.h, -m0.rotation)
          values = {
            'mask.w': Math.max(0.01, (2 * Math.abs(mx)) / Math.max(1, b0.w)),
            'mask.h': Math.max(0.01, (2 * Math.abs(my)) / Math.max(1, b0.h)),
          }
        }
      } else if (kind === 'move') {
        let cx = b0.cx + (px - p0x)
        let cy = b0.cy + (py - p0y)
        const g: Guides = { v: [], h: [] }
        if (snap && !ev.altKey) {
          const tol = SNAP_PX / k
          const bounds = boxBounds({ ...b0, cx, cy })
          const xs: [number, number][] = [[cx, W / 2], [bounds.l, 0], [bounds.r, W]]
          const ys: [number, number][] = [[cy, H / 2], [bounds.t, 0], [bounds.b, H]]
          for (const [v, target] of xs) {
            if (Math.abs(v - target) < tol) {
              cx += target - v
              g.v.push(target)
              break
            }
          }
          for (const [v, target] of ys) {
            if (Math.abs(v - target) < tol) {
              cy += target - v
              g.h.push(target)
              break
            }
          }
        }
        setGuides(g.v.length || g.h.length ? g : null)
        values = { 'transform.x': (cx - W / 2) / W, 'transform.y': (cy - H / 2) / H }
      } else if (kind === 'scale') {
        const d0 = Math.hypot(p0x - b0.cx, p0y - b0.cy) || 1
        const d1 = Math.hypot(px - b0.cx, py - b0.cy)
        values = { 'transform.scale': Math.min(20, Math.max(0.01, tr0.scale * (d1 / d0))) }
      } else {
        const a0 = Math.atan2(p0y - b0.cy, p0x - b0.cx)
        const a1 = Math.atan2(py - b0.cy, px - b0.cx)
        let rot = tr0.rotation + ((a1 - a0) * 180) / Math.PI
        if (ev.shiftKey) rot = Math.round(rot / 15) * 15
        else {
          const near = Math.round(rot / 90) * 90
          if (Math.abs(rot - near) < 2) rot = near
        }
        values = { 'transform.rotation': Math.round(rot * 100) / 100 }
      }
      useProjectStore.getState().update(setTransformValues, { clipId: clip.id, values, at })
    }
    const finish = (commit: boolean) => {
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onCancel)
      setGuides(null)
      if (!begun) return
      if (commit) useProjectStore.getState().commit()
      else useProjectStore.getState().cancel()
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onCancel)
  }

  const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => {
    const [x, y] = rotate((sx * box.w) / 2, (sy * box.h) / 2, box.rot)
    return toStage(box.cx + x, box.cy + y)
  })
  const [bcx, bcy] = rotate(0, box.h / 2, box.rot)
  const bottom = toStage(box.cx + bcx, box.cy + bcy)
  const [ux, uy] = rotate(0, 1, box.rot)
  const rotC: [number, number] = [bottom[0] + ux * 24, bottom[1] + uy * 24]
  const poly = corners.map((c) => c.join(',')).join(' ')
  const bounds = boxBounds(box)
  const isText = clip.type === 'text'

  const commitText = (value: string | null) => {
    setEditing(null)
    if (value === null || clip.type !== 'text' || value === clip.text) return
    useProjectStore.getState().apply(updateClip, { clipId: clip.id, patch: { text: value } }, 'Edit text')
  }

  return (
    <>
    <svg className="lc-gizmo" data-testid="transform-gizmo">
      {guides?.v.map((x) => {
        const [sx, sy] = toStage(x, 0)
        return <line key={`v${x}`} className="lc-gizmo__guide" x1={sx} y1={sy} x2={sx} y2={sy + H * k} />
      })}
      {guides?.h.map((y) => {
        const [sx, sy] = toStage(0, y)
        return <line key={`h${y}`} className="lc-gizmo__guide" x1={sx} y1={sy} x2={sx + W * k} y2={sy} />
      })}
      <polygon
        className="lc-gizmo__box"
        points={poly}
        onPointerDown={start('move')}
        onDoubleClick={isText && !locked ? () => setEditing(clip.id) : undefined}
      />
      {!locked && (
        <>
          {corners.map(([x, y], i) => (
            <rect
              key={i}
              className="lc-gizmo__handle"
              x={x - 4}
              y={y - 4}
              width={8}
              height={8}
              style={{ cursor: i % 2 === 0 ? 'nwse-resize' : 'nesw-resize' }}
              onPointerDown={start('scale')}
            />
          ))}
          <line className="lc-gizmo__stem" x1={bottom[0]} y1={bottom[1]} x2={rotC[0]} y2={rotC[1]} />
          <circle className="lc-gizmo__rot" cx={rotC[0]} cy={rotC[1]} r={7} onPointerDown={start('rotate')} />
          <path
            className="lc-gizmo__rot-icon"
            d={`M ${rotC[0] + 3} ${rotC[1] - 2.2} A 3.6 3.6 0 1 0 ${rotC[0] + 3.4} ${rotC[1] + 1.2}`}
          />
        </>
      )}
      {layer.mask && !locked && (clip.type === 'video' || clip.type === 'image') && (() => {
        const m = layer.mask
        const [ox, oy] = rotate(m.cx * box.w, m.cy * box.h, box.rot)
        const [mcx, mcy] = toStage(box.cx + ox, box.cy + oy)
        const mw = m.w * box.w * k
        const mh = m.h * box.h * k
        const rot = box.rot + m.rotation
        const [hx, hy] = rotate(mw / 2, mh / 2, rot)
        const lineLike = m.shape === 'linear' || m.shape === 'mirror'
        return (
          <g data-testid="mask-gizmo">
            <g transform={`translate(${mcx} ${mcy}) rotate(${rot})`}>
              {lineLike ? (
                <>
                  <line className="lc-gizmo__mask" x1={-box.w * k} y1={m.shape === 'mirror' ? -mh / 2 : 0} x2={box.w * k} y2={m.shape === 'mirror' ? -mh / 2 : 0} />
                  {m.shape === 'mirror' && <line className="lc-gizmo__mask" x1={-box.w * k} y1={mh / 2} x2={box.w * k} y2={mh / 2} />}
                </>
              ) : m.shape === 'circle' ? (
                <ellipse className="lc-gizmo__mask" rx={mw / 2} ry={mh / 2} />
              ) : (
                <rect className="lc-gizmo__mask" x={-mw / 2} y={-mh / 2} width={mw} height={mh} rx={m.shape === 'rectangle' ? Math.min(mw, mh) * 0.5 * m.roundness : 0} />
              )}
            </g>
            <circle className="lc-gizmo__mask-dot" cx={mcx} cy={mcy} r={5} onPointerDown={start('maskMove')} />
            {!lineLike || m.shape === 'mirror' ? (
              <rect className="lc-gizmo__handle" x={mcx + hx - 4} y={mcy + hy - 4} width={8} height={8} style={{ cursor: 'nwse-resize' }} onPointerDown={start('maskSize')} />
            ) : null}
          </g>
        )
      })()}
    </svg>
    {editing === clip.id && clip.type === 'text' && (
      <textarea
        className="lc-gizmo__text"
        data-testid="inline-text-editor"
        autoFocus
        defaultValue={clip.text}
        style={{
          left: frame.left + bounds.l * k,
          top: frame.top + bounds.t * k,
          width: Math.max(120, (bounds.r - bounds.l) * k),
          height: Math.max(40, (bounds.b - bounds.t) * k),
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') commitText(null)
          else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitText(e.currentTarget.value)
        }}
        onBlur={(e) => commitText(e.currentTarget.value)}
      />
    )}
    </>
  )
}
