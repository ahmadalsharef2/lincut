// shared/model/selectors.ts — W1. Pure read-only queries over a Project (SPEC §6.4).
import type { Clip, ClipType, ID, Project, Ticks, Track, TrackKind } from './types.ts';

export const clipEnd = (c: Pick<Clip, 'start' | 'duration'>): Ticks => c.start + c.duration;

export const KIND_FOR_CLIP_TYPE: Readonly<Record<ClipType, TrackKind>> = {
  video: 'video', image: 'video', audio: 'audio', text: 'text', sticker: 'sticker',
  effect: 'effect', filter: 'filter', adjustment: 'adjustment',
};
export const kindForClipType = (t: ClipType): TrackKind => KIND_FOR_CLIP_TYPE[t];

export function mainTrack(p: Project): Track {
  return p.tracks[p.visualTrackOrder[0]];
}
export const mainTrackId = (p: Project): ID => p.visualTrackOrder[0];

/** Visual tracks bottom → top, then audio tracks top → bottom. */
export function allTrackIds(p: Project): ID[] {
  return [...p.visualTrackOrder, ...p.audioTrackOrder];
}

export function trackClips(p: Project, trackId: ID): Clip[] {
  const t = p.tracks[trackId];
  if (!t) return [];
  const out: Clip[] = [];
  for (const id of t.clipIds) { const c = p.clips[id]; if (c) out.push(c); }
  return out;
}

export function projectDuration(p: Project): Ticks {
  let end = 0;
  for (const c of Object.values(p.clips)) end = Math.max(end, c.start + c.duration);
  return end;
}

/** Clips with start ≤ t < end, in track render order (visual bottom → top, then audio). */
export function clipsAt(p: Project, t: Ticks): Clip[] {
  const out: Clip[] = [];
  for (const tid of allTrackIds(p)) {
    for (const c of trackClips(p, tid)) if (c.start <= t && t < c.start + c.duration) out.push(c);
  }
  return out;
}

export function clipUnderPlayhead(p: Project, trackId: ID, t: Ticks): Clip | null {
  for (const c of trackClips(p, trackId)) if (c.start <= t && t < c.start + c.duration) return c;
  return null;
}

export interface Cut { fromClipId: ID; toClipId: ID; time: Ticks }

/** Adjacent clip pairs (a.end === b.start) on a track. */
export function cutsOnTrack(p: Project, trackId: ID): Cut[] {
  const cl = trackClips(p, trackId);
  const out: Cut[] = [];
  for (let i = 0; i + 1 < cl.length; i++) {
    const a = cl[i], b = cl[i + 1];
    if (a.start + a.duration === b.start) out.push({ fromClipId: a.id, toClipId: b.id, time: b.start });
  }
  return out;
}

/** Timeline times worth snapping to: 0, the playhead, every clip edge (except `excludeIds`), markers and
 *  audio beat markers mapped into timeline time. Sorted, unique. */
export function snapCandidates(p: Project, excludeIds: readonly ID[], playhead: Ticks): Ticks[] {
  const ex = new Set(excludeIds);
  const set = new Set<Ticks>([0, playhead]);
  for (const c of Object.values(p.clips)) {
    if (ex.has(c.id)) continue;
    set.add(c.start);
    set.add(c.start + c.duration);
    if (c.type === 'audio' && c.beats.length) {
      const rate = c.speed.rate || 1;
      for (const b of c.beats) {
        const tl = c.start + (b - c.sourceIn) / rate;
        if (tl >= c.start && tl <= c.start + c.duration) set.add(Math.round(tl));
      }
    }
  }
  for (const m of p.markers) set.add(m.time);
  return [...set].sort((a, b) => a - b);
}

/** Nearest clip boundary on a (main) track to t. `index` is the insertion slot: 0 = before the first clip,
 *  n = after the last. Boundaries are [first.start (or 0), each clip end]. */
export function nearestCut(p: Project, track: ID | Track, t: Ticks): { index: number; time: Ticks } {
  const tid = typeof track === 'string' ? track : track.id;
  const cl = trackClips(p, tid);
  if (cl.length === 0) return { index: 0, time: 0 };
  let best = { index: 0, time: cl[0].start };
  let bestD = Math.abs(t - cl[0].start);
  for (let i = 0; i < cl.length; i++) {
    const e = cl[i].start + cl[i].duration;
    const d = Math.abs(t - e);
    if (d < bestD) { best = { index: i + 1, time: e }; bestD = d; }
  }
  return best;
}

/** Ids of clips that use the asset (media clips and image stickers). */
export function clipsUsingAsset(p: Project, assetId: ID): ID[] {
  const out: ID[] = [];
  for (const c of Object.values(p.clips)) {
    if ((c.type === 'video' || c.type === 'image' || c.type === 'audio') && c.assetId === assetId) out.push(c.id);
    else if (c.type === 'sticker' && c.source.kind === 'image' && c.source.assetId === assetId) out.push(c.id);
  }
  return out;
}

/** How many places reference the asset (clips, image background, image cover). 0 = unused. */
export function assetUsage(p: Project, assetId: ID): number {
  let n = clipsUsingAsset(p, assetId).length;
  if (p.canvas.background.kind === 'image' && p.canvas.background.assetId === assetId) n++;
  if (p.cover && p.cover.kind === 'image' && p.cover.assetId === assetId) n++;
  return n;
}

/** True when [start, end) overlaps no clip on the track (ignoring `excludeIds`). */
export function isTrackFree(p: Project, trackId: ID, start: Ticks, end: Ticks, excludeIds: readonly ID[] = []): boolean {
  const t = p.tracks[trackId];
  if (!t) return false;
  for (const id of t.clipIds) {
    if (excludeIds.includes(id)) continue;
    const c = p.clips[id];
    if (!c) continue;
    if (c.start < end && start < c.start + c.duration) return false;
  }
  return true;
}

/** Where a new clip of `kind` covering [at, at+dur) should go (SPEC §6.3 overlap rule).
 *  With `preferTrackId`: that track if free, else the nearest same-kind track above it with free space.
 *  Without: visual kinds → the top-most same-kind track with free space; audio → the first audio track with
 *  free space. Returns null when a new track must be created. Never returns the main track unless preferred. */
export function trackForDrop(p: Project, kind: TrackKind, at: Ticks, dur: Ticks, preferTrackId?: ID, excludeIds: readonly ID[] = []): ID | null {
  const end = at + dur;
  const pref = preferTrackId ? p.tracks[preferTrackId] : undefined;
  if (pref && pref.kind === kind && !pref.locked) {
    if (isTrackFree(p, pref.id, at, end, excludeIds)) return pref.id;
    if (kind === 'audio') {
      const i = p.audioTrackOrder.indexOf(pref.id);
      for (let j = i + 1; j < p.audioTrackOrder.length; j++) {
        const t = p.tracks[p.audioTrackOrder[j]];
        if (t && !t.locked && isTrackFree(p, t.id, at, end, excludeIds)) return t.id;
      }
      return null;
    }
    const i = p.visualTrackOrder.indexOf(pref.id);
    for (let j = i + 1; j < p.visualTrackOrder.length; j++) {
      const t = p.tracks[p.visualTrackOrder[j]];
      if (t && t.kind === kind && !t.locked && isTrackFree(p, t.id, at, end, excludeIds)) return t.id;
    }
    return null;
  }
  if (kind === 'audio') {
    for (const id of p.audioTrackOrder) {
      const t = p.tracks[id];
      if (t && !t.locked && isTrackFree(p, id, at, end, excludeIds)) return id;
    }
    return null;
  }
  for (let j = p.visualTrackOrder.length - 1; j >= 1; j--) {
    const t = p.tracks[p.visualTrackOrder[j]];
    if (t && t.kind === kind && !t.locked && isTrackFree(p, t.id, at, end, excludeIds)) return t.id;
  }
  return null;
}

export function transitionAtCut(p: Project, fromClipId: ID, toClipId: ID): ID | null {
  for (const tr of Object.values(p.transitions)) if (tr.fromClipId === fromClipId && tr.toClipId === toClipId) return tr.id;
  return null;
}

/** Transitions touching a clip (as outgoing or incoming). */
export function transitionsOfClip(p: Project, clipId: ID): ID[] {
  return Object.values(p.transitions).filter((t) => t.fromClipId === clipId || t.toClipId === clipId).map((t) => t.id);
}

/** Track a clip lives on, or undefined. */
export const trackOfClip = (p: Project, clipId: ID): Track | undefined => {
  const c = p.clips[clipId];
  return c ? p.tracks[c.trackId] : undefined;
};

export const isMainClip = (p: Project, clipId: ID): boolean => p.clips[clipId]?.trackId === p.visualTrackOrder[0];

export const isProjectEmpty = (p: Project | null | undefined): boolean => !p || Object.keys(p.clips).length === 0;
