import type { CSSProperties } from 'react'
import type { TextStyle } from '../../../shared/model/types'

export interface TextPreset {
  id: string
  name: string
  /** Partial style handed to addTextClip; nested objects are complete (Partial is shallow). */
  style: Partial<TextStyle>
}

const NO_STROKE: TextStyle['stroke'] = { enabled: false, color: '#000000', width: 0 }
const NO_BG: TextStyle['background'] = { enabled: false, color: '#000000', opacity: 0, radius: 0, padX: 0, padY: 0 }
const NO_SHADOW: TextStyle['shadow'] = { enabled: false, color: '#000000', opacity: 0, blur: 0, distance: 0, angle: 45 }

export const TEXT_PRESETS: TextPreset[] = [
  {
    id: 'outline',
    name: 'Outline',
    style: { color: '#FFFFFF', fontWeight: 700, stroke: { enabled: true, color: '#000000', width: 8 }, background: NO_BG, shadow: NO_SHADOW },
  },
  {
    id: 'shadow',
    name: 'Drop shadow',
    style: {
      color: '#FFFFFF',
      fontWeight: 700,
      stroke: NO_STROKE,
      background: NO_BG,
      shadow: { enabled: true, color: '#000000', opacity: 0.75, blur: 12, distance: 6, angle: 45 },
    },
  },
  {
    id: 'label',
    name: 'Label',
    style: {
      color: '#111111',
      fontWeight: 700,
      stroke: NO_STROKE,
      background: { enabled: true, color: '#FFFFFF', opacity: 1, radius: 0.2, padX: 24, padY: 12 },
      shadow: NO_SHADOW,
    },
  },
  {
    id: 'caption-box',
    name: 'Caption box',
    style: {
      color: '#FFFFFF',
      fontWeight: 600,
      stroke: NO_STROKE,
      background: { enabled: true, color: '#000000', opacity: 0.6, radius: 0.15, padX: 24, padY: 12 },
      shadow: NO_SHADOW,
    },
  },
  {
    id: 'bold-yellow',
    name: 'Bold yellow',
    style: { color: '#FFD400', fontWeight: 800, stroke: { enabled: true, color: '#000000', width: 6 }, background: NO_BG, shadow: NO_SHADOW },
  },
  {
    id: 'neon',
    name: 'Neon',
    style: {
      color: '#C9F6FF',
      fontWeight: 700,
      stroke: { enabled: true, color: '#22D3EE', width: 3 },
      background: NO_BG,
      shadow: { enabled: true, color: '#22D3EE', opacity: 1, blur: 24, distance: 0, angle: 0 },
    },
  },
  {
    id: 'pop-pink',
    name: 'Pop pink',
    style: { color: '#FF4FA3', fontWeight: 800, stroke: { enabled: true, color: '#FFFFFF', width: 8 }, background: NO_BG, shadow: NO_SHADOW },
  },
  {
    id: 'violet-tag',
    name: 'Tag',
    style: {
      color: '#FFFFFF',
      fontWeight: 700,
      stroke: NO_STROKE,
      background: { enabled: true, color: '#7C6CFF', opacity: 1, radius: 0.5, padX: 28, padY: 12 },
      shadow: { enabled: true, color: '#000000', opacity: 0.35, blur: 10, distance: 4, angle: 90 },
    },
  },
]

function rgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16) || 0
  const g = parseInt(h.slice(2, 4), 16) || 0
  const b = parseInt(h.slice(4, 6), 16) || 0
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Approximate CSS for the card preview (preview scale ≈ 1/6 of the 1080-reference px). */
export function previewCss(style: Partial<TextStyle>): CSSProperties {
  const k = 1 / 6
  const css: CSSProperties = {
    color: style.color ?? '#FFFFFF',
    fontWeight: style.fontWeight ?? 700,
    fontStyle: style.italic ? 'italic' : undefined,
    textDecoration: style.underline ? 'underline' : undefined,
  }
  if (style.stroke?.enabled) {
    css.WebkitTextStroke = `${Math.max(1, style.stroke.width * k * 1.5)}px ${style.stroke.color}`
    css.paintOrder = 'stroke fill'
  }
  if (style.shadow?.enabled) {
    const a = (style.shadow.angle * Math.PI) / 180
    const d = style.shadow.distance * k
    css.textShadow = `${(Math.cos(a) * d).toFixed(1)}px ${(Math.sin(a) * d).toFixed(1)}px ${Math.max(1, style.shadow.blur * k)}px ${rgba(style.shadow.color, style.shadow.opacity)}`
  }
  if (style.background?.enabled) {
    css.background = rgba(style.background.color, style.background.opacity)
    css.padding = `${Math.max(1, style.background.padY * k)}px ${Math.max(2, style.background.padX * k)}px`
    css.borderRadius = `${Math.round(style.background.radius * 10)}px`
  }
  return css
}
