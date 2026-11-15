// shared/commands/timeline.ts — W1. Low-level timeline mutations shared by commands:
// track creation, the overlap rule, magnetic main-track relayout and linkage (SPEC §6.3).
import type { Clip, ClipType, ID, Project, Ticks, Track, TrackKind } from '../model/types.ts';
import { frameRound, ticksPerFrame } from '../time.ts';
import { createTrack } from '../model/defaults.ts';
import { isTrackFree, kindForClipType, trackForDrop } from '../model/selectors.ts';
import type { CommandCtx } from './types.ts';

export const tpfOf = (p: Project): Ticks => ticksPerFrame(p.canvas.fps);
export const snapT = (p: Project, t: Ticks): Ticks => Math.max(0, frameRound(t, p.canvas.fps));
export const mainOf = (p: Project): Track => p.tracks[p.visualTrackOrder[0]];
export const isMagneticMain = (p: Project, trackId: ID): boolean => p.editor.magnet && trackId === p.visualTrackOrder[0];
export const end = (c: Clip): Ticks => c.start + c.duration;

const KIND_LABEL: Record<TrackKind, string> = {
  video: 'Video', text: 'Text', sticker: 'Sticker', effect: 'Effect', filter: 'Filter', adjustment: 'Adjustment', audio: 'Audio',
};

function nextTrackName(p: Project, kind: TrackKind): string {
  const label = KIND_LABEL[kind];
  let max = kind === 'video' ? 1 : 0;
  for (const t of Object.values(p.tracks)) {
    if (t.kind !== kind) continue;
    const m = /(\d+)\s*$/.exec(t.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${label} ${max + 1}`;
}

export type TrackPosition = { above: ID } | { below: ID } | 'top' | 'bottom';

/** Create a track of `kind` at a position. Visual tracks never go below the main track. */
export function createTrackAt(p: Project, kind: TrackKind, pos: TrackPosition, ctx: CommandCtx): Track {
  const t = createTrack(kind, nextTrackName(p, kind), false, ctx.newId());
  p.tracks[t.id] = t;
  if (kind === 'audio') {
    const order = p.audioTrackOrder;
    let idx = order.length;
    if (pos === 'top') idx = 0;
    else if (typeof pos === 'object') {
      const ref = 'above' in pos ? pos.above : pos.below;
      const i = order.indexOf(ref);
      if (i >= 0) idx = 'above' in pos ? i : i + 1;
      else idx = 'below' in pos ? 0 : order.length; // relative to a visual track: right under main / bottom
    }
    order.splice(idx, 0, t.id);
  } else {
    const order = p.visualTrackOrder;
    let idx = order.length;
    if (pos === 'bottom') idx = 1;
    else if (typeof pos === 'object') {
      const ref = 'above' in pos ? pos.above : pos.below;
      const i = order.indexOf(ref);
      if (i >= 0) idx = 'above' in pos ? i + 1 : Math.max(1, i);
    }
    order.splice(Math.max(1, idx), 0, t.id);
  }
  return t;
}

/** Insert a clip id into a track's clipIds keeping start order (clip.trackId is set). */
export function attachToTrack(p: Project, clip: Clip, trackId: ID): void {
  const t = p.tracks[trackId];
  clip.trackId = trackId;
  p.clips[clip.id] = clip;
  const ids = t.clipIds.filter((id) => id !== clip.id);
  let i = ids.length;
  while (i > 0 && p.clips[ids[i - 1]] && p.clips[ids[i - 1]].start > clip.start) i--;
  ids.splice(i, 0, clip.id);
  t.clipIds = ids;
}

export function detachFromTrack(p: Project, clipId: ID): void {
  const c = p.clips[clipId];
  if (!c) return;
  const t = p.tracks[c.trackId];
  if (t) t.clipIds = t.clipIds.filter((id) => id !== clipId);
}

const accepts = (t: Track | undefined, type: ClipType) => !!t && kindForClipType(type) === t.kind;

/** Overlap rule: put `clip` (start/duration already set) on `preferTrackId` if free, else the nearest same-kind
 *  track above with free space, else a new track directly above the preferred one. Without a preference: the
 *  default track for the kind (top-most free visual track / first free audio track) or a new top/bottom track. */
export function placeClip(p: Project, clip: Clip, preferTrackId: ID | null, ctx: CommandCtx, excludeIds: readonly ID[] = []): ID {
  const kind = kindForClipType(clip.type);
  const pref = preferTrackId && accepts(p.tracks[preferTrackId], clip.type) && !p.tracks[preferTrackId].locked ? preferTrackId : null;
  const ex = [clip.id, ...excludeIds];
  let tid = trackForDrop(p, kind, clip.start, clip.duration, pref ?? undefined, ex);
  if (!tid) {
    const t = pref ? createTrackAt(p, kind, kind === 'audio' ? { below: pref } : { above: pref }, ctx)
      : createTrackAt(p, kind, kind === 'audio' ? 'bottom' : 'top', ctx);
    tid = t.id;
  }
  attachToTrack(p, clip, tid);
  return tid;
}

/* ───────── magnetic main track ───────── */

/** Pack the main track gaplessly from 0 in its current clipIds order (magnet ON only). */
export function relayoutMain(p: Project): void {
  if (!p.editor.magnet) return;
  const m = mainOf(p);
  let t = 0;
  for (const id of m.clipIds) {
    const c = p.clips[id];
    if (!c) continue;
    c.start = t;
    t += c.duration;
  }
}

export interface LinkSnapshot {
  oldStart: Map<ID, Ticks>;
  /** non-main clip id → host main clip id */
  attached: Map<ID, ID>;
}

/** Record main-track positions and which non-main clips sit on which main clip (start ∈ [host.start, host.end)). */
export function captureLinkage(p: Project, excludeIds: readonly ID[] = []): LinkSnapshot {
  const m = mainOf(p);
  const oldStart = new Map<ID, Ticks>();
  const hosts: Clip[] = [];
  for (const id of m.clipIds) { const c = p.clips[id]; if (c) { oldStart.set(id, c.start); hosts.push(c); } }
  const attached = new Map<ID, ID>();
  if (p.editor.linkage) {
    const ex = new Set(excludeIds);
    for (const c of Object.values(p.clips)) {
      if (c.trackId === m.id || ex.has(c.id)) continue;
      if (p.tracks[c.trackId]?.locked) continue;
      const h = hosts.find((hc) => c.start >= hc.start && c.start < hc.start + hc.duration);
      if (h) attached.set(c.id, h.id);
    }
  }
  return { oldStart, attached };
}

/** Shift attached clips by their host's start delta, then resolve overlaps with the overlap rule. */
export function applyLinkage(p: Project, snap: LinkSnapshot, ctx: CommandCtx): void {
  const moved: ID[] = [];
  for (const [cid, hid] of snap.attached) {
    const c = p.clips[cid], h = p.clips[hid];
    const old = snap.oldStart.get(hid);
    if (!c || !h || old === undefined || h.trackId !== p.visualTrackOrder[0]) continue; // host gone: keep time
    const d = h.start - old;
    if (d === 0) continue;
    c.start = Math.max(0, c.start + d);
    moved.push(cid);
  }
  if (moved.length) resolveMoved(p, moved, ctx);
}

/** After clips changed position, re-sort their tracks and relocate any that now overlap (overlap rule). */
export function resolveMoved(p: Project, moved: readonly ID[], ctx: CommandCtx): void {
  const movedSet = new Set(moved);
  const touched = new Set<ID>();
  for (const id of moved) { const c = p.clips[id]; if (c) touched.add(c.trackId); }
  for (const tid of touched) {
    const t = p.tracks[tid];
    if (!t) continue;
    t.clipIds.sort((a, b) => p.clips[a].start - p.clips[b].start);
  }
  // Process moved clips in start order; a moved clip that overlaps a non-moved (or earlier placed) clip relocates.
  const ordered = [...moved].filter((id) => p.clips[id]).sort((a, b) => p.clips[a].start - p.clips[b].start);
  for (const id of ordered) {
    const c = p.clips[id];
    if (isMagneticMain(p, c.trackId)) continue;
    const others = p.tracks[c.trackId].clipIds.filter((o) => o !== id && (!movedSet.has(o) || ordered.indexOf(o) < ordered.indexOf(id)));
    const free = others.every((o) => { const x = p.clips[o]; return x.start >= c.start + c.duration || x.start + x.duration <= c.start; });
    if (free) continue;
    const from = c.trackId;
    detachFromTrack(p, id);
    const later = ordered.slice(ordered.indexOf(id) + 1);
    placeClip(p, c, from, ctx, later);
  }
}

/** Run a main-track mutation with ripple + linkage: snapshot, mutate, relayout, shift attached clips. */
export function withRipple(p: Project, ctx: CommandCtx, mutate: () => void, excludeIds: readonly ID[] = []): void {
  const snap = captureLinkage(p, excludeIds);
  mutate();
  relayoutMain(p);
  applyLinkage(p, snap, ctx);
}

/** Insertion slot on the main track nearest to t (ignoring `excludeIds`). */
export function mainSlotAt(p: Project, t: Ticks, excludeIds: readonly ID[] = []): number {
  const ids = mainOf(p).clipIds.filter((id) => !excludeIds.includes(id));
  let best = 0;
  let bestD = Infinity;
  let cursor = 0;
  for (let i = 0; i <= ids.length; i++) {
    const d = Math.abs(t - cursor);
    if (d < bestD) { bestD = d; best = i; }
    if (i < ids.length) cursor += p.clips[ids[i]].duration;
  }
  return best;
}

/** Remove transitions that reference any of the clip ids. */
export function dropTransitionsOf(p: Project, clipIds: readonly ID[]): void {
  const s = new Set(clipIds);
  for (const tr of Object.values(p.transitions)) if (s.has(tr.fromClipId) || s.has(tr.toClipId)) delete p.transitions[tr.id];
}

export { isTrackFree };
