// shared/model/props.ts — W1. Animatable property access: ranges, static values, keyframe evaluation.
// (W3's render plan has its own evaluator; this one is used by commands for split boundary keys and auto-keys.)
import type { AnimProp, Clip, Ease, KeyframeTrack, Ticks } from './types.ts';

export interface PropRange { min: number; max: number }

const R = (min: number, max: number): PropRange => ({ min, max });
const STATIC_RANGES: Record<string, PropRange> = {
  'transform.x': R(-20, 20), 'transform.y': R(-20, 20), 'transform.scale': R(0.01, 20),
  'transform.stretchX': R(0.01, 20), 'transform.stretchY': R(0.01, 20), 'transform.rotation': R(-3600, 3600),
  opacity: R(0, 1), volume: R(-60, 20),
  'mask.cx': R(-10, 10), 'mask.cy': R(-10, 10), 'mask.w': R(0, 20), 'mask.h': R(0, 20),
  'mask.rotation': R(-3600, 3600), 'mask.feather': R(0, 1), 'mask.roundness': R(0, 1),
  'chroma.similarity': R(0, 1), 'chroma.smoothness': R(0, 1), 'chroma.spill': R(0, 1),
  'filter.intensity': R(0, 1),
  'adjust.fade': R(0, 1), 'adjust.grain': R(0, 1), 'adjust.sharpen': R(0, 1),
};

/** Optional hook so effect params can be clamped to their catalog schema (set by commands/catalog-bridge). */
let effectParamRange: ((effectType: string, key: string) => PropRange | null) | null = null;
export function setEffectParamRangeResolver(fn: (effectType: string, key: string) => PropRange | null): void {
  effectParamRange = fn;
}

export function propRange(prop: AnimProp, clip?: Clip): PropRange {
  const r = STATIC_RANGES[prop];
  if (r) return r;
  if (prop.startsWith('adjust.')) return R(-1, 1);
  if (prop.startsWith('effect.') && clip) {
    const [, instId, key] = prop.split('.');
    const inst = effectsOf(clip).find((e) => e.id === instId);
    if (inst && effectParamRange) {
      const er = effectParamRange(inst.type, key);
      if (er) return er;
    }
  }
  return R(-1e9, 1e9);
}

export const clampToProp = (prop: AnimProp, v: number, clip?: Clip): number => {
  const r = propRange(prop, clip);
  return Math.min(r.max, Math.max(r.min, Number.isFinite(v) ? v : 0));
};

function effectsOf(clip: Clip) {
  if (clip.type === 'video' || clip.type === 'image') return clip.effects;
  if (clip.type === 'effect') return [clip.effect];
  return [];
}

/** Read the static (un-keyed) value of a property. Returns null when the clip has no such property. */
export function getStaticValue(clip: Clip, prop: AnimProp): number | null {
  const c = clip as unknown as Record<string, unknown>;
  if (prop.startsWith('transform.')) {
    if (!('transform' in clip)) return null;
    return (clip.transform as unknown as Record<string, number>)[prop.slice(10)] ?? null;
  }
  if (prop === 'opacity') return 'opacity' in clip ? clip.opacity : null;
  if (prop === 'volume') return 'volumeDb' in clip ? clip.volumeDb : null;
  if (prop.startsWith('adjust.')) {
    const adj = c.adjust as Record<string, unknown> | undefined;
    const v = adj?.[prop.slice(7)];
    return typeof v === 'number' ? v : null;
  }
  if (prop.startsWith('mask.')) {
    const m = c.mask as Record<string, unknown> | null | undefined;
    const v = m?.[prop.slice(5)];
    return typeof v === 'number' ? v : null;
  }
  if (prop.startsWith('chroma.')) {
    const k = c.chroma as Record<string, unknown> | null | undefined;
    const v = k?.[prop.slice(7)];
    return typeof v === 'number' ? v : null;
  }
  if (prop === 'filter.intensity') {
    const f = c.filter as { intensity: number } | null | undefined;
    return f ? f.intensity : null;
  }
  if (prop.startsWith('effect.')) {
    const [, instId, key] = prop.split('.');
    const inst = effectsOf(clip).find((e) => e.id === instId);
    const v = inst?.params[key];
    return typeof v === 'number' ? v : null;
  }
  return null;
}

/** Write the static value (mutates; use on drafts). Returns false when the property does not exist. */
export function setStaticValue(clip: Clip, prop: AnimProp, v: number): boolean {
  const c = clip as unknown as Record<string, unknown>;
  if (prop.startsWith('transform.')) {
    if (!('transform' in clip)) return false;
    const key = prop.slice(10);
    const tr = clip.transform as unknown as Record<string, number>;
    if (!(key in tr)) return false;
    tr[key] = v;
    return true;
  }
  if (prop === 'opacity') { if (!('opacity' in clip)) return false; clip.opacity = v; return true; }
  if (prop === 'volume') { if (!('volumeDb' in clip)) return false; clip.volumeDb = v; return true; }
  const setIn = (obj: unknown, key: string): boolean => {
    if (!obj || typeof obj !== 'object') return false;
    const o = obj as Record<string, unknown>;
    if (typeof o[key] !== 'number') return false;
    o[key] = v;
    return true;
  };
  if (prop.startsWith('adjust.')) return setIn(c.adjust, prop.slice(7));
  if (prop.startsWith('mask.')) return setIn(c.mask, prop.slice(5));
  if (prop.startsWith('chroma.')) return setIn(c.chroma, prop.slice(7));
  if (prop === 'filter.intensity') return setIn(c.filter, 'intensity');
  if (prop.startsWith('effect.')) {
    const [, instId, key] = prop.split('.');
    const inst = effectsOf(clip).find((e) => e.id === instId);
    if (!inst) return false;
    inst.params[key] = v;
    return true;
  }
  return false;
}

/* ───────── easing + evaluation ───────── */

function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  // Solve x(s) = x for s with Newton + bisection fallback, return y(s).
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (s: number) => ((ax * s + bx) * s + cx) * s;
  let s = x;
  for (let i = 0; i < 8; i++) {
    const d = (3 * ax * s + 2 * bx) * s + cx;
    const e = sx(s) - x;
    if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break;
    s -= e / d;
  }
  s = Math.min(1, Math.max(0, s));
  return ((ay * s + by) * s + cy) * s;
}

export function applyEase(ease: Ease, u: number): number {
  const x = Math.min(1, Math.max(0, u));
  if (ease === 'linear') return x;
  if (ease === 'hold') return x >= 1 ? 1 : 0;
  if (ease === 'easeIn') return bezier(0.42, 0, 1, 1, x);
  if (ease === 'easeOut') return bezier(0, 0, 0.58, 1, x);
  if (ease === 'easeInOut') return bezier(0.42, 0, 0.58, 1, x);
  const [a, b, c, d] = ease.bezier;
  return bezier(a, b, c, d, x);
}

/** Value of a keyframe track at clip-local time t (holds outside the key range). */
export function evalTrack(keys: KeyframeTrack, t: Ticks): number {
  if (keys.length === 0) return 0;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i + 1 < keys.length; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t >= a.t && t <= b.t) {
      if (b.t === a.t) return b.v;
      const u = applyEase(a.ease, (t - a.t) / (b.t - a.t));
      return a.v + (b.v - a.v) * u;
    }
  }
  return last.v;
}

/** Effective value of a property at clip-local time (keyframes if any, else static). */
export function valueAt(clip: Clip, prop: AnimProp, localT: Ticks): number | null {
  const keys = clip.keyframes[prop];
  if (keys && keys.length) return evalTrack(keys, localT);
  return getStaticValue(clip, prop);
}
