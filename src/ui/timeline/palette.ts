// Canvas colours resolved from the --lc-* CSS tokens (src/ui/theme/tokens.css).
import type { ClipType } from '../../../shared/model/types'

export interface Palette {
  bgApp: string
  bgPanel: string
  bgPanel2: string
  border: string
  text1: string
  text2: string
  text3: string
  accent: string
  accentSoft: string
  danger: string
  playhead: string
  snap: string
  selection: string
  marqueeFill: string
  marqueeStroke: string
  clip: Record<ClipType, string>
  clipVideoHead: string
  wave: string
  chipBg: string
  chipFg: string
  keyframe: string
  keyframeSelected: string
}

const FALLBACK: Palette = {
  bgApp: '#0c0d10',
  bgPanel: '#18191d',
  bgPanel2: '#1c1d22',
  border: '#2f3139',
  text1: '#e8e9ee',
  text2: '#9a9caa',
  text3: '#6d6f7c',
  accent: '#7c6cff',
  accentSoft: 'rgba(124,108,255,0.16)',
  danger: '#ff5d6c',
  playhead: '#ffffff',
  snap: '#22d3b8',
  selection: '#ffffff',
  marqueeFill: 'rgba(124,108,255,0.14)',
  marqueeStroke: '#7c6cff',
  clip: {
    video: '#123c42',
    image: '#123c42',
    audio: '#1d3f73',
    text: '#b5533c',
    sticker: '#b58a2a',
    effect: '#7a4fc9',
    filter: '#4a55c9',
    adjustment: '#7e6aa0',
  },
  clipVideoHead: '#1f6f78',
  wave: '#6fa8ff',
  chipBg: 'rgba(10,10,12,0.8)',
  chipFg: '#e8e8ea',
  keyframe: '#ffffff',
  keyframeSelected: '#7c6cff',
}

export function readPalette(el: Element = document.documentElement): Palette {
  const cs = getComputedStyle(el)
  const v = (name: string, fb: string): string => cs.getPropertyValue(name).trim() || fb
  const f = FALLBACK
  const video = v('--lc-clip-video', f.clip.video)
  return {
    bgApp: v('--lc-bg-app', f.bgApp),
    bgPanel: v('--lc-bg-panel', f.bgPanel),
    bgPanel2: v('--lc-bg-panel-2', f.bgPanel2),
    border: v('--lc-border', f.border),
    text1: v('--lc-text-1', f.text1),
    text2: v('--lc-text-2', f.text2),
    text3: v('--lc-text-3', f.text3),
    accent: v('--lc-accent', f.accent),
    accentSoft: v('--lc-accent-soft', f.accentSoft),
    danger: v('--lc-danger', f.danger),
    playhead: v('--lc-playhead', f.playhead),
    snap: v('--lc-snap', f.snap),
    selection: v('--lc-selection', f.selection),
    marqueeFill: v('--lc-marquee-fill', f.marqueeFill),
    marqueeStroke: v('--lc-marquee-stroke', f.marqueeStroke),
    clip: {
      video,
      image: video,
      audio: v('--lc-clip-audio', f.clip.audio),
      text: v('--lc-clip-text', f.clip.text),
      sticker: v('--lc-clip-sticker', f.clip.sticker),
      effect: v('--lc-clip-effect', f.clip.effect),
      filter: v('--lc-clip-filter', f.clip.filter),
      adjustment: v('--lc-clip-adjust', f.clip.adjustment),
    },
    clipVideoHead: v('--lc-clip-video-head', f.clipVideoHead),
    wave: v('--lc-wave', f.wave),
    chipBg: v('--lc-transition-chip-bg', f.chipBg),
    chipFg: v('--lc-transition-chip-fg', f.chipFg),
    keyframe: v('--lc-keyframe', f.keyframe),
    keyframeSelected: v('--lc-keyframe-selected', f.keyframeSelected),
  }
}
