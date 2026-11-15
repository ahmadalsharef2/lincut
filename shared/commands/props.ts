// shared/commands/props.ts — W1. Clip property edits, keyframes, filters, effects, mask, chroma.
import type { AnimProp, ChromaKey, Clip, Ease, ID, Keyframe, Mask, Project, Ticks } from '../model/types.ts';
import { frameRound, ticksPerFrame } from '../time.ts';
import { defaultChroma, defaultFilterRef, defaultMask, createEffectInstance, textClipName } from '../model/defaults.ts';
import { clampToProp, evalTrack, getStaticValue, setStaticValue } from '../model/props.ts';
import type { Command, DeepPartial } from './types.ts';
import { fail, ok } from './types.ts';
import { normalize } from './normalize.ts';
import { effectInfo } from './catalog-bridge.ts';
import { trimOne } from './edit.ts';

const getClip = (p: Project, id: ID): Clip | null => {
  const c = p.clips[id];
  if (!c) return null;
  const t = p.tracks[c.trackId];
  return t && !t.locked ? c : null;
};

const BLOCKED = new Set(['id', 'type', 'trackId', 'start', 'duration', 'keyframes', 'assetId']);

function deepMerge(target: Record<string, unknown>, patch: Record<string, unknown>, top: boolean): void {
  for (const [k, v] of Object.entries(patch)) {
    if (top && BLOCKED.has(k)) continue;
    if (v === undefined) continue;
    const cur = target[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object' && !Array.isArray(cur)) {
      deepMerge(cur as Record<string, unknown>, v as Record<string, unknown>, false);
    } else {
      target[k] = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
    }
  }
}

export interface UpdateClipArgs { clipId: ID; patch: DeepPartial<Clip> | Record<string, unknown> }
/** Deep-merge a patch into a clip (arrays replaced). id/type/track/start/keyframes/asset are ignored; `duration`
 *  is applied as an end trim (ripples on the magnetic main track); ranges are clamped by normalize. */
export const updateClip: Command<UpdateClipArgs> = (p, a, ctx) => {
  const c = getClip(p, a.clipId);
  if (!c) return fail('Clip not found or locked');
  const patch = a.patch as Record<string, unknown>;
  deepMerge(c as unknown as Record<string, unknown>, patch, true);
  if (typeof patch.duration === 'number' && Number.isFinite(patch.duration)) trimOne(p, c, 'end', c.start + patch.duration, ctx);
  if (c.type === 'text' && typeof patch.text === 'string' && patch.name === undefined) c.name = textClipName(c.text);
  normalize(p);
  return ok();
};

const localT = (p: Project, c: Clip, at: Ticks) => frameRound(at - c.start, p.canvas.fps);
const sameT = (p: Project, a: Ticks, b: Ticks) => Math.abs(a - b) < ticksPerFrame(p.canvas.fps) / 2;

function findKeyAt(p: Project, keys: Keyframe[], t: Ticks): Keyframe | undefined {
  return keys.find((k) => sameT(p, k.t, t));
}

function insertKey(keys: Keyframe[], k: Keyframe) {
  const i = keys.findIndex((x) => x.t > k.t);
  if (i < 0) keys.push(k); else keys.splice(i, 0, k);
}

export interface SetClipValueArgs { clipId: ID; prop: AnimProp; value: number; at?: Ticks }
/** Static value when the property has no keys; otherwise writes/updates a key at timeline time `at` (auto-key). */
export const setClipValue: Command<SetClipValueArgs> = (p, a, ctx) => {
  const c = getClip(p, a.clipId);
  if (!c) return fail('Clip not found or locked');
  const v = clampToProp(a.prop, a.value, c);
  const keys = c.keyframes[a.prop];
  if (keys && keys.length && a.at !== undefined) {
    const t = localT(p, c, a.at);
    const k = findKeyAt(p, keys, t);
    if (k) k.v = v; else insertKey(keys, { id: ctx.newId(), t, v, ease: 'linear' });
  } else if (!setStaticValue(c, a.prop, v)) return fail(`Property ${a.prop} not on this clip`);
  normalize(p);
  return ok();
};

export interface ToggleKeyframeArgs { clipId: ID; prop: AnimProp; at: Ticks }
/** ◇ button: add a key at `at` with the current value, or remove the key there. */
export const toggleKeyframe: Command<ToggleKeyframeArgs> = (p, a, ctx) => {
  const c = getClip(p, a.clipId);
  if (!c) return fail('Clip not found or locked');
  const t = localT(p, c, a.at);
  const keys = c.keyframes[a.prop] ?? [];
  const hit = findKeyAt(p, keys, t);
  if (hit) {
    const rest = keys.filter((k) => k.id !== hit.id);
    if (rest.length) c.keyframes[a.prop] = rest;
    else { delete c.keyframes[a.prop]; setStaticValue(c, a.prop, hit.v); }
    normalize(p);
    return ok();
  }
  const cur = keys.length ? evalTrack(keys, t) : getStaticValue(c, a.prop);
  if (cur === null) return fail(`Property ${a.prop} not on this clip`);
  const id = ctx.newId();
  const next = keys.map((k) => ({ ...k }));
  insertKey(next, { id, t, v: cur, ease: 'linear' });
  c.keyframes[a.prop] = next;
  normalize(p);
  return ok([id]);
};

export interface SetKeyframeArgs { clipId: ID; prop: AnimProp; keyId?: ID; v: number; t?: Ticks; at?: Ticks; ease?: Ease }
/** Update a key's value (keyId) or add one at clip-local `t` / timeline `at`. */
export const setKeyframe: Command<SetKeyframeArgs> = (p, a, ctx) => {
  const c = getClip(p, a.clipId);
  if (!c) return fail('Clip not found or locked');
  if (getStaticValue(c, a.prop) === null && !c.keyframes[a.prop]) return fail(`Property ${a.prop} not on this clip`);
  const keys = c.keyframes[a.prop] ?? (c.keyframes[a.prop] = []);
  const v = clampToProp(a.prop, a.v, c);
  if (a.keyId) {
    const k = keys.find((x) => x.id === a.keyId);
    if (!k) return fail('Keyframe not found');
    k.v = v;
    if (a.ease) k.ease = a.ease;
    normalize(p);
    return ok();
  }
  const t = a.t !== undefined ? Math.round(a.t) : a.at !== undefined ? localT(p, c, a.at) : 0;
  const hit = findKeyAt(p, keys, t);
  if (hit) { hit.v = v; if (a.ease) hit.ease = a.ease; normalize(p); return ok([hit.id]); }
  const id = ctx.newId();
  insertKey(keys, { id, t, v, ease: a.ease ?? 'linear' });
  normalize(p);
  return ok([id]);
};

export interface RemoveKeyframeArgs { clipId: ID; prop: AnimProp; keyId: ID }
export const removeKeyframe: Command<RemoveKeyframeArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  const keys = c?.keyframes[a.prop];
  if (!c || !keys) return fail('Keyframe not found');
  const k = keys.find((x) => x.id === a.keyId);
  if (!k) return fail('Keyframe not found');
  const rest = keys.filter((x) => x.id !== a.keyId);
  if (rest.length) c.keyframes[a.prop] = rest;
  else { delete c.keyframes[a.prop]; setStaticValue(c, a.prop, k.v); }
  normalize(p);
  return ok();
};

export interface MoveKeyframeArgs { clipId: ID; prop: AnimProp; keyId: ID; t?: Ticks; at?: Ticks }
/** Move a key to clip-local `t` (or timeline `at`); a key already there is replaced. */
export const moveKeyframe: Command<MoveKeyframeArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  const keys = c?.keyframes[a.prop];
  if (!c || !keys) return fail('Keyframe not found');
  const k = keys.find((x) => x.id === a.keyId);
  if (!k) return fail('Keyframe not found');
  const t = a.t !== undefined ? Math.round(a.t) : a.at !== undefined ? localT(p, c, a.at) : k.t;
  const rest = keys.filter((x) => x.id !== a.keyId && !sameT(p, x.t, t));
  insertKey(rest, { ...k, t });
  c.keyframes[a.prop] = rest;
  normalize(p);
  return ok();
};

export interface SetKeyframeEaseArgs { clipId: ID; prop: AnimProp; keyId: ID; ease: Ease }
export const setKeyframeEase: Command<SetKeyframeEaseArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  const k = c?.keyframes[a.prop]?.find((x) => x.id === a.keyId);
  if (!c || !k) return fail('Keyframe not found');
  k.ease = a.ease;
  normalize(p);
  return ok();
};

/* ───────── filters / effects ───────── */

export interface ApplyFilterToClipArgs { clipId: ID; presetId: string | null; intensity?: number }
export const applyFilterToClip: Command<ApplyFilterToClipArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  if (!c) return fail('Clip not found or locked');
  if (c.type === 'video' || c.type === 'image') {
    if (a.presetId === null) { c.filter = null; delete c.keyframes['filter.intensity']; }
    else c.filter = { ...defaultFilterRef(a.presetId), intensity: a.intensity ?? c.filter?.intensity ?? defaultFilterRef(a.presetId).intensity };
  } else if (c.type === 'filter') {
    if (a.presetId === null) return fail('A filter clip needs a preset');
    c.filter.presetId = a.presetId;
    if (a.intensity !== undefined) c.filter.intensity = a.intensity;
  } else return fail('Filters apply to video/image clips');
  normalize(p);
  return ok();
};

export interface AddEffectToClipArgs { clipId: ID; effectType: string; toIndex?: number }
/** Append (or insert at toIndex) an effect instance with catalog defaults. createdIds = [instanceId]. */
export const addEffectToClip: Command<AddEffectToClipArgs> = (p, a, ctx) => {
  const c = getClip(p, a.clipId);
  if (!c) return fail('Clip not found or locked');
  const info = effectInfo(a.effectType);
  const inst = createEffectInstance(a.effectType, info.params, ctx.newId());
  if (c.type === 'video' || c.type === 'image') {
    const i = a.toIndex === undefined ? c.effects.length : Math.max(0, Math.min(c.effects.length, a.toIndex));
    c.effects.splice(i, 0, inst);
  } else if (c.type === 'effect') {
    c.effect = inst;
    c.name = info.name;
  } else return fail('Effects apply to video/image clips');
  normalize(p);
  return ok([inst.id]);
};

export interface RemoveEffectFromClipArgs { clipId: ID; effectId: ID }
export const removeEffectFromClip: Command<RemoveEffectFromClipArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  if (!c || (c.type !== 'video' && c.type !== 'image')) return fail('Clip not found or locked');
  const before = c.effects.length;
  c.effects = c.effects.filter((e) => e.id !== a.effectId);
  if (c.effects.length === before) return fail('Effect not found');
  normalize(p); // drops `effect.<id>.*` keyframes
  return ok();
};

export interface ReorderEffectArgs { clipId: ID; effectId: ID; toIndex: number }
export const reorderEffect: Command<ReorderEffectArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  if (!c || (c.type !== 'video' && c.type !== 'image')) return fail('Clip not found or locked');
  const i = c.effects.findIndex((e) => e.id === a.effectId);
  if (i < 0) return fail('Effect not found');
  const [e] = c.effects.splice(i, 1);
  c.effects.splice(Math.max(0, Math.min(c.effects.length, a.toIndex)), 0, e);
  normalize(p);
  return ok();
};

/* ───────── mask / chroma ───────── */

export interface SetMaskArgs { clipId: ID; mask: (Partial<Mask> & { shape: Mask['shape'] }) | null }
export const setMask: Command<SetMaskArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  if (!c || (c.type !== 'video' && c.type !== 'image')) return fail('Masks apply to video/image clips');
  c.mask = a.mask ? { ...defaultMask(a.mask.shape), ...(c.mask ?? {}), ...a.mask } : null;
  normalize(p);
  return ok();
};

export interface SetChromaArgs { clipId: ID; chroma: Partial<ChromaKey> | null }
export const setChroma: Command<SetChromaArgs> = (p, a) => {
  const c = getClip(p, a.clipId);
  if (!c || (c.type !== 'video' && c.type !== 'image')) return fail('Chroma key applies to video/image clips');
  c.chroma = a.chroma ? { ...defaultChroma(), ...(c.chroma ?? {}), ...a.chroma } : null;
  normalize(p);
  return ok();
};
