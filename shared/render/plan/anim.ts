// shared/render/plan/anim.ts — W3. In/out/loop animation presets (SPEC §15.4, R§12.9).
// Whole-layer presets produce layer deltas; per-unit presets are evaluated by the text rasterizer
// through `unitAnimState` with the same functions, so preview and export agree.
import type { AnimRef, ClipAnimations, Ticks } from '../../model/types.ts';
import type { AnimDef, AnimPhase } from '../../catalog/types.ts';
import type { TextUnitAnim } from './types.ts';
import { getAnim } from '../../catalog/anims.ts';
import { E, clamp01 } from './easing.ts';
import { TPS } from '../../time.ts';

/** dx/dy in the caller's length unit (whole layer: canvas heights; per unit: px), rot in degrees, blur in px @1080. */
export interface AnimState { opacity: number; dx: number; dy: number; scale: number; rot: number; blur: number; reveal: number }
/** i/n: unit index/count; p: overall phase progress; h: slide distance unit; H: canvas height in the same unit; time: loop seconds. */
export interface AnimCtx { i: number; n: number; p: number; h: number; H: number; time: number }

export const identityAnim = (): AnimState => ({ opacity: 1, dx: 0, dy: 0, scale: 1, rot: 0, blur: 0, reveal: 1 });
/** Whole-layer slide distance, in canvas heights. */
export const WHOLE_LAYER_H = 0.4;

/** Deterministic integer hash → [0,1). */
export function hash01(q: number, salt: number): number {
  let h = (Math.imul(q | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Per-unit progress with stagger (R§12.9). */
export function unitT(p: number, i: number, n: number, spread: number): number {
  if (n <= 1 || spread <= 0) return p;
  const start = (i / (n - 1)) * spread;
  return clamp01((p - start) / (1 - spread));
}

type InFn = (t: number, c: AnimCtx) => AnimState;
const S = (o: Partial<AnimState>): AnimState => ({ ...identityAnim(), ...o });

const IN: Record<string, InFn> = {
  'fade-in': (t) => S({ opacity: E.outCubic(t) }),
  typewriter: (_t, c) => S({ opacity: c.p * c.n > c.i ? 1 : 0 }),
  'slide-up': (t, c) => S({ opacity: clamp01(t * 2), dy: (1 - E.outCubic(t)) * 0.6 * c.h }),
  'slide-down': (t, c) => S({ opacity: clamp01(t * 2), dy: -(1 - E.outCubic(t)) * 0.6 * c.h }),
  'slide-left': (t, c) => S({ opacity: clamp01(t * 2), dx: -(1 - E.outCubic(t)) * c.h }),
  'slide-right': (t, c) => S({ opacity: clamp01(t * 2), dx: (1 - E.outCubic(t)) * c.h }),
  pop: (t) => S({ opacity: clamp01(t * 4), scale: Math.max(0, E.outBack(t)) }),
  bounce: (t, c) => S({ opacity: clamp01(t * 4), dy: -(1 - E.outBounce(t)) * c.h }),
  'zoom-in': (t) => S({ opacity: t, scale: 3 - 2 * E.outCubic(t) }),
  'blur-in': (t) => { const e = E.outCubic(t); return S({ opacity: e, blur: (1 - e) * 20, scale: 1.15 - 0.15 * e }); },
  'spin-in': (t) => S({ opacity: clamp01(t * 2), rot: (1 - E.outBack(t)) * -90 }),
  'wipe-right': (t) => S({ reveal: E.outCubic(t) }),
  'word-fade': (t, c) => S({ opacity: E.outCubic(t), dy: (1 - E.outCubic(t)) * 0.25 * c.h }),
  'letter-rise': (t, c) => S({ opacity: clamp01(t * 2), dy: (1 - E.outCubic(t)) * 0.6 * c.h }),
};

const TAU = Math.PI * 2;
const LOOP: Record<string, InFn> = {
  wave: (time, c) => S({ dy: -Math.sin(TAU * time * 1.2 - c.i * 0.5) * 0.15 * c.h }),
  pulse: (time) => S({ scale: 1 + 0.06 * Math.sin(TAU * 1.2 * time) }),
  shake: (time, c) => {
    const q = Math.floor(time * 12);
    return S({ dx: (hash01(q, 1) - 0.5) * 0.02 * c.H, dy: (hash01(q, 2) - 0.5) * 0.02 * c.H });
  },
  float: (time, c) => S({ dy: Math.sin(TAU * 0.5 * time) * 0.02 * c.H }),
  flicker: (time) => S({ opacity: 0.6 + 0.4 * hash01(Math.floor(time * 8), 3) }),
  swing: (time) => S({ rot: 6 * Math.sin(TAU * time) }),
};

/** Evaluate a preset: in/out take progress 0..1, loop takes seconds. Unknown ids → identity. */
export function evalAnimPreset(def: AnimDef | undefined, value: number, ctx: AnimCtx): AnimState {
  if (!def) return identityAnim();
  if (def.phase === 'loop') return (LOOP[def.id] ?? identityAnim)(value, ctx);
  if (def.phase === 'in') return (IN[def.id] ?? identityAnim)(clamp01(value), ctx);
  const fn = def.mirrorOf ? IN[def.mirrorOf] : undefined;
  return fn ? fn(1 - clamp01(value), { ...ctx, p: 1 - ctx.p }) : identityAnim();
}

export interface ActiveAnim { ref: AnimRef; def: AnimDef | undefined; phase: AnimPhase; value: number }

/** Which animation is active at clip-local time: in → loop → out (in + out ≤ duration; out is clamped). */
export function activeAnim(anim: ClipAnimations | undefined, local: Ticks, duration: Ticks): ActiveAnim | null {
  if (!anim) return null;
  const l = local < 0 ? 0 : local > duration ? duration : local;
  const inD = anim.in ? Math.max(0, Math.min(anim.in.duration, duration)) : 0;
  const outD = anim.out ? Math.max(0, Math.min(anim.out.duration, duration - inD)) : 0;
  if (anim.in && inD > 0 && l < inD) return { ref: anim.in, def: getAnim(anim.in.presetId), phase: 'in', value: l / inD };
  if (anim.out && outD > 0 && l >= duration - outD) {
    return { ref: anim.out, def: getAnim(anim.out.presetId), phase: 'out', value: (l - (duration - outD)) / outD };
  }
  if (anim.loop) {
    const speed = anim.loop.speed > 0 ? anim.loop.speed : 1;
    return { ref: anim.loop, def: getAnim(anim.loop.presetId), phase: 'loop', value: ((l - inD) / TPS) * speed };
  }
  return null;
}

/** Whole-layer state (lengths in canvas heights). `perUnit` = the clip can delegate per-unit presets (text). */
export function layerAnim(anim: ClipAnimations | undefined, local: Ticks, duration: Ticks, perUnit: boolean):
  { state: AnimState | null; units: TextUnitAnim | null } {
  const a = activeAnim(anim, local, duration);
  if (!a || !a.def) return { state: null, units: null };
  if (perUnit && a.def.unit !== 'none') {
    return { state: null, units: { unit: a.def.unit, presetId: a.def.id, phase: a.phase, progress: a.value, spread: a.def.spread } };
  }
  const st = evalAnimPreset(a.def, a.value, { i: 0, n: 1, p: a.phase === 'loop' ? 0 : clamp01(a.value), h: WHOLE_LAYER_H, H: 1, time: a.value });
  if (st.reveal < 1) { st.opacity *= st.reveal; st.reveal = 1; } // no clip-rect for whole layers: reveal → fade
  return { state: st, units: null };
}

/** Per-unit state for the text rasterizer. h = line height px, H = canvas height px. */
export function unitAnimState(u: TextUnitAnim, i: number, n: number, h: number, H: number): AnimState {
  const def = getAnim(u.presetId);
  if (!def) return identityAnim();
  if (u.phase === 'loop') return evalAnimPreset(def, u.progress, { i, n, p: 0, h, H, time: u.progress });
  const ii = def.reverseOrder ? n - 1 - i : i;
  const ut = unitT(u.progress, ii, n, u.spread);
  return evalAnimPreset(def, ut, { i: ii, n, p: u.progress, h, H, time: 0 });
}
