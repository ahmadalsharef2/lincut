// Pure helpers: read static/animated values of clip properties and keyframe state at the playhead.
import type {
  AdjustKey,
  AnimProp,
  Clip,
  ColorAdjust,
  Ease,
  EffectInstance,
  Keyframe,
  Project,
  Ticks,
  VisualClip,
} from '../../../shared/model/types'

export type KeyState = 'none' | 'other' | 'here'

export const ADJUST_KEYS: readonly AdjustKey[] = [
  'exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint',
  'hue', 'highlights', 'shadows', 'fade', 'vignette', 'grain', 'sharpen',
]

export const isVisual = (c: Clip): c is VisualClip =>
  c.type === 'video' || c.type === 'image' || c.type === 'text' || c.type === 'sticker'
export const hasAudio = (c: Clip): c is Extract<Clip, { volumeDb: number }> => c.type === 'video' || c.type === 'audio'
export const isMediaVisual = (c: Clip): c is Extract<Clip, { type: 'video' | 'image' }> => c.type === 'video' || c.type === 'image'

function effectOf(clip: Clip, instanceId: string): EffectInstance | undefined {
  if (clip.type === 'effect') return clip.effect.id === instanceId ? clip.effect : undefined
  if (clip.type === 'video' || clip.type === 'image') return clip.effects.find((e) => e.id === instanceId)
  return undefined
}

function adjustOf(clip: Clip): ColorAdjust | undefined {
  if (clip.type === 'video' || clip.type === 'image' || clip.type === 'adjustment') return clip.adjust
  return undefined
}

/** Static (un-keyed) model value of an animatable property, or undefined if the clip lacks it. */
export function staticValue(clip: Clip, prop: AnimProp): number | undefined {
  if (prop.startsWith('transform.')) {
    if (!isVisual(clip)) return undefined
    const k = prop.slice('transform.'.length) as 'x' | 'y' | 'scale' | 'stretchX' | 'stretchY' | 'rotation'
    return clip.transform[k]
  }
  if (prop === 'opacity') return isVisual(clip) ? clip.opacity : undefined
  if (prop === 'volume') return hasAudio(clip) ? clip.volumeDb : undefined
  if (prop.startsWith('adjust.')) {
    const a = adjustOf(clip)
    const k = prop.slice('adjust.'.length) as AdjustKey
    return a ? a[k] : undefined
  }
  if (prop.startsWith('mask.')) {
    if (!isMediaVisual(clip) || !clip.mask) return undefined
    const k = prop.slice('mask.'.length) as 'cx' | 'cy' | 'w' | 'h' | 'rotation' | 'feather' | 'roundness'
    return clip.mask[k]
  }
  if (prop.startsWith('chroma.')) {
    if (!isMediaVisual(clip) || !clip.chroma) return undefined
    const k = prop.slice('chroma.'.length) as 'similarity' | 'smoothness' | 'spill'
    return clip.chroma[k]
  }
  if (prop === 'filter.intensity') {
    if (clip.type === 'filter') return clip.filter.intensity
    if (isMediaVisual(clip)) return clip.filter?.intensity
    return undefined
  }
  if (prop.startsWith('effect.')) {
    const rest = prop.slice('effect.'.length)
    const dot = rest.indexOf('.')
    if (dot < 0) return undefined
    const inst = effectOf(clip, rest.slice(0, dot))
    const v = inst?.params[rest.slice(dot + 1)]
    return typeof v === 'number' ? v : undefined
  }
  return undefined
}

function ease(e: Ease, u: number): number {
  if (e === 'linear') return u
  if (e === 'hold') return 0
  if (e === 'easeIn') return u * u * u
  if (e === 'easeOut') return 1 - Math.pow(1 - u, 3)
  if (e === 'easeInOut') return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
  return cubicBezier(e.bezier, u)
}

function cubicBezier([x1, y1, x2, y2]: [number, number, number, number], x: number): number {
  // Solve x(s) = x by bisection, then return y(s). Display-only precision is enough.
  const bx = (s: number) => 3 * x1 * s * (1 - s) ** 2 + 3 * x2 * s * s * (1 - s) + s ** 3
  const by = (s: number) => 3 * y1 * s * (1 - s) ** 2 + 3 * y2 * s * s * (1 - s) + s ** 3
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (bx(mid) < x) lo = mid
    else hi = mid
  }
  return by((lo + hi) / 2)
}

/** Evaluate a keyframe track at clip-local time (hold outside the key range). */
export function evalKeys(keys: readonly Keyframe[], local: Ticks): number {
  if (keys.length === 0) return 0
  if (local <= keys[0].t) return keys[0].v
  const last = keys[keys.length - 1]
  if (local >= last.t) return last.v
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]
    const b = keys[i + 1]
    if (local >= a.t && local <= b.t) {
      const u = b.t === a.t ? 1 : (local - a.t) / (b.t - a.t)
      return a.v + (b.v - a.v) * ease(a.ease, u)
    }
  }
  return last.v
}

export function keysOf(clip: Clip, prop: AnimProp): readonly Keyframe[] {
  return clip.keyframes[prop] ?? []
}

/** Value at timeline time t (keyed value when the property has keys). */
export function valueAt(clip: Clip, prop: AnimProp, t: Ticks): number | undefined {
  const keys = keysOf(clip, prop)
  if (keys.length > 0) return evalKeys(keys, t - clip.start)
  return staticValue(clip, prop)
}

export function keyStateAt(clip: Clip, prop: AnimProp, t: Ticks, frame: Ticks): KeyState {
  const keys = keysOf(clip, prop)
  if (keys.length === 0) return 'none'
  const local = t - clip.start
  return keys.some((k) => Math.abs(k.t - local) < frame / 2) ? 'here' : 'other'
}

/** Timeline time of the previous / next key relative to t, or null. */
export function adjacentKeyTime(clip: Clip, prop: AnimProp, t: Ticks, dir: -1 | 1, frame: Ticks): Ticks | null {
  const keys = keysOf(clip, prop)
  const local = t - clip.start
  const eps = frame / 2
  if (dir < 0) {
    for (let i = keys.length - 1; i >= 0; i--) if (keys[i].t < local - eps) return clip.start + keys[i].t
  } else {
    for (const k of keys) if (k.t > local + eps) return clip.start + k.t
  }
  return null
}

/** Approximate on-canvas size of a visual layer as fractions of the canvas (for the align buttons). */
export function layerSizeFrac(clip: VisualClip, project: Project): { w: number; h: number } {
  const W = project.canvas.width
  const H = project.canvas.height
  const short = Math.min(W, H)
  const tr = clip.transform
  let bw = W
  let bh = H
  if (clip.type === 'video' || clip.type === 'image') {
    const v = project.assets[clip.assetId]?.video
    if (v && v.width > 0 && v.height > 0) {
      const sw = v.width * Math.max(0.05, 1 - clip.crop.l - clip.crop.r)
      const sh = v.height * Math.max(0.05, 1 - clip.crop.t - clip.crop.b)
      const fit = Math.min(W / sw, H / sh)
      bw = sw * fit
      bh = sh * fit
    }
  } else if (clip.type === 'sticker') {
    if (clip.source.kind === 'emoji') {
      bw = bh = 0.25 * short
    } else {
      const v = project.assets[clip.source.assetId]?.video
      if (v && v.width > 0 && v.height > 0) {
        const fit = Math.min(W / v.width, H / v.height)
        bw = v.width * fit
        bh = v.height * fit
      }
    }
  } else {
    const s = clip.style
    const px = s.fontSize * (short / 1080)
    const lines = (clip.text || ' ').split('\n')
    let maxW = 0
    const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
    for (const line of lines) {
      let w = line.length * px * 0.55
      if (ctx) {
        ctx.font = `${s.italic ? 'italic ' : ''}${s.fontWeight} ${px}px "${s.fontFamily}"`
        w = ctx.measureText(line).width + Math.max(0, line.length - 1) * s.letterSpacing * px
      }
      maxW = Math.max(maxW, w)
    }
    if (s.maxWidth > 0) maxW = Math.min(maxW, s.maxWidth * W)
    bw = maxW + (s.background.enabled ? 2 * s.background.padX * (short / 1080) : 0)
    bh = lines.length * px * s.lineHeight + (s.background.enabled ? 2 * s.background.padY * (short / 1080) : 0)
  }
  const w = bw * tr.scale * tr.stretchX
  const h = bh * tr.scale * tr.stretchY
  const rad = (tr.rotation * Math.PI) / 180
  const c = Math.abs(Math.cos(rad))
  const s = Math.abs(Math.sin(rad))
  return { w: (w * c + h * s) / W, h: (w * s + h * c) / H }
}
