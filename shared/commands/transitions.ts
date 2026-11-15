// shared/commands/transitions.ts — W1. Transitions on cuts between adjacent clips of one video track.
import type { Ease, EffectParamValue, ID, Project, Ticks, Transition } from '../model/types.ts';
import { frameFloor, frameRound, secToTicks } from '../time.ts';
import { cutsOnTrack } from '../model/selectors.ts';
import type { Command, CommandCtx } from './types.ts';
import { fail, ok } from './types.ts';
import { normalize } from './normalize.ts';
import { transitionInfo } from './catalog-bridge.ts';

function durationRange(p: Project, fromId: ID, toId: ID): { min: Ticks; max: Ticks } {
  const a = p.clips[fromId], b = p.clips[toId];
  const min = frameRound(secToTicks(0.1), p.canvas.fps);
  const max = frameFloor(Math.min(secToTicks(5), a.duration, b.duration), p.canvas.fps);
  return { min, max };
}

function setOnCut(p: Project, trackId: ID, fromClipId: ID, toClipId: ID, type: string, duration: Ticks | undefined, ctx: CommandCtx): ID | null {
  const a = p.clips[fromClipId], b = p.clips[toClipId];
  const track = p.tracks[trackId];
  if (!a || !b || !track || track.kind !== 'video' || a.trackId !== trackId || b.trackId !== trackId) return null;
  if (a.start + a.duration !== b.start) return null;
  const { min, max } = durationRange(p, fromClipId, toClipId);
  if (max < min) return null;
  const d = Math.min(max, Math.max(min, frameRound(duration ?? secToTicks(ctx.settings.transitionSec), p.canvas.fps)));
  for (const tr of Object.values(p.transitions)) {
    if (tr.fromClipId === fromClipId || tr.toClipId === toClipId) delete p.transitions[tr.id];
  }
  const info = transitionInfo(type);
  const t: Transition = { id: ctx.newId(), trackId, fromClipId, toClipId, type, duration: d, ease: info.ease, params: { ...info.params } };
  p.transitions[t.id] = t;
  return t.id;
}

export interface AddTransitionArgs { trackId: ID; fromClipId: ID; toClipId: ID; type: string; duration?: Ticks }
/** Adds (or replaces) the transition on the cut between two adjacent clips. createdIds = [transitionId]. */
export const addTransition: Command<AddTransitionArgs> = (p, a, ctx) => {
  if (p.tracks[a.trackId]?.locked) return fail('Track is locked');
  const id = setOnCut(p, a.trackId, a.fromClipId, a.toClipId, a.type, a.duration, ctx);
  if (!id) return fail('Transitions go between two adjacent clips on a video track');
  normalize(p);
  return ok([id]);
};

export interface UpdateTransitionArgs {
  transitionId: ID;
  patch: Partial<{ type: string; duration: Ticks; ease: Ease; params: Record<string, EffectParamValue> }>;
}
export const updateTransition: Command<UpdateTransitionArgs> = (p, a) => {
  const tr = p.transitions[a.transitionId];
  if (!tr) return fail('Transition not found');
  if (a.patch.type && a.patch.type !== tr.type) {
    const info = transitionInfo(a.patch.type);
    tr.type = a.patch.type;
    tr.params = { ...info.params };
    tr.ease = info.ease;
  }
  if (a.patch.params) tr.params = { ...tr.params, ...a.patch.params };
  if (a.patch.ease) tr.ease = a.patch.ease;
  if (a.patch.duration !== undefined) {
    const { min, max } = durationRange(p, tr.fromClipId, tr.toClipId);
    tr.duration = Math.min(max, Math.max(min, frameRound(a.patch.duration, p.canvas.fps)));
  }
  normalize(p);
  return ok();
};

export interface RemoveTransitionArgs { transitionId: ID }
export const removeTransition: Command<RemoveTransitionArgs> = (p, a) => {
  if (!p.transitions[a.transitionId]) return fail('Transition not found');
  delete p.transitions[a.transitionId];
  normalize(p);
  return ok();
};

export interface ApplyTransitionToAllArgs { trackId: ID; type: string; duration?: Ticks }
/** Same type and duration on every cut of the track. */
export const applyTransitionToAll: Command<ApplyTransitionToAllArgs> = (p, a, ctx) => {
  if (!p.tracks[a.trackId]) return fail('Track not found');
  const created: ID[] = [];
  for (const cut of cutsOnTrack(p, a.trackId)) {
    const id = setOnCut(p, a.trackId, cut.fromClipId, cut.toClipId, a.type, a.duration, ctx);
    if (id) created.push(id);
  }
  if (!created.length) return fail('No cuts on this track');
  normalize(p);
  return ok(created);
};
