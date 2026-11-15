// shared/render/plan/build-frame.ts — W3. Project + time → FramePlan (SPEC §7.2). Pure and deterministic.
import type {
  AnimProp, Clip, ColorAdjust, EffectInstance, EffectParamValue, ID, Project, Rational, TextStyle, Ticks, Track, Transition, VisualClip,
} from '../../model/types.ts';
import type {
  AdjustLayer, BackgroundPlan, ChromaPlan, ColorPass, EffectPass, FramePlan, LayerPlan, MaskPlan, RenderMode,
  ResolvedTransform, SourceRef, TextRasterRequest, TextUnitAnim, TransitionLayer, VisualLayer,
} from './types.ts';
import { TPS } from '../../time.ts';
import { getEffect } from '../../catalog/effects.ts';
import { getTransition } from '../../catalog/transitions.ts';
import { getFilter } from '../../catalog/filters.ts';
import type { ParamDef } from '../../catalog/types.ts';
import { evalProp } from './keyframes.ts';
import { applyEase, clamp01 } from './easing.ts';
import { sourceTimeAt } from './speed.ts';
import { adjustToUber, filterToUber, hexToRgb01, isNeutralUber, keyCbCr } from './color.ts';
import { layerAnim } from './anim.ts';
import { canvasPxScale, emojiBasePx, IDENTITY_TRANSFORM } from './layout.ts';
import { getFontEpoch } from '../text/fonts.ts';

/** TextRasterRequest plus the canvas width needed for `style.maxWidth` wrapping (extra field, structurally compatible). */
export type PlannedTextRequest = TextRasterRequest & { canvasWidth: number };

const BLUR_SIGMA_FRAC: Record<number, number> = { 1: 0.01, 2: 0.02, 3: 0.035, 4: 0.05 };
const ZERO_CROP = Object.freeze({ l: 0, t: 0, r: 0, b: 0 });

interface Ctx { project: Project; mode: RenderMode; W: number; H: number; fps: Rational; fpsNum: number }
type ParamOut = Record<string, number | boolean | [number, number, number]>;

/* ───────────── lookups (cached per immutable project slice) ───────────── */

const transCache = new WeakMap<Record<ID, Transition>, Map<ID, Transition[]>>();
function transitionsByTrack(project: Project): Map<ID, Transition[]> {
  let m = transCache.get(project.transitions);
  if (!m) {
    m = new Map();
    for (const id in project.transitions) {
      const tr = project.transitions[id];
      const list = m.get(tr.trackId);
      if (list) list.push(tr); else m.set(tr.trackId, [tr]);
    }
    transCache.set(project.transitions, m);
  }
  return m;
}

/** The clip on `track` containing t (clips are sorted and never overlap). */
export function clipAtOnTrack(project: Project, track: Track, t: Ticks): Clip | null {
  const ids = track.clipIds;
  let lo = 0, hi = ids.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = project.clips[ids[mid]];
    if (c && c.start <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (ans < 0) return null;
  const c = project.clips[ids[ans]];
  return c && t < c.start + c.duration ? c : null;
}

/* ───────────── text keys ───────────── */

const styleKeys = new WeakMap<TextStyle, string>();
function styleKey(s: TextStyle): string {
  let k = styleKeys.get(s);
  if (k === undefined) { k = JSON.stringify(s); styleKeys.set(s, k); }
  return k;
}
/** cyrb53 string hash → base-36. */
function hashStr(str: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
export function textRasterKey(text: string, style: TextStyle, pxScale: number, canvasWidth: number, units: TextUnitAnim | null): string {
  const u = units ? `${units.presetId}:${units.phase}:${units.progress.toFixed(4)}:${units.spread}` : '';
  return hashStr(`${getFontEpoch()}|${pxScale.toFixed(5)}|${canvasWidth}|${u}|${styleKey(style)}|${text}`);
}

/* ───────────── params ───────────── */

function resolveParam(clip: Clip, instId: string, key: string, v: EffectParamValue, local: Ticks): number | boolean | [number, number, number] {
  if (typeof v === 'number') return evalProp(clip, `effect.${instId}.${key}` as AnimProp, local, v);
  if (typeof v === 'boolean') return v;
  return hexToRgb01(v);
}

function staticParams(defs: readonly ParamDef[], values: Record<string, EffectParamValue>): ParamOut {
  const out: ParamOut = {};
  for (const d of defs) {
    const v = values[d.key] ?? d.default;
    out[d.key] = typeof v === 'string' ? hexToRgb01(v) : v;
  }
  for (const k in values) if (!(k in out)) { const v = values[k]; out[k] = typeof v === 'string' ? hexToRgb01(v) : v; }
  return out;
}

const frameIdx = (ctx: Ctx, timeSec: number): number => Math.floor(timeSec * ctx.fpsNum + 1e-9);

export function effectPass(ctx: Ctx, clip: Clip, inst: EffectInstance, local: Ticks): EffectPass {
  const params: ParamOut = {};
  const values = inst.params ?? {};
  for (const d of getEffect(inst.type)?.params ?? []) params[d.key] = resolveParam(clip, inst.id, d.key, values[d.key] ?? d.default, local);
  for (const k in values) if (!(k in params)) params[k] = resolveParam(clip, inst.id, k, values[k], local);
  const timeSec = local / TPS;
  return { type: inst.type, params, timeSec, frameIndex: frameIdx(ctx, timeSec) };
}

function filterPass(ctx: Ctx, presetId: string, intensity: number, local: Ticks): ColorPass | null {
  const u = filterToUber(presetId, intensity);
  if (!u) return null;
  const pass: ColorPass = { kind: 'uber', params: u };
  const bloom = getFilter(presetId)?.bloom;
  if (bloom) {
    const timeSec = local / TPS;
    pass.extraEffects = [{ type: 'bloom', params: { intensity: bloom * 100 * Math.min(1, intensity), threshold: 60, radius: 40 }, timeSec, frameIndex: frameIdx(ctx, timeSec) }];
  }
  return pass;
}

function adjustPass(clip: Clip, adjust: ColorAdjust, local: Ticks): ColorPass | null {
  const u = adjustToUber(adjust, (k, v) => evalProp(clip, `adjust.${k}`, local, v));
  return isNeutralUber(u) ? null : { kind: 'uber', params: u };
}

/* ───────────── layers ───────────── */

function resolveTransform(clip: VisualClip, local: Ticks): ResolvedTransform {
  const s = clip.transform ?? IDENTITY_TRANSFORM;
  return {
    x: evalProp(clip, 'transform.x', local, s.x),
    y: evalProp(clip, 'transform.y', local, s.y),
    scale: evalProp(clip, 'transform.scale', local, s.scale),
    stretchX: evalProp(clip, 'transform.stretchX', local, s.stretchX),
    stretchY: evalProp(clip, 'transform.stretchY', local, s.stretchY),
    rotation: evalProp(clip, 'transform.rotation', local, s.rotation),
    flipH: s.flipH,
    flipV: s.flipV,
  };
}

/** VisualLayer of a visual clip at timeline time t (local may lie outside the clip on transition handles). null if unrenderable. */
export function buildVisualLayer(ctx: Ctx, clip: VisualClip, t: Ticks): VisualLayer | null {
  const { project, W, H } = ctx;
  const local = t - clip.start;
  let source: SourceRef;
  let sourceSize = { w: 0, h: 0 };
  let fit: VisualLayer['fit'] = 'contain';
  let crop: VisualLayer['crop'] = ZERO_CROP;
  let units: TextUnitAnim | null = null;
  const anim = layerAnim(clip.anim, local, clip.duration, clip.type === 'text');

  switch (clip.type) {
    case 'video': {
      const asset = project.assets[clip.assetId];
      if (!asset) return null;
      const variant = ctx.mode === 'preview' ? 'preview' : clip.reversed ? 'reversed' : 'original';
      source = { kind: 'video', assetId: clip.assetId, variant, sourceTime: sourceTimeAt(clip, asset, t) };
      sourceSize = asset.video ? { w: asset.video.width, h: asset.video.height } : { w: W, h: H };
      crop = clip.crop ?? ZERO_CROP;
      break;
    }
    case 'image': {
      const asset = project.assets[clip.assetId];
      if (!asset) return null;
      source = { kind: 'image', assetId: clip.assetId };
      sourceSize = asset.video ? { w: asset.video.width, h: asset.video.height } : { w: W, h: H };
      crop = clip.crop ?? ZERO_CROP;
      break;
    }
    case 'text': {
      units = anim.units;
      const pxScale = canvasPxScale({ width: W, height: H });
      const req: PlannedTextRequest = { text: clip.text, style: clip.style, pxScale, units, canvasWidth: W };
      source = { kind: 'text', clipId: clip.id, key: textRasterKey(clip.text, clip.style, pxScale, W, units), text: req };
      fit = 'natural';
      break;
    }
    case 'sticker': {
      if (clip.source.kind === 'emoji') {
        source = { kind: 'emoji', char: clip.source.char, px: Math.round(emojiBasePx({ width: W, height: H })) };
        fit = 'emoji';
      } else {
        const asset = project.assets[clip.source.assetId];
        if (!asset) return null;
        source = { kind: 'image', assetId: asset.id };
        sourceSize = asset.video ? { w: asset.video.width, h: asset.video.height } : { w: W, h: H };
      }
      break;
    }
  }

  const transform = resolveTransform(clip, local);
  let opacity = evalProp(clip, 'opacity', local, clip.opacity ?? 1);
  let blurPx = 0;
  const st = anim.state;
  if (st) {
    transform.x += (st.dx * H) / W;
    transform.y += st.dy;
    transform.scale *= st.scale;
    transform.rotation += st.rot;
    opacity *= st.opacity;
    blurPx = (st.blur * Math.min(W, H)) / 1080;
  }

  let chroma: ChromaPlan | null = null;
  let mask: MaskPlan | null = null;
  const colorPasses: ColorPass[] = [];
  const effects: EffectPass[] = [];
  if (clip.type === 'video' || clip.type === 'image') {
    if (clip.chroma) {
      const c = clip.chroma;
      chroma = {
        keyCbCr: keyCbCr(c.color),
        similarity: 0.5 * evalProp(clip, 'chroma.similarity', local, c.similarity),
        smoothness: 0.5 * evalProp(clip, 'chroma.smoothness', local, c.smoothness),
        spill: 0.5 * evalProp(clip, 'chroma.spill', local, c.spill),
      };
    }
    if (clip.filter) {
      const p = filterPass(ctx, clip.filter.presetId, evalProp(clip, 'filter.intensity', local, clip.filter.intensity), local);
      if (p) colorPasses.push(p);
    }
    const a = clip.adjust ? adjustPass(clip, clip.adjust, local) : null;
    if (a) colorPasses.push(a);
    for (const inst of clip.effects ?? []) if (inst.enabled) effects.push(effectPass(ctx, clip, inst, local));
    if (clip.mask) {
      const m = clip.mask;
      mask = {
        shape: m.shape,
        cx: evalProp(clip, 'mask.cx', local, m.cx),
        cy: evalProp(clip, 'mask.cy', local, m.cy),
        w: evalProp(clip, 'mask.w', local, m.w),
        h: evalProp(clip, 'mask.h', local, m.h),
        rotation: evalProp(clip, 'mask.rotation', local, m.rotation),
        feather: evalProp(clip, 'mask.feather', local, m.feather),
        roundness: evalProp(clip, 'mask.roundness', local, m.roundness),
        invert: m.invert,
      };
    }
  }

  return {
    kind: 'visual', clipId: clip.id, source, sourceSize, rotation: 0, crop, fit, transform,
    opacity: clamp01(opacity), blend: clip.blend ?? 'normal', blurPx, chroma, colorPasses, effects, mask,
  };
}

function buildAdjustLayer(ctx: Ctx, clip: Clip, t: Ticks): AdjustLayer | null {
  const local = t - clip.start;
  switch (clip.type) {
    case 'effect':
      if (!clip.effect || !clip.effect.enabled) return null;
      return { kind: 'adjust', clipId: clip.id, op: { kind: 'effect', pass: effectPass(ctx, clip, clip.effect, local) }, opacity: 1 };
    case 'filter': {
      if (!clip.filter) return null;
      const p = filterPass(ctx, clip.filter.presetId, evalProp(clip, 'filter.intensity', local, clip.filter.intensity), local);
      return p ? { kind: 'adjust', clipId: clip.id, op: { kind: 'color', pass: p }, opacity: 1 } : null;
    }
    case 'adjustment': {
      const p = clip.adjust ? adjustPass(clip, clip.adjust, local) : null;
      return p ? { kind: 'adjust', clipId: clip.id, op: { kind: 'color', pass: p }, opacity: 1 } : null;
    }
    default:
      return null;
  }
}

const isVisualClip = (c: Clip): c is VisualClip => c.type === 'video' || c.type === 'image' || c.type === 'text' || c.type === 'sticker';

function buildTransitionLayer(tr: Transition, from: VisualLayer, to: VisualLayer, t: Ticks, windowStart: Ticks): TransitionLayer {
  const def = getTransition(tr.type);
  const raw = tr.duration > 0 ? (t - windowStart) / tr.duration : 1;
  return {
    kind: 'transition', transitionId: tr.id, type: tr.type,
    progress: applyEase(tr.ease ?? def?.defaultEase ?? 'linear', raw),
    params: staticParams(def?.params ?? [], tr.params ?? {}),
    from, to,
  };
}

function emitTrack(ctx: Ctx, track: Track, t: Ticks, transitions: Transition[] | undefined, out: LayerPlan[]): void {
  const clips = ctx.project.clips;
  if (transitions) {
    for (const tr of transitions) {
      const a = clips[tr.fromClipId], b = clips[tr.toClipId];
      if (!a || !b || !a.enabled || !b.enabled || !isVisualClip(a) || !isVisualClip(b)) continue;
      const cut = b.start, half = tr.duration / 2;
      if (t < cut - half || t >= cut + half) continue;
      const la = buildVisualLayer(ctx, a, t), lb = buildVisualLayer(ctx, b, t);
      if (la && lb) { out.push(buildTransitionLayer(tr, la, lb, t, cut - half)); return; }
    }
  }
  const clip = clipAtOnTrack(ctx.project, track, t);
  if (!clip || !clip.enabled) return;
  if (isVisualClip(clip)) {
    const l = buildVisualLayer(ctx, clip, t);
    if (l) out.push(l);
  } else {
    const l = buildAdjustLayer(ctx, clip, t);
    if (l) out.push(l);
  }
}

function buildBackground(ctx: Ctx, t: Ticks): BackgroundPlan {
  const { project } = ctx;
  const bg = project.canvas.background;
  switch (bg.kind) {
    case 'color':
      return { kind: 'color', color: bg.color };
    case 'image':
      return project.assets[bg.assetId] ? { kind: 'image', source: { kind: 'image', assetId: bg.assetId } } : { kind: 'color', color: '#000000' };
    case 'blur': {
      let source: VisualLayer | null = null;
      const main = project.tracks[project.visualTrackOrder[0]];
      if (main && !main.hidden) {
        const c = clipAtOnTrack(project, main, t);
        if (c && c.enabled && (c.type === 'video' || c.type === 'image')) {
          const l = buildVisualLayer(ctx, c, t);
          if (l) {
            source = {
              ...l, fit: 'cover', transform: { ...IDENTITY_TRANSFORM }, opacity: 1, blend: 'normal', blurPx: 0,
              chroma: null, colorPasses: [], effects: [], mask: null,
            };
          }
        }
      }
      return { kind: 'blur', sigmaFrac: BLUR_SIGMA_FRAC[bg.level] ?? 0.02, source };
    }
  }
}

/** FramePlan at timeline time t (SPEC §7.2): background + visual tracks bottom → top, hidden tracks skipped. */
export function buildFramePlan(project: Project, t: Ticks, mode: RenderMode): FramePlan {
  const { width: W, height: H, fps } = project.canvas;
  const ctx: Ctx = { project, mode, W, H, fps, fpsNum: fps.num / fps.den };
  const byTrack = transitionsByTrack(project);
  const layers: LayerPlan[] = [];
  for (const trackId of project.visualTrackOrder) {
    const track = project.tracks[trackId];
    if (!track || track.hidden || track.kind === 'audio') continue;
    emitTrack(ctx, track, t, byTrack.get(trackId), layers);
  }
  return { t, canvas: { width: W, height: H, fps }, background: buildBackground(ctx, t), layers };
}
