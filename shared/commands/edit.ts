// shared/commands/edit.ts — W1. Move, trim, split, delete, duplicate, paste, speed (SPEC §6.3).
import type { AnimProp, Clip, ID, Keyframe, KeyframeMap, Project, Ticks } from '../model/types.ts';
import { TRACK_ACCEPTS } from '../model/types.ts';
import { frameFloor, frameRound } from '../time.ts';
import { evalTrack } from '../model/props.ts';
import { isTrackFree, kindForClipType } from '../model/selectors.ts';
import type { Command, CommandCtx, CommandResult } from './types.ts';
import { fail, ok } from './types.ts';
import { normalize } from './normalize.ts';
import {
  attachToTrack, createTrackAt, detachFromTrack, dropTransitionsOf, isMagneticMain, mainOf, mainSlotAt, placeClip,
  resolveMoved, snapT, tpfOf, withRipple,
} from './timeline.ts';
import { insertIntoMain } from './insert.ts';

const unlocked = (p: Project, c: Clip | undefined): c is Clip => !!c && !!p.tracks[c.trackId] && !p.tracks[c.trackId].locked;
const rateOf = (c: Clip) => (c.type === 'video' || c.type === 'audio' ? c.speed.rate : 1);

/** Deep copy (works on immer drafts) with a fresh id and fresh effect-instance ids (keyframe paths remapped). */
export function cloneClip(c: Clip, ctx: CommandCtx): Clip {
  const copy = JSON.parse(JSON.stringify(c)) as Clip;
  copy.id = ctx.newId();
  copy.linkId = null;
  const remap = new Map<ID, ID>();
  if (copy.type === 'video' || copy.type === 'image') for (const e of copy.effects) { const n = ctx.newId(); remap.set(e.id, n); e.id = n; }
  if (copy.type === 'effect') { const n = ctx.newId(); remap.set(copy.effect.id, n); copy.effect.id = n; }
  if (remap.size) {
    const km: KeyframeMap = {};
    for (const [prop, keys] of Object.entries(copy.keyframes)) {
      let np = prop;
      if (prop.startsWith('effect.')) {
        const [, id, key] = prop.split('.');
        const n = remap.get(id);
        if (n) np = `effect.${n}.${key}`;
      }
      km[np as AnimProp] = keys;
    }
    copy.keyframes = km;
  }
  for (const keys of Object.values(copy.keyframes)) for (const k of keys ?? []) k.id = ctx.newId();
  return copy;
}

function shiftKeys(c: Clip, d: Ticks) {
  if (!d) return;
  for (const keys of Object.values(c.keyframes)) for (const k of keys ?? []) k.t -= d;
}

/* ───────── move ───────── */

export interface MoveClipsArgs { clipIds: ID[]; delta: Ticks; targetTrackId?: ID; newTrack?: 'above' | 'below'; insertIndex?: number }

function moveOnOwnTracks(p: Project, ids: ID[], delta: Ticks, ctx: CommandCtx) {
  if (!ids.length) return;
  const minStart = Math.min(...ids.map((id) => p.clips[id].start));
  const d = Math.max(delta, -minStart);
  for (const id of ids) p.clips[id].start += d;
  resolveMoved(p, ids, ctx);
}

/** Move clips by `delta`. Main track (magnet ON): reorder by insertion (insertIndex or nearest cut). Other tracks:
 *  free placement with the overlap rule. `targetTrackId` moves accepted clips onto that track; `newTrack` creates
 *  a track above/below `targetTrackId` (or the first clip's track). */
export const moveClips: Command<MoveClipsArgs> = (p, a, ctx) => {
  const ids = a.clipIds.filter((id) => unlocked(p, p.clips[id]));
  if (!ids.length) return fail('Nothing to move');
  const mainId = p.visualTrackOrder[0];
  const delta = frameRound(a.delta, p.canvas.fps);
  const origStart = new Map(ids.map((id) => [id, p.clips[id].start] as const));
  const target = a.targetTrackId ? p.tracks[a.targetTrackId] : undefined;
  if (target?.locked) return fail('Track is locked');
  const isVisualMedia = (id: ID) => p.clips[id].type === 'video' || p.clips[id].type === 'image';

  if (a.newTrack) {
    const primary = p.clips[ids[0]];
    const kind = kindForClipType(primary.type);
    const group = ids.filter((id) => kindForClipType(p.clips[id].type) === kind);
    const rest = ids.filter((id) => !group.includes(id));
    const fromMain = group.filter((id) => isMagneticMain(p, p.clips[id].trackId));
    if (fromMain.length) withRipple(p, ctx, () => { for (const id of fromMain) detachFromTrack(p, id); }, ids);
    const ref = a.targetTrackId ?? primary.trackId;
    const t = createTrackAt(p, kind, a.newTrack === 'above' ? { above: ref } : { below: ref }, ctx);
    const minStart = Math.min(...group.map((id) => origStart.get(id) as Ticks));
    const d = Math.max(delta, -minStart);
    for (const id of group) {
      const c = p.clips[id];
      detachFromTrack(p, id);
      c.start = (origStart.get(id) as Ticks) + d;
      attachToTrack(p, c, t.id);
    }
    resolveMoved(p, group, ctx);
    moveOnOwnTracks(p, rest, delta, ctx);
    normalize(p);
    return ok();
  }

  const toMagneticMain = p.editor.magnet && (target ? target.id === mainId : ids.some((id) => p.clips[id].trackId === mainId));
  if (toMagneticMain) {
    const group = target ? ids.filter(isVisualMedia) : ids.filter((id) => p.clips[id].trackId === mainId);
    const rest = ids.filter((id) => !group.includes(id));
    if (group.length) {
      const sorted = [...group].sort((x, y) => (origStart.get(x) as Ticks) - (origStart.get(y) as Ticks));
      const first = p.clips[sorted[0]];
      const slot = a.insertIndex ?? mainSlotAt(p, Math.max(0, first.start + delta), group);
      const m = mainOf(p);
      withRipple(p, ctx, () => {
        for (const id of group) detachFromTrack(p, id);
        const at = Math.min(Math.max(0, slot), m.clipIds.length);
        m.clipIds.splice(at, 0, ...sorted);
        for (const id of sorted) p.clips[id].trackId = m.id;
      }, ids);
    }
    moveOnOwnTracks(p, rest, delta, ctx);
    normalize(p);
    return ok();
  }

  if (target) {
    const group = ids.filter((id) => TRACK_ACCEPTS[target.kind].includes(p.clips[id].type));
    const rest = ids.filter((id) => !group.includes(id));
    const fromMain = group.filter((id) => isMagneticMain(p, p.clips[id].trackId));
    if (fromMain.length) withRipple(p, ctx, () => { for (const id of fromMain) detachFromTrack(p, id); }, ids);
    const minStart = group.length ? Math.min(...group.map((id) => origStart.get(id) as Ticks)) : 0;
    const d = Math.max(delta, -minStart);
    for (const id of group) {
      const c = p.clips[id];
      detachFromTrack(p, id);
      c.start = (origStart.get(id) as Ticks) + d;
      attachToTrack(p, c, target.id);
    }
    resolveMoved(p, group, ctx);
    moveOnOwnTracks(p, rest, delta, ctx);
    normalize(p);
    return ok();
  }

  moveOnOwnTracks(p, ids, delta, ctx);
  normalize(p);
  return ok();
};

/* ───────── trim ───────── */

export interface TrimClipArgs { clipId: ID; edge: 'start' | 'end'; to: Ticks }

export function trimOne(p: Project, c: Clip, edge: 'start' | 'end', toRaw: Ticks, ctx: CommandCtx): void {
  const tpf = tpfOf(p);
  const fps = p.canvas.fps;
  const to = frameRound(toRaw, fps);
  const magnetic = isMagneticMain(p, c.trackId);
  const rate = rateOf(c);
  const asset = c.type === 'video' || c.type === 'audio' ? p.assets[c.assetId] : undefined;
  const siblings = p.tracks[c.trackId].clipIds.map((id) => p.clips[id]).filter((x) => x && x.id !== c.id);
  if (edge === 'start') {
    let d = to - c.start;
    const maxD = c.duration - tpf;
    let minD = -Infinity;
    if (c.type === 'video' || c.type === 'audio') minD = Math.max(minD, -frameFloor(c.sourceIn / rate, fps));
    if (!magnetic) {
      minD = Math.max(minD, -c.start);
      const prevEnd = Math.max(0, ...siblings.filter((x) => x.start < c.start).map((x) => x.start + x.duration));
      minD = Math.max(minD, prevEnd - c.start);
    }
    d = Math.min(maxD, Math.max(minD, d));
    if (!d) return;
    const apply = () => {
      if (!magnetic) c.start += d;
      c.duration -= d;
      if (c.type === 'video' || c.type === 'audio') c.sourceIn = Math.max(0, Math.round(c.sourceIn + d * rate));
      shiftKeys(c, d);
    };
    if (magnetic) withRipple(p, ctx, apply); else apply();
  } else {
    let dur = to - c.start;
    let maxDur = Infinity;
    if (asset && (c.type === 'video' || c.type === 'audio')) maxDur = Math.max(tpf, frameFloor((asset.duration + tpf * 0.5 - c.sourceIn) / rate, fps));
    if (!magnetic) {
      const next = siblings.filter((x) => x.start >= c.start + 1).map((x) => x.start);
      if (next.length) maxDur = Math.min(maxDur, Math.min(...next) - c.start);
    }
    dur = Math.max(tpf, Math.min(maxDur, dur));
    if (dur === c.duration) return;
    const apply = () => { c.duration = dur; };
    if (magnetic) withRipple(p, ctx, apply); else apply();
  }
}

/** Trim an edge to timeline time `to` (clamped to media bounds, neighbours, 1 frame). Ripples on the magnetic main track. */
export const trimClip: Command<TrimClipArgs> = (p, a, ctx) => {
  const c = p.clips[a.clipId];
  if (!unlocked(p, c)) return fail('Clip not found or locked');
  trimOne(p, c, a.edge, a.to, ctx);
  normalize(p);
  return ok();
};

/* ───────── split ───────── */

export interface SplitClipsArgs { clipIds: ID[] | 'auto' | 'all'; at: Ticks }

function partitionKeys(keys: Keyframe[], L: Ticks, ctx: CommandCtx): { left: Keyframe[]; right: Keyframe[] } {
  const left = keys.filter((k) => k.t < L).map((k) => ({ ...k }));
  const right = keys.filter((k) => k.t > L).map((k) => ({ ...k, id: ctx.newId(), t: k.t - L }));
  const exact = keys.find((k) => k.t === L);
  if (exact) {
    left.push({ ...exact });
    right.unshift({ ...exact, id: ctx.newId(), t: 0 });
  } else {
    const v = evalTrack(keys, L);
    const prev = [...keys].reverse().find((k) => k.t < L);
    left.push({ id: ctx.newId(), t: L, v, ease: 'linear' });
    right.unshift({ id: ctx.newId(), t: 0, v, ease: prev ? prev.ease : 'linear' });
  }
  return { left, right };
}

function splitOne(p: Project, c: Clip, at: Ticks, ctx: CommandCtx): ID {
  const L = at - c.start;
  const right = cloneClip(c, ctx);
  right.start = at;
  right.duration = c.duration - L;
  if ((right.type === 'video' || right.type === 'audio') && (c.type === 'video' || c.type === 'audio')) {
    right.sourceIn = Math.round(c.sourceIn + L * c.speed.rate);
  }
  // Keyframes: `right` already carries remapped effect paths (same key order); partition from the original.
  const leftMap: KeyframeMap = {};
  const rightMap: KeyframeMap = {};
  const rightPaths = Object.keys(right.keyframes);
  Object.entries(c.keyframes).forEach(([prop, keys], i) => {
    if (!keys || !keys.length) return;
    const { left, right: r } = partitionKeys(JSON.parse(JSON.stringify(keys)) as Keyframe[], L, ctx);
    leftMap[prop as AnimProp] = left;
    rightMap[(rightPaths[i] ?? prop) as AnimProp] = r;
  });
  c.keyframes = leftMap;
  right.keyframes = rightMap;
  c.duration = L;
  if ('anim' in c && 'anim' in right) {
    c.anim.out = null;
    right.anim.in = null;
    if (c.anim.combo) { c.anim.combo = null; right.anim.combo = null; }
  }
  if ('fadeIn' in c && 'fadeIn' in right) { c.fadeOut = 0; right.fadeIn = 0; }
  for (const tr of Object.values(p.transitions)) if (tr.fromClipId === c.id) tr.fromClipId = right.id;
  p.clips[right.id] = right;
  const t = p.tracks[c.trackId];
  t.clipIds.splice(t.clipIds.indexOf(c.id) + 1, 0, right.id);
  return right.id;
}

function resolveSplitTargets(p: Project, sel: ID[] | 'auto' | 'all', at: Ticks, ctx: CommandCtx): Clip[] {
  const inside = (c: Clip | undefined): c is Clip => unlocked(p, c) && c.start < at && at < c.start + c.duration;
  if (Array.isArray(sel)) return sel.map((id) => p.clips[id]).filter(inside);
  if (sel === 'all') return Object.values(p.clips).filter(inside);
  const selected = (ctx.selection ?? []).map((id) => p.clips[id]).filter(inside);
  if (selected.length) return selected;
  for (let i = p.visualTrackOrder.length - 1; i >= 0; i--) {
    const hit = p.tracks[p.visualTrackOrder[i]].clipIds.map((id) => p.clips[id]).find(inside);
    if (hit) return [hit];
  }
  for (const tid of p.audioTrackOrder) {
    const hit = p.tracks[tid].clipIds.map((id) => p.clips[id]).find(inside);
    if (hit) return [hit];
  }
  return [];
}

/** Split at `at`. 'auto' = selected clips under the playhead, else the top-most visual clip under it (else audio);
 *  'all' = every unlocked clip under it. createdIds = the right halves. */
export const splitClips: Command<SplitClipsArgs> = (p, a, ctx) => {
  const at = frameRound(a.at, p.canvas.fps);
  const targets = resolveSplitTargets(p, a.clipIds, at, ctx);
  if (!targets.length) return fail('No clip under the playhead');
  const created = targets.map((c) => splitOne(p, c, at, ctx));
  normalize(p);
  return ok(created);
};

/* ───────── delete ───────── */

export interface DeleteClipsArgs { clipIds: ID[]; ripple?: boolean }

/** Delete clips + their transitions. Ripples on the magnetic main track; `ripple` closes gaps on other tracks. */
export const deleteClips: Command<DeleteClipsArgs> = (p, a, ctx) => {
  const ids = a.clipIds.filter((id) => unlocked(p, p.clips[id]));
  if (!ids.length) return fail('Nothing to delete');
  dropTransitionsOf(p, ids);
  const mainId = p.visualTrackOrder[0];
  const onMain = ids.filter((id) => p.clips[id].trackId === mainId);
  const magnetic = p.editor.magnet && onMain.length > 0;
  if (magnetic) withRipple(p, ctx, () => { for (const id of onMain) detachFromTrack(p, id); }, ids);
  const others = ids.filter((id) => !(magnetic && onMain.includes(id)));
  if (a.ripple) {
    const byTrack = new Map<ID, Clip[]>();
    for (const id of others) {
      const c = p.clips[id];
      byTrack.set(c.trackId, [...(byTrack.get(c.trackId) ?? []), c]);
    }
    for (const [tid, del] of byTrack) {
      const delSet = new Set(del.map((c) => c.id));
      for (const id of p.tracks[tid].clipIds) {
        if (delSet.has(id)) continue;
        const c = p.clips[id];
        const shift = del.filter((d) => d.start + d.duration <= c.start).reduce((s, d) => s + d.duration, 0);
        c.start -= shift;
      }
    }
  }
  for (const id of others) detachFromTrack(p, id);
  for (const id of ids) delete p.clips[id];
  normalize(p);
  return ok();
};

export interface DeleteSideArgs { at: Ticks; clipIds?: ID[] }

function sideTargets(p: Project, a: DeleteSideArgs, ctx: CommandCtx): Clip[] {
  const at = frameRound(a.at, p.canvas.fps);
  const inside = (c: Clip | undefined): c is Clip => unlocked(p, c) && c.start < at && at < c.start + c.duration;
  const sel = (a.clipIds ?? ctx.selection ?? []).map((id) => p.clips[id]).filter(inside);
  if (sel.length) return sel;
  const m = mainOf(p).clipIds.map((id) => p.clips[id]).find(inside);
  return m ? [m] : [];
}

function deleteSide(edge: 'start' | 'end'): Command<DeleteSideArgs> {
  return (p, a, ctx): CommandResult => {
    const targets = sideTargets(p, a, ctx);
    if (!targets.length) return fail('No clip under the playhead');
    for (const c of targets) trimOne(p, c, edge, a.at, ctx);
    normalize(p);
    return ok();
  };
}
/** Q: delete [clip.start, t) — a left trim to t (ripples on the magnetic main track). */
export const deleteLeft: Command<DeleteSideArgs> = deleteSide('start');
/** W: delete [t, clip.end) — a right trim to t. */
export const deleteRight: Command<DeleteSideArgs> = deleteSide('end');

/* ───────── duplicate / paste ───────── */

export interface DuplicateClipsArgs { clipIds: ID[] }

/** Main track (magnet ON): copy inserted right after the original. Elsewhere: right after on the same track if
 *  free, else on a new track above. createdIds = the copies. */
export const duplicateClips: Command<DuplicateClipsArgs> = (p, a, ctx) => {
  const ids = a.clipIds.filter((id) => unlocked(p, p.clips[id])).sort((x, y) => p.clips[x].start - p.clips[y].start);
  if (!ids.length) return fail('Nothing to duplicate');
  const created: ID[] = [];
  for (const id of ids) {
    const c = p.clips[id];
    const copy = cloneClip(c, ctx);
    if (isMagneticMain(p, c.trackId)) {
      const m = mainOf(p);
      insertIntoMain(p, copy, 0, ctx, m.clipIds.indexOf(c.id) + 1);
    } else {
      copy.start = c.start + c.duration;
      if (isTrackFree(p, c.trackId, copy.start, copy.start + copy.duration)) attachToTrack(p, copy, c.trackId);
      else {
        const kind = kindForClipType(c.type);
        const t = createTrackAt(p, kind, kind === 'audio' ? { below: c.trackId } : { above: c.trackId }, ctx);
        attachToTrack(p, copy, t.id);
      }
    }
    created.push(copy.id);
  }
  normalize(p);
  return ok(created);
};

export interface PasteClipsArgs { clips: Clip[]; at: Ticks }

/** Paste deep clones at `at` on their source tracks (overlap rule); main-track media inserts at the nearest cut. */
export const pasteClips: Command<PasteClipsArgs> = (p, a, ctx) => {
  const src = (a.clips ?? []).filter((c) => !!c && (!('assetId' in c) || !!p.assets[c.assetId]));
  if (!src.length) return fail('Nothing to paste');
  const at = snapT(p, a.at);
  const minStart = Math.min(...src.map((c) => c.start));
  const mainId = p.visualTrackOrder[0];
  let slot: number | null = null;
  const created: ID[] = [];
  for (const c of [...src].sort((x, y) => x.start - y.start)) {
    const copy = cloneClip(c, ctx);
    copy.start = at + (c.start - minStart);
    const srcTrack = p.tracks[c.trackId];
    const isMedia = copy.type === 'video' || copy.type === 'image';
    if (isMedia && p.editor.magnet && (c.trackId === mainId || !srcTrack)) {
      if (slot === null) slot = mainSlotAt(p, at);
      insertIntoMain(p, copy, at, ctx, slot);
      slot++;
    } else {
      placeClip(p, copy, srcTrack && TRACK_ACCEPTS[srcTrack.kind].includes(copy.type) ? srcTrack.id : null, ctx);
    }
    created.push(copy.id);
  }
  normalize(p);
  return ok(created);
};

/* ───────── speed ───────── */

export interface SetSpeedArgs { clipId: ID; rate: number; preservePitch?: boolean }

/** Keeps sourceIn/sourceOut, rescales duration and keyframe times; ripples on the magnetic main track. */
export const setSpeed: Command<SetSpeedArgs> = (p, a, ctx) => {
  const c = p.clips[a.clipId];
  if (!unlocked(p, c) || (c.type !== 'video' && c.type !== 'audio')) return fail('Speed applies to video/audio clips');
  const fps = p.canvas.fps;
  const tpf = tpfOf(p);
  const rate = Math.min(100, Math.max(0.1, Number.isFinite(a.rate) ? a.rate : 1));
  const old = c.speed.rate;
  const asset = p.assets[c.assetId];
  let dur = Math.max(tpf, frameRound((c.duration * old) / rate, fps));
  if (asset && c.sourceIn + dur * rate > asset.duration + tpf) dur = Math.max(tpf, frameFloor((asset.duration + tpf - c.sourceIn) / rate, fps));
  const ratio = old / rate;
  const apply = () => {
    c.speed.rate = rate;
    if (a.preservePitch !== undefined) c.speed.preservePitch = a.preservePitch;
    c.duration = dur;
    for (const keys of Object.values(c.keyframes)) for (const k of keys ?? []) k.t = Math.round(k.t * ratio);
  };
  if (isMagneticMain(p, c.trackId)) withRipple(p, ctx, apply);
  else { apply(); resolveMoved(p, [c.id], ctx); }
  normalize(p);
  return ok();
};
