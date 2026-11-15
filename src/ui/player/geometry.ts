import type { FramePlan, VisualLayer } from '../../../shared/render/plan/types.ts'
import { baseRect } from '../../../shared/render/plan/layout.ts'

export interface Size { w: number; h: number }
/** A layer's on-canvas box in canvas px: centre, size, rotation (degrees clockwise, +y down). */
export interface LayerBox { clipId: string; cx: number; cy: number; w: number; h: number; rot: number }

export function layerBase(canvas: { width: number; height: number }, layer: VisualLayer, raster: Size | null): Size {
  try {
    const b = baseRect(canvas, layer, raster ?? undefined)
    if (b && b.w > 0 && b.h > 0) return b
  } catch {
    // fall through to the local §6.2 rules
  }
  const short = Math.min(canvas.width, canvas.height)
  if (layer.fit === 'emoji' || layer.source.kind === 'emoji') return { w: short * 0.25, h: short * 0.25 }
  if (layer.source.kind === 'text') return raster && raster.w > 0 ? raster : { w: short * 0.4, h: short * 0.1 }
  const c = layer.crop
  const sw = (layer.sourceSize.w || raster?.w || canvas.width) * (1 - c.l - c.r)
  const sh = (layer.sourceSize.h || raster?.h || canvas.height) * (1 - c.t - c.b)
  const k = Math.min(canvas.width / sw, canvas.height / sh)
  return { w: sw * k, h: sh * k }
}

export function layerBox(canvas: { width: number; height: number }, layer: VisualLayer, base: Size): LayerBox {
  const tr = layer.transform
  return {
    clipId: layer.clipId,
    cx: canvas.width / 2 + tr.x * canvas.width,
    cy: canvas.height / 2 + tr.y * canvas.height,
    w: Math.abs(base.w * tr.scale * tr.stretchX),
    h: Math.abs(base.h * tr.scale * tr.stretchY),
    rot: tr.rotation,
  }
}

/** Rotate (x, y) by `deg` clockwise on screen (+y down). */
export function rotate(x: number, y: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [x * c - y * s, x * s + y * c]
}

export function hitBox(box: LayerBox, px: number, py: number): boolean {
  const [lx, ly] = rotate(px - box.cx, py - box.cy, -box.rot)
  return Math.abs(lx) <= box.w / 2 && Math.abs(ly) <= box.h / 2
}

/** Axis-aligned bounds of a rotated box. */
export function boxBounds(box: LayerBox): { l: number; t: number; r: number; b: number } {
  const xs: number[] = []
  const ys: number[] = []
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const [x, y] = rotate((sx * box.w) / 2, (sy * box.h) / 2, box.rot)
    xs.push(box.cx + x)
    ys.push(box.cy + y)
  }
  return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) }
}

/** Visual layers of a plan, top-most first (for click selection). */
export function visualLayersTopFirst(plan: FramePlan): VisualLayer[] {
  const out: VisualLayer[] = []
  for (const l of plan.layers) if (l.kind === 'visual') out.push(l)
  return out.reverse()
}
