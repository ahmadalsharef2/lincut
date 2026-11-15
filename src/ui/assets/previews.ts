// Cheap CSS approximations for catalog thumbnails (the live compositor previews are Tier B).
import type { CSSProperties } from 'react'
import type { UberParams } from '../../../shared/render/plan/types'
import type { EffectCategory } from '../../../shared/catalog'

const r2 = (v: number) => Math.round(v * 100) / 100

/** CSS `filter` roughly matching an uber-shader preset. */
export function filterCss(p: Partial<UberParams>): string {
  const fade = p.fade ?? 0
  const brightness = 1 + (p.exposure ?? 0) * 0.6 + (p.brightness ?? 0) * 0.5 + fade * 0.12 + (p.shadows ?? 0) * 0.15
  const contrast = Math.max(0.3, 1 + (p.contrast ?? 0) - fade * 0.45)
  const saturate = Math.max(0, (p.saturation ?? 1) * (1 + (p.vibrance ?? 0) * 0.3))
  const sepia = Math.min(1, (p.sepia ?? 0) + Math.max(0, p.temp ?? 0) * 0.45)
  const gray = Math.min(1, p.mono ?? 0)
  const hue = (p.hueDeg ?? 0) + (p.tint ?? 0) * 12
  const parts = [`brightness(${r2(brightness)})`, `contrast(${r2(contrast)})`, `saturate(${r2(saturate)})`]
  if (sepia > 0) parts.push(`sepia(${r2(sepia)})`)
  if (gray > 0) parts.push(`grayscale(${r2(gray)})`)
  if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${r2(hue)}deg)`)
  return parts.join(' ')
}

/** Colour-temperature / split-tone / vignette overlay drawn above the filtered sample. */
export function filterOverlay(p: Partial<UberParams>): CSSProperties | null {
  const layers: string[] = []
  const vignette = p.vignette ?? 0
  if (vignette > 0) layers.push(`radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,${r2(Math.min(0.85, vignette))}) 100%)`)
  const temp = p.temp ?? 0
  if (temp < -0.02) layers.push(`linear-gradient(rgba(70,140,255,${r2(-temp * 0.45)}), rgba(70,140,255,${r2(-temp * 0.45)}))`)
  if (p.splitAmt && p.splitHi) {
    const [r, g, b] = p.splitHi
    layers.push(`linear-gradient(rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${r2(p.splitAmt * 0.25)}), transparent)`)
  }
  if (!layers.length) return null
  return { backgroundImage: layers.join(', ') }
}

/** Static CSS filter hint per effect id (applied to the sample scene). */
export const EFFECT_FILTER_HINT: Record<string, string> = {
  blur: 'blur(2px)',
  'zoom-blur': 'blur(1.2px)',
  'motion-blur': 'blur(1.5px)',
  'rgb-split': 'saturate(1.6) hue-rotate(-12deg)',
  glitch: 'saturate(1.8) contrast(1.3) hue-rotate(40deg)',
  vhs: 'saturate(1.3) contrast(0.9) sepia(0.2)',
  'old-film': 'sepia(0.8) contrast(1.1) brightness(0.95)',
  grain: 'contrast(1.1) saturate(0.85)',
  shake: 'none',
  heartbeat: 'saturate(1.2)',
  flash: 'brightness(1.5)',
  'bw-flash': 'grayscale(1) brightness(1.35)',
  'light-leak': 'sepia(0.3) saturate(1.4) brightness(1.15)',
  bloom: 'brightness(1.2) blur(0.6px) saturate(1.2)',
  'neon-edge': 'invert(0.9) hue-rotate(160deg) saturate(3) contrast(1.6) brightness(0.8)',
  pixelate: 'contrast(1.1)',
  posterize: 'contrast(1.7) saturate(1.8)',
  duotone: 'grayscale(1) sepia(1) hue-rotate(205deg) saturate(2.6)',
  invert: 'invert(1)',
  mirror: 'none',
  kaleidoscope: 'saturate(1.5) hue-rotate(30deg)',
  fisheye: 'none',
  swirl: 'hue-rotate(20deg)',
  wave: 'none',
  'vignette-pulse': 'brightness(0.9)',
}

/** Hover animation class per effect category (static frame is the paused animation). */
export const EFFECT_ANIM: Record<EffectCategory, string> = {
  Blur: 'lc-ap-fx-anim--pulse-blur',
  Glitch: 'lc-ap-fx-anim--glitch',
  Retro: 'lc-ap-fx-anim--flicker',
  Motion: 'lc-ap-fx-anim--shake',
  Light: 'lc-ap-fx-anim--flash',
  Stylize: 'lc-ap-fx-anim--hue',
  Distort: 'lc-ap-fx-anim--wobble',
}

/** Animation family for a transition id (drives the A→B CSS preview). */
export function transitionAnim(id: string): string {
  const slide = /^(?:slide|push)-(left|right|up|down)$/.exec(id)
  if (slide) return `slide-${slide[1]}`
  const wipe = /^wipe-(left|right|up|down)$/.exec(id)
  if (wipe) return `wipe-${wipe[1]}`
  if (id === 'whip-pan') return 'slide-left'
  if (id === 'circle-open' || id === 'clock-wipe' || id === 'heart' || id === 'star') return 'iris'
  if (id === 'circle-close') return 'iris-close'
  if (id === 'zoom-in' || id === 'zoom-in-out' || id === 'pull-in') return 'zoom-in'
  if (id === 'zoom-out') return 'zoom-out'
  if (id === 'spin' || id === 'cube' || id === 'swirl' || id === 'crosswarp' || id === 'ripple') return 'spin'
  if (id === 'glitch' || id === 'pixelize') return 'glitch'
  if (id === 'fade-black') return 'dip-black'
  if (id === 'fade-white' || id === 'flash' || id === 'burn' || id === 'film-burn') return 'dip-white'
  if (id === 'blur-dissolve') return 'blur'
  return 'fade'
}
