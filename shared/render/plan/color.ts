// shared/render/plan/color.ts — W3. ColorAdjust / filter preset → UberParams (SPEC §7.4, R§12.3).
import type { AdjustKey, ColorAdjust, HexColor } from '../../model/types.ts';
import type { UberParams } from './types.ts';
import { getFilter } from '../../catalog/filters.ts';

export const NEUTRAL_UBER: Readonly<UberParams> = Object.freeze({
  exposure: 0, brightness: 0, contrast: 0, saturation: 1, vibrance: 0,
  temp: 0, tint: 0, hueDeg: 0, highlights: 0, shadows: 0,
  lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1],
  mono: 0, sepia: 0,
  splitSh: [0, 0, 0], splitHi: [0, 0, 0], splitAmt: 0, splitBal: 0,
  fade: 0, vignette: 0, vigSoft: 0.6, sharpen: 0, grain: 0,
}) as UberParams;

export const neutralUber = (): UberParams => ({
  ...NEUTRAL_UBER,
  lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], splitSh: [0, 0, 0], splitHi: [0, 0, 0],
});

export const ADJUST_KEYS: readonly AdjustKey[] = [
  'exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint',
  'hue', 'highlights', 'shadows', 'fade', 'vignette', 'grain', 'sharpen',
];

/** Adjust values → uniforms. `get` lets the caller substitute keyframed values. */
export function adjustToUber(a: ColorAdjust, get: (k: AdjustKey, v: number) => number = (_k, v) => v): UberParams {
  const u = neutralUber();
  u.exposure = 2 * get('exposure', a.exposure);
  u.brightness = 0.6 * get('brightness', a.brightness);
  u.contrast = 0.6 * get('contrast', a.contrast);
  u.saturation = 1 + get('saturation', a.saturation);
  u.vibrance = get('vibrance', a.vibrance);
  u.temp = 0.8 * get('temperature', a.temperature);
  u.tint = 0.6 * get('tint', a.tint);
  u.hueDeg = 180 * get('hue', a.hue);
  u.highlights = get('highlights', a.highlights);
  u.shadows = get('shadows', a.shadows);
  u.fade = 0.6 * get('fade', a.fade);
  u.vignette = get('vignette', a.vignette);
  u.vigSoft = 0.6;
  u.grain = get('grain', a.grain);
  u.sharpen = get('sharpen', a.sharpen);
  return u;
}

const NUM_KEYS = ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temp', 'tint', 'hueDeg', 'highlights', 'shadows', 'mono', 'sepia', 'splitAmt', 'splitBal', 'fade', 'vignette', 'sharpen', 'grain'] as const;
const VEC_KEYS = ['lift', 'gamma', 'gain'] as const;

export function isNeutralUber(u: UberParams, eps = 1e-6): boolean {
  for (const k of NUM_KEYS) if (Math.abs(u[k] - NEUTRAL_UBER[k]) > eps) return false;
  for (const k of VEC_KEYS) for (let i = 0; i < 3; i++) if (Math.abs(u[k][i] - NEUTRAL_UBER[k][i]) > eps) return false;
  return true;
}

/** Preset params lerped from neutral by intensity (0..1). null for unknown id or intensity ≤ 0. */
export function filterToUber(presetId: string, intensity: number): UberParams | null {
  const def = getFilter(presetId);
  if (!def || intensity <= 0) return null;
  const k = Math.min(1, intensity);
  const u = neutralUber();
  const p = def.params;
  for (const key of NUM_KEYS) {
    const v = p[key];
    if (v !== undefined) u[key] = NEUTRAL_UBER[key] + (v - NEUTRAL_UBER[key]) * k;
  }
  for (const key of VEC_KEYS) {
    const v = p[key];
    if (v) u[key] = [0, 1, 2].map((i) => NEUTRAL_UBER[key][i] + (v[i] - NEUTRAL_UBER[key][i]) * k) as [number, number, number];
  }
  if (p.splitSh) u.splitSh = [...p.splitSh];
  if (p.splitHi) u.splitHi = [...p.splitHi];
  if (p.vigSoft !== undefined) u.vigSoft = p.vigSoft;
  return u;
}

/** '#RRGGBB' / '#RRGGBBAA' / '#RGB' → [r,g,b] 0..1. Invalid → black. */
export function hexToRgb01(hex: HexColor): [number, number, number] {
  let h = (hex ?? '').replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n) || h.length < 6) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
/** Alpha 0..1 from '#RRGGBBAA' (1 when absent). */
export function hexAlpha(hex: HexColor): number {
  const h = (hex ?? '').replace('#', '');
  if (h.length === 8) return parseInt(h.slice(6, 8), 16) / 255;
  if (h.length === 4) return parseInt(h[3] + h[3], 16) / 255;
  return 1;
}

/** BT.709 full-range CbCr of a key colour (R§12.7): pure green → (−0.385, −0.454). */
export function keyCbCr(hex: HexColor): [number, number] {
  const [r, g, b] = hexToRgb01(hex);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [(b - y) / 1.8556, (r - y) / 1.5748];
}
