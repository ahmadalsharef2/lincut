// shared/commands/project.ts — W1. Assets, canvas, tracks, project name, cover, markers.
import type { CanvasSettings, ID, Marker, MarkerColor, MediaAsset, Project, Ticks, Track } from '../model/types.ts';
import { FPS_PRESETS } from '../time.ts';
import { ASPECT_RATIOS, aspectForDims, dimsForRatio } from '../model/defaults.ts';
import { assetUsage } from '../model/selectors.ts';
import type { Command } from './types.ts';
import { fail, ok } from './types.ts';
import { normalize } from './normalize.ts';
import { snapT } from './timeline.ts';

/* ───────── assets ───────── */

export interface AddAssetsArgs { assets: MediaAsset[] }
/** Adds assets, skipping ones already present (same id, or same fingerprint + path). createdIds = added ids. */
export const addAssets: Command<AddAssetsArgs> = (p, a) => {
  const created: ID[] = [];
  for (const asset of a.assets ?? []) {
    if (!asset || !asset.id || p.assets[asset.id]) continue;
    if (Object.values(p.assets).some((e) => e.fingerprint === asset.fingerprint && e.path === asset.path)) continue;
    p.assets[asset.id] = JSON.parse(JSON.stringify(asset)) as MediaAsset;
    created.push(asset.id);
  }
  normalize(p);
  return ok(created);
};

export interface RemoveAssetArgs { assetId: ID }
/** Fails while the asset is used by a clip, the background or the cover. */
export const removeAsset: Command<RemoveAssetArgs> = (p, a) => {
  if (!p.assets[a.assetId]) return fail('Asset not found');
  if (assetUsage(p, a.assetId) > 0) return fail('Asset is used in the timeline');
  delete p.assets[a.assetId];
  normalize(p);
  return ok();
};

export interface RelinkAssetArgs { assetId: ID; path: string; size: number; mtimeMs: number }
export const relinkAsset: Command<RelinkAssetArgs> = (p, a) => {
  const asset = p.assets[a.assetId];
  if (!asset) return fail('Asset not found');
  asset.path = a.path;
  asset.size = a.size;
  asset.mtimeMs = a.mtimeMs;
  asset.name = a.path.split(/[\\/]/).pop() || asset.name;
  normalize(p);
  return ok();
};

/* ───────── canvas ───────── */

export interface SetCanvasArgs { patch: Partial<CanvasSettings> }
/** Aspect changes recompute W/H (short side 1080) and keep transforms. Any explicit change stops adaptation. */
export const setCanvas: Command<SetCanvasArgs> = (p, a) => {
  const c = p.canvas;
  const pa = a.patch;
  if (pa.aspect && pa.aspect !== 'custom') {
    if (pa.aspect === 'original') {
      const first = p.tracks[p.visualTrackOrder[0]].clipIds.map((id) => p.clips[id])
        .find((x) => x && (x.type === 'video' || x.type === 'image'));
      const asset = first && (first.type === 'video' || first.type === 'image') ? p.assets[first.assetId] : undefined;
      if (asset?.video && asset.video.width > 0 && asset.video.height > 0) {
        const d = dimsForRatio(asset.video.width / asset.video.height);
        c.width = d.width; c.height = d.height;
      }
      c.aspect = 'original';
    } else if (pa.aspect in ASPECT_RATIOS) {
      const d = dimsForRatio(ASPECT_RATIOS[pa.aspect as keyof typeof ASPECT_RATIOS]);
      c.width = d.width; c.height = d.height; c.aspect = pa.aspect;
    }
    c.adapted = false;
  } else if (pa.aspect === 'custom' || pa.width !== undefined || pa.height !== undefined) {
    const ev = (n: number) => Math.min(8192, Math.max(64, Math.round(n / 2) * 2));
    if (pa.width !== undefined) c.width = ev(pa.width);
    if (pa.height !== undefined) c.height = ev(pa.height);
    const matched = aspectForDims(c.width, c.height);
    c.aspect = pa.aspect === 'custom' || matched === 'original' ? 'custom' : matched;
    c.adapted = false;
  }
  if (pa.fps) {
    const want = pa.fps;
    const preset = FPS_PRESETS.find((f) => f.num * want.den === want.num * f.den);
    if (!preset) return fail('Unsupported frame rate');
    c.fps = { num: preset.num, den: preset.den };
    c.adapted = false;
  }
  if (pa.background) {
    if (pa.background.kind === 'image' && !p.assets[pa.background.assetId]) return fail('Unknown background image');
    c.background = JSON.parse(JSON.stringify(pa.background));
  }
  if (pa.adapted !== undefined) c.adapted = pa.adapted;
  normalize(p); // re-aligns clips to a new frame grid
  return ok();
};

/* ───────── tracks ───────── */

export interface SetTrackFlagsArgs { trackId: ID; locked?: boolean; hidden?: boolean; muted?: boolean; height?: Track['height']; name?: string }
export const setTrackFlags: Command<SetTrackFlagsArgs> = (p, a) => {
  const t = p.tracks[a.trackId];
  if (!t) return fail('Track not found');
  if (a.locked !== undefined) t.locked = a.locked;
  if (a.hidden !== undefined) t.hidden = a.hidden;
  if (a.muted !== undefined) t.muted = a.muted;
  if (a.height !== undefined) t.height = a.height;
  if (a.name !== undefined && a.name.trim()) t.name = a.name.trim().slice(0, 64);
  normalize(p);
  return ok();
};

/* ───────── project ───────── */

export interface RenameProjectArgs { name: string }
export const renameProject: Command<RenameProjectArgs> = (p, a) => {
  const name = (a.name ?? '').trim().slice(0, 120);
  if (!name) return fail('Name cannot be empty');
  p.name = name;
  normalize(p);
  return ok();
};

export interface SetCoverArgs { cover: Project['cover'] }
export const setCoverSettings: Command<SetCoverArgs> = (p, a) => {
  p.cover = a.cover ? JSON.parse(JSON.stringify(a.cover)) : null;
  normalize(p);
  return ok();
};

/* ───────── markers ───────── */

export interface AddMarkerArgs { time: Ticks; color?: MarkerColor; label?: string }
export const addMarker: Command<AddMarkerArgs> = (p, a, ctx) => {
  const m: Marker = { id: ctx.newId(), time: snapT(p, a.time), color: a.color ?? 'blue', label: a.label ?? '' };
  p.markers.push(m);
  normalize(p);
  return ok([m.id]);
};

export interface UpdateMarkerArgs { markerId: ID; patch: Partial<Omit<Marker, 'id'>> }
export const updateMarker: Command<UpdateMarkerArgs> = (p, a) => {
  const m = p.markers.find((x) => x.id === a.markerId);
  if (!m) return fail('Marker not found');
  if (a.patch.time !== undefined) m.time = snapT(p, a.patch.time);
  if (a.patch.color) m.color = a.patch.color;
  if (a.patch.label !== undefined) m.label = a.patch.label;
  normalize(p);
  return ok();
};

export interface RemoveMarkerArgs { markerId: ID }
export const removeMarker: Command<RemoveMarkerArgs> = (p, a) => {
  const before = p.markers.length;
  p.markers = p.markers.filter((x) => x.id !== a.markerId);
  if (p.markers.length === before) return fail('Marker not found');
  normalize(p);
  return ok();
};
