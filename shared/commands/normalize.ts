// shared/commands/normalize.ts — W1. Restores the SPEC §5.4 invariants after every command (safety net:
// commands do the semantic work — ripple, linkage, overlap rule — and normalize fixes whatever is left).
import type { AnimProp, Clip, ID, KeyframeTrack, Project, Track } from '../model/types.ts';
import { TRACK_ACCEPTS } from '../model/types.ts';
import { frameFloor, frameRound, secToTicks, ticksPerFrame } from '../time.ts';
import { createTrack, defaultCanvas, defaultEditorPrefs } from '../model/defaults.ts';
import { clampToProp } from '../model/props.ts';
import { kindForClipType } from '../model/selectors.ts';
import { newId } from '../model/ids.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

const sameIds = (a: readonly ID[], b: readonly ID[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Assign only when the contents differ, so immer keeps structural sharing (no spurious patches/re-renders). */
function setIds<K extends string>(obj: Record<K, ID[]>, key: K, next: ID[]): void {
  if (!sameIds(obj[key], next)) obj[key] = next;
}

function sortTrack(p: Project, t: Track) {
  t.clipIds.sort((a, b) => (p.clips[a].start - p.clips[b].start) || (a < b ? -1 : 1));
}

function clampClip(p: Project, c: Clip, tpf: number) {
  c.start = Math.max(0, frameRound(c.start, p.canvas.fps));
  c.duration = Math.max(tpf, frameRound(c.duration, p.canvas.fps));
  if (c.type === 'video' || c.type === 'audio') {
    c.speed.rate = clamp(c.speed.rate, 0.1, 100);
    const a = p.assets[c.assetId];
    if (a && a.duration > 0) {
      c.sourceIn = clamp(Math.round(c.sourceIn), 0, Math.max(0, a.duration - tpf));
      const maxDur = (a.duration + tpf - c.sourceIn) / c.speed.rate;
      if (c.duration > maxDur) c.duration = Math.max(tpf, frameFloor(maxDur, p.canvas.fps));
    } else c.sourceIn = Math.max(0, Math.round(c.sourceIn));
  }
  if ('volumeDb' in c) {
    c.volumeDb = clamp(c.volumeDb, -60, 20);
    c.fadeIn = clamp(Math.round(c.fadeIn), 0, c.duration);
    c.fadeOut = clamp(Math.round(c.fadeOut), 0, c.duration - c.fadeIn);
  }
  if ('opacity' in c) {
    c.opacity = clamp(c.opacity, 0, 1);
    const tr = c.transform;
    tr.scale = clamp(tr.scale, 0.01, 20);
    tr.stretchX = clamp(tr.stretchX, 0.01, 20);
    tr.stretchY = clamp(tr.stretchY, 0.01, 20);
    tr.rotation = clamp(tr.rotation, -3600, 3600);
    if (!Number.isFinite(tr.x)) tr.x = 0;
    if (!Number.isFinite(tr.y)) tr.y = 0;
    const an = c.anim;
    if (an.in) an.in.duration = clamp(Math.round(an.in.duration), 0, c.duration);
    if (an.out) an.out.duration = clamp(Math.round(an.out.duration), 0, c.duration - (an.in?.duration ?? 0));
  }
  if (c.type === 'video' || c.type === 'image') {
    const cr = c.crop;
    cr.l = clamp(cr.l, 0, 0.95); cr.r = clamp(cr.r, 0, 0.95); cr.t = clamp(cr.t, 0, 0.95); cr.b = clamp(cr.b, 0, 0.95);
    if (cr.l + cr.r >= 0.95) cr.r = Math.max(0, 0.949 - cr.l);
    if (cr.t + cr.b >= 0.95) cr.b = Math.max(0, 0.949 - cr.t);
    if (c.filter) c.filter.intensity = clamp(c.filter.intensity, 0, 1);
  }
  if (c.type === 'filter') c.filter.intensity = clamp(c.filter.intensity, 0, 1);
  if (c.type === 'video' || c.type === 'image' || c.type === 'adjustment') {
    const adj = c.adjust as unknown as Record<string, unknown>;
    for (const k of Object.keys(adj)) {
      if (k === 'lut') continue;
      const v = adj[k];
      if (typeof v === 'number') adj[k] = (k === 'fade' || k === 'grain' || k === 'sharpen') ? clamp(v, 0, 1) : clamp(v, -1, 1);
    }
  }
  normalizeKeyframes(c);
}

function normalizeKeyframes(c: Clip) {
  const effIds = new Set<ID>(
    c.type === 'video' || c.type === 'image' ? c.effects.map((e) => e.id) : c.type === 'effect' ? [c.effect.id] : [],
  );
  const map = c.keyframes as Record<string, KeyframeTrack | undefined>;
  for (const prop of Object.keys(map)) {
    const keys = map[prop];
    let drop = !keys || keys.length === 0;
    if (!drop && prop.startsWith('effect.')) drop = !effIds.has(prop.split('.')[1]);
    if (!drop && prop.startsWith('mask.')) drop = !('mask' in c) || !c.mask;
    if (!drop && prop.startsWith('chroma.')) drop = !('chroma' in c) || !c.chroma;
    if (!drop && prop === 'filter.intensity') drop = !('filter' in c) || !c.filter;
    if (!drop && prop === 'volume') drop = !('volumeDb' in c);
    if (!drop && (prop.startsWith('transform.') || prop === 'opacity')) drop = !('transform' in c);
    if (drop) { delete map[prop]; continue; }
    const k = keys as KeyframeTrack;
    k.sort((a, b) => a.t - b.t);
    for (let i = k.length - 1; i > 0; i--) if (Math.round(k[i].t) === Math.round(k[i - 1].t)) k.splice(i - 1, 1);
    for (const key of k) { key.t = Math.round(key.t); key.v = clampToProp(prop as AnimProp, key.v, c); }
  }
}

function ensureTracks(p: Project) {
  // Drop dangling ids from orders, de-duplicate, re-home tracks missing from orders.
  const seen = new Set<ID>();
  const orders = p as unknown as Record<'visualTrackOrder' | 'audioTrackOrder', ID[]>;
  setIds(orders, 'visualTrackOrder', p.visualTrackOrder.filter((id) => {
    const t = p.tracks[id];
    if (!t || t.kind === 'audio' || seen.has(id)) return false;
    seen.add(id); return true;
  }));
  setIds(orders, 'audioTrackOrder', p.audioTrackOrder.filter((id) => {
    const t = p.tracks[id];
    if (!t || t.kind !== 'audio' || seen.has(id)) return false;
    seen.add(id); return true;
  }));
  for (const t of Object.values(p.tracks)) {
    if (seen.has(t.id)) continue;
    if (t.kind === 'audio') p.audioTrackOrder.push(t.id); else p.visualTrackOrder.push(t.id);
  }
  // Exactly one main track at index 0.
  let mainId = p.visualTrackOrder.find((id) => p.tracks[id].isMain && p.tracks[id].kind === 'video');
  if (!mainId) {
    const m = createTrack('video', 'Main', true, newId());
    p.tracks[m.id] = m;
    mainId = m.id;
    p.visualTrackOrder.unshift(m.id);
  }
  const mid = mainId;
  setIds(orders, 'visualTrackOrder', [mid, ...p.visualTrackOrder.filter((id) => id !== mid)]);
  for (const t of Object.values(p.tracks)) t.isMain = t.id === mainId;
}

function ensureClipMembership(p: Project) {
  const listed = new Set<ID>();
  for (const t of Object.values(p.tracks)) {
    setIds(t as unknown as Record<'clipIds', ID[]>, 'clipIds', t.clipIds.filter((id) => {
      const c = p.clips[id];
      if (!c || listed.has(id) || c.trackId !== t.id || !TRACK_ACCEPTS[t.kind].includes(c.type)) return false;
      listed.add(id); return true;
    }));
  }
  for (const c of Object.values(p.clips)) {
    if (listed.has(c.id)) continue;
    let t = p.tracks[c.trackId];
    if (!t || !TRACK_ACCEPTS[t.kind].includes(c.type)) {
      const kind = kindForClipType(c.type);
      const nt = createTrack(kind, kind === 'audio' ? 'Audio' : kind[0].toUpperCase() + kind.slice(1), false, newId());
      p.tracks[nt.id] = nt;
      if (kind === 'audio') p.audioTrackOrder.push(nt.id); else p.visualTrackOrder.push(nt.id);
      t = nt;
      c.trackId = nt.id;
    }
    t.clipIds.push(c.id);
  }
}

function resolveTrackOverlaps(p: Project, t: Track, magnetic: boolean) {
  sortTrack(p, t);
  let cursor = 0;
  for (const id of t.clipIds) {
    const c = p.clips[id];
    if (magnetic || c.start < cursor) c.start = cursor;
    cursor = c.start + c.duration;
  }
}

function normalizeTransitions(p: Project, tpf: number) {
  const minD = Math.max(tpf, frameRound(secToTicks(0.1), p.canvas.fps));
  const cutSeen = new Set<string>();
  for (const tr of Object.values(p.transitions)) {
    const a = p.clips[tr.fromClipId], b = p.clips[tr.toClipId];
    const tk = p.tracks[tr.trackId];
    const key = tr.fromClipId + '>' + tr.toClipId;
    const valid = !!a && !!b && !!tk && tk.kind === 'video' && a.trackId === tr.trackId && b.trackId === tr.trackId
      && a.start + a.duration === b.start && !cutSeen.has(key);
    if (!valid) { delete p.transitions[tr.id]; continue; }
    const max = frameFloor(Math.min(secToTicks(5), a.duration, b.duration), p.canvas.fps);
    if (max < minD) { delete p.transitions[tr.id]; continue; }
    tr.duration = clamp(frameRound(tr.duration, p.canvas.fps), minD, max);
    cutSeen.add(key);
  }
}

/** Bring a project draft back to a valid state (mutates). Idempotent. */
export function normalize(p: Project): void {
  if (!p.canvas || !p.canvas.fps || !(p.canvas.fps.num > 0) || !(p.canvas.fps.den > 0)) p.canvas = { ...defaultCanvas(), ...(p.canvas ?? {}), fps: { num: 30, den: 1 } };
  if (!p.editor) p.editor = defaultEditorPrefs();
  if (!p.tracks) p.tracks = {};
  if (!p.clips) p.clips = {};
  if (!p.transitions) p.transitions = {};
  if (!p.assets) p.assets = {};
  if (!Array.isArray(p.markers)) p.markers = [];
  if (!Array.isArray(p.visualTrackOrder)) p.visualTrackOrder = [];
  if (!Array.isArray(p.audioTrackOrder)) p.audioTrackOrder = [];
  const tpf = ticksPerFrame(p.canvas.fps);
  ensureTracks(p);
  ensureClipMembership(p);
  for (const c of Object.values(p.clips)) clampClip(p, c, tpf);
  const mainId = p.visualTrackOrder[0];
  for (const t of Object.values(p.tracks)) resolveTrackOverlaps(p, t, t.id === mainId && p.editor.magnet);
  // Remove empty non-main tracks.
  for (const t of Object.values(p.tracks)) {
    if (t.isMain || t.clipIds.length > 0) continue;
    delete p.tracks[t.id];
  }
  const orders = p as unknown as Record<'visualTrackOrder' | 'audioTrackOrder', ID[]>;
  setIds(orders, 'visualTrackOrder', p.visualTrackOrder.filter((id) => p.tracks[id]));
  setIds(orders, 'audioTrackOrder', p.audioTrackOrder.filter((id) => p.tracks[id]));
  normalizeTransitions(p, tpf);
  p.markers.sort((a, b) => a.time - b.time);
}
