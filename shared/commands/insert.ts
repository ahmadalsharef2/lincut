// shared/commands/insert.ts — W1. Adding clips (SPEC §6.3 placement rules, adapted canvas).
import type { Clip, ID, Project, StickerSource, TextStyle, Ticks } from '../model/types.ts';
import { fpsToNumber, frameRound, secToTicks, snapFps } from '../time.ts';
import {
  aspectForDims, createAdjustmentClip, createAudioClip, createEffectClip, createEffectInstance, createFilterClip,
  createImageClip, createStickerClip, createTextClip, createVideoClip, dimsForRatio,
} from '../model/defaults.ts';
import { kindForClipType } from '../model/selectors.ts';
import type { Command, CommandCtx } from './types.ts';
import { fail, ok } from './types.ts';
import { normalize } from './normalize.ts';
import { attachToTrack, createTrackAt, mainOf, mainSlotAt, placeClip, snapT, tpfOf, withRipple } from './timeline.ts';
import { effectInfo, filterName } from './catalog-bridge.ts';

export type InsertTarget = { trackId: ID } | 'main' | 'auto' | { newTrack: 'above' | 'below'; relativeTo: ID };
export interface InsertMediaClipArgs { assetId: ID; target: InsertTarget; at: Ticks; sourceIn?: Ticks; sourceOut?: Ticks }

/** Adapt the canvas to the first visual asset on an empty main track (SPEC §6.3 "Adapted canvas"). */
function adaptCanvas(p: Project, assetId: ID): void {
  const a = p.assets[assetId];
  if (!a?.video || !p.canvas.adapted || mainOf(p).clipIds.length > 0) return;
  const { width: w, height: h } = a.video;
  if (w > 0 && h > 0) {
    const d = dimsForRatio(w / h);
    p.canvas.width = d.width;
    p.canvas.height = d.height;
    p.canvas.aspect = aspectForDims(d.width, d.height);
  }
  if (a.kind === 'video' && a.video.fps.num > 0 && a.video.fps.den > 0) {
    p.canvas.fps = snapFps(fpsToNumber(a.video.fps), a.video.isVFR);
  }
  p.canvas.adapted = false;
}

/** Insert a clip into the magnetic main track at the cut nearest to `at` (or at `slot`), with ripple + linkage. */
export function insertIntoMain(p: Project, clip: Clip, at: Ticks, ctx: CommandCtx, slot?: number): void {
  const m = mainOf(p);
  const idx = slot ?? mainSlotAt(p, at);
  withRipple(p, ctx, () => {
    clip.trackId = m.id;
    p.clips[clip.id] = clip;
    m.clipIds.splice(Math.min(Math.max(0, idx), m.clipIds.length), 0, clip.id);
  });
}

export const insertMediaClip: Command<InsertMediaClipArgs> = (p, args, ctx) => {
  const asset = p.assets[args.assetId];
  if (!asset) return fail('Unknown asset');
  const type = asset.kind === 'image' ? 'image' : asset.kind === 'audio' || !asset.video ? 'audio' : 'video';
  const mainId = p.visualTrackOrder[0];
  const target = args.target;
  let trackPref: ID | null = null;
  let newTrack: { newTrack: 'above' | 'below'; relativeTo: ID } | null = null;
  if (typeof target === 'object' && 'trackId' in target) {
    const t = p.tracks[target.trackId];
    if (t && kindForClipType(type) === t.kind) {
      if (t.locked) return fail('Track is locked');
      trackPref = t.id;
    }
  } else if (typeof target === 'object' && 'newTrack' in target) newTrack = target;
  const toMain = type !== 'audio' && !newTrack && (trackPref === mainId || trackPref === null);
  if (toMain && p.tracks[mainId].locked) return fail('Main track is locked');
  if (toMain) adaptCanvas(p, asset.id);

  const tpf = tpfOf(p);
  const at = snapT(p, args.at);
  let clip: Clip;
  if (type === 'image') {
    clip = createImageClip({ id: ctx.newId(), trackId: mainId, start: at, duration: Math.max(tpf, frameRound(secToTicks(ctx.settings.imageSec), p.canvas.fps)), asset });
  } else {
    const len = Math.max(tpf, asset.duration);
    const sIn = Math.min(Math.max(0, args.sourceIn ?? 0), Math.max(0, len - tpf));
    const sOut = Math.min(len, Math.max(sIn + tpf, args.sourceOut ?? len));
    const duration = Math.max(tpf, frameRound(sOut - sIn, p.canvas.fps));
    clip = type === 'video'
      ? createVideoClip({ id: ctx.newId(), trackId: mainId, start: at, duration, asset, sourceIn: sIn })
      : createAudioClip({ id: ctx.newId(), trackId: mainId, start: at, duration, asset, sourceIn: sIn });
  }

  if (newTrack) {
    const t = createTrackAt(p, kindForClipType(type), newTrack.newTrack === 'above' ? { above: newTrack.relativeTo } : { below: newTrack.relativeTo }, ctx);
    attachToTrack(p, clip, t.id);
  } else if (toMain && p.editor.magnet) {
    insertIntoMain(p, clip, at, ctx);
  } else if (toMain) {
    placeClip(p, clip, mainId, ctx);
  } else {
    placeClip(p, clip, trackPref, ctx);
  }
  normalize(p);
  return ok([clip.id]);
};

function overlayDuration(p: Project, sec: number): Ticks {
  return Math.max(tpfOf(p), frameRound(secToTicks(sec), p.canvas.fps));
}

function addOverlay(p: Project, clip: Clip, trackId: ID | undefined, ctx: CommandCtx) {
  const t = trackId ? p.tracks[trackId] : undefined;
  placeClip(p, clip, t && t.kind === kindForClipType(clip.type) ? t.id : null, ctx);
  normalize(p);
  return ok([clip.id]);
}

export interface AddTextClipArgs { at: Ticks; text?: string; style?: Partial<TextStyle>; trackId?: ID; duration?: Ticks }
export const addTextClip: Command<AddTextClipArgs> = (p, a, ctx) => {
  const clip = createTextClip({
    id: ctx.newId(), trackId: '', start: snapT(p, a.at),
    duration: a.duration ? Math.max(tpfOf(p), frameRound(a.duration, p.canvas.fps)) : overlayDuration(p, ctx.settings.textSec),
    text: a.text, style: a.style,
  });
  return addOverlay(p, clip, a.trackId, ctx);
};

export interface AddStickerClipArgs { at: Ticks; source: StickerSource; trackId?: ID }
export const addStickerClip: Command<AddStickerClipArgs> = (p, a, ctx) => {
  if (a.source.kind === 'image' && !p.assets[a.source.assetId]) return fail('Unknown asset');
  const assetName = a.source.kind === 'image' ? p.assets[a.source.assetId].name : undefined;
  const clip = createStickerClip({ id: ctx.newId(), trackId: '', start: snapT(p, a.at), duration: overlayDuration(p, ctx.settings.overlaySec), source: a.source, assetName });
  return addOverlay(p, clip, a.trackId, ctx);
};

export interface AddEffectClipArgs { at: Ticks; effectType: string; trackId?: ID }
export const addEffectClip: Command<AddEffectClipArgs> = (p, a, ctx) => {
  const info = effectInfo(a.effectType);
  const effect = createEffectInstance(a.effectType, info.params, ctx.newId());
  const clip = createEffectClip({ id: ctx.newId(), trackId: '', start: snapT(p, a.at), duration: overlayDuration(p, ctx.settings.overlaySec), effect, effectName: info.name });
  return addOverlay(p, clip, a.trackId, ctx);
};

export interface AddFilterClipArgs { at: Ticks; presetId: string; trackId?: ID }
export const addFilterClip: Command<AddFilterClipArgs> = (p, a, ctx) => {
  const clip = createFilterClip({ id: ctx.newId(), trackId: '', start: snapT(p, a.at), duration: overlayDuration(p, ctx.settings.overlaySec), presetId: a.presetId, filterName: filterName(a.presetId) });
  return addOverlay(p, clip, a.trackId, ctx);
};

export interface AddAdjustmentClipArgs { at: Ticks; trackId?: ID }
export const addAdjustmentClip: Command<AddAdjustmentClipArgs> = (p, a, ctx) => {
  const clip = createAdjustmentClip({ id: ctx.newId(), trackId: '', start: snapT(p, a.at), duration: overlayDuration(p, ctx.settings.overlaySec) });
  return addOverlay(p, clip, a.trackId, ctx);
};
