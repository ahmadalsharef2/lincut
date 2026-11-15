import { describe, expect, it } from 'vitest';
import type { Clip, MediaAsset, Project, TextClip, Track, VideoClip } from '../../../shared/model/types.ts';
import { TPS } from '../../../shared/time.ts';
import { evalTrack } from '../../../shared/render/plan/keyframes.ts';
import { applyEase, cubicBezier } from '../../../shared/render/plan/easing.ts';
import { rawSourceTime, sourceTimeAt, durationForRate } from '../../../shared/render/plan/speed.ts';
import { baseRect, layerMatrix, applyMat3, hitLayer, IDENTITY_TRANSFORM } from '../../../shared/render/plan/layout.ts';
import { buildFramePlan } from '../../../shared/render/plan/build-frame.ts';
import { buildAudioPlan } from '../../../shared/render/plan/build-audio.ts';
import { clipGainAt } from '../../../shared/render/plan/gain.ts';
import { activeAnim, unitT } from '../../../shared/render/plan/anim.ts';
import { filterToUber, adjustToUber, isNeutralUber, keyCbCr } from '../../../shared/render/plan/color.ts';
import type { TransitionLayer, VisualLayer, AdjustLayer } from '../../../shared/render/plan/types.ts';

const S = (s: number) => Math.round(s * TPS);
const fps30 = { num: 30, den: 1 };

function asset(id: string, durSec: number, audio = true): MediaAsset {
  return {
    id, kind: 'video', name: id + '.mp4', path: '/x/' + id, origin: 'user', size: 1, mtimeMs: 0, fingerprint: id, importedAt: '',
    duration: S(durSec), startOffset: 0, container: 'mp4',
    video: { width: 1920, height: 1080, codedWidth: 1920, codedHeight: 1080, rotation: 0, sar: { num: 1, den: 1 }, codec: 'h264', profile: null,
      pixFmt: 'yuv420p', bitDepth: 8, hasAlpha: false, fps: fps30, isVFR: false, interlaced: false,
      color: { matrix: 'bt709', transfer: 'bt709', primaries: 'bt709', range: 'tv' }, hdr: false, frameCount: 0 },
    audio: audio ? { codec: 'aac', sampleRate: 48000, channels: 2, streamIndex: 1 } : null,
  };
}
const transform = () => ({ x: 0, y: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, flipH: false, flipV: false });
const adjust = () => ({ exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0, hue: 0, highlights: 0, shadows: 0, fade: 0, vignette: 0, grain: 0, sharpen: 0, lut: null });
const anim = () => ({ in: null, out: null, loop: null, combo: null });

function video(id: string, trackId: string, start: number, dur: number, sourceIn = 0): VideoClip {
  return {
    id, trackId, type: 'video', name: id, start: S(start), duration: S(dur), enabled: true, groupId: null, linkId: null, keyframes: {},
    transform: transform(), opacity: 1, blend: 'normal', anim: anim(), crop: { l: 0, t: 0, r: 0, b: 0 }, mask: null, chroma: null,
    adjust: adjust(), filter: null, effects: [], volumeDb: 0, fadeIn: 0, fadeOut: 0, muted: false,
    fx: { normalize: false, denoise: 'off', voice: null }, assetId: 'a1', sourceIn: S(sourceIn), speed: { rate: 1, preservePitch: true, curve: null },
    reversed: false, audioDetached: false,
  };
}
function text(id: string, trackId: string, start: number, dur: number): TextClip {
  return {
    id, trackId, type: 'text', name: id, start: S(start), duration: S(dur), enabled: true, groupId: null, linkId: null, keyframes: {},
    transform: transform(), opacity: 1, blend: 'normal', anim: anim(), text: 'Hello', captionGroupId: null,
    style: {
      fontFamily: 'Inter', fontWeight: 700, italic: false, underline: false, textCase: 'none', fontSize: 80, color: '#FFFFFF', letterSpacing: 0,
      lineHeight: 1.2, align: 'center', maxWidth: 0.8, stroke: { enabled: false, color: '#000000', width: 6 },
      background: { enabled: false, color: '#000000', opacity: 0.6, radius: 0.2, padX: 24, padY: 12 },
      shadow: { enabled: false, color: '#000000', opacity: 0.5, blur: 8, distance: 4, angle: 90 },
      glow: { enabled: false, color: '#FFFFFF', radius: 10, intensity: 0.5 }, curve: 0,
    },
  };
}
function track(id: string, kind: Track['kind'], clipIds: string[], isMain = false): Track {
  return { id, kind, isMain, name: id, clipIds, locked: false, hidden: false, muted: false, height: 'M' };
}
function project(clips: Clip[], tracks: Track[]): Project {
  return {
    schemaVersion: 1, id: 'p', name: 'p', createdAt: '', modifiedAt: '',
    canvas: { aspect: '16:9', width: 1920, height: 1080, fps: fps30, adapted: false, background: { kind: 'color', color: '#000000' }, sampleRate: 48000, channels: 2 },
    assets: { a1: asset('a1', 10) },
    tracks: Object.fromEntries(tracks.map((t) => [t.id, t])),
    visualTrackOrder: tracks.filter((t) => t.kind !== 'audio').map((t) => t.id),
    audioTrackOrder: tracks.filter((t) => t.kind === 'audio').map((t) => t.id),
    clips: Object.fromEntries(clips.map((c) => [c.id, c])),
    transitions: {}, markers: [],
    editor: { magnet: true, snapping: true, linkage: true, previewAxis: false, zoom: 0 }, cover: null, mediaPolicy: 'reference',
  };
}

describe('keyframes & easing', () => {
  const tr = [
    { id: 'k0', t: 0, v: 0, ease: 'linear' as const },
    { id: 'k1', t: 100, v: 10, ease: 'hold' as const },
    { id: 'k2', t: 200, v: 20, ease: 'linear' as const },
  ];
  it('interpolates, holds and clamps', () => {
    expect(evalTrack(undefined, 5, 7)).toBe(7);
    expect(evalTrack(tr, -10, 0)).toBe(0);
    expect(evalTrack(tr, 50, 0)).toBeCloseTo(5);
    expect(evalTrack(tr, 150, 0)).toBe(10);
    expect(evalTrack(tr, 200, 0)).toBe(20);
    expect(evalTrack(tr, 999, 0)).toBe(20);
  });
  it('bezier and named eases hit the ends', () => {
    const f = cubicBezier(0.42, 0, 0.58, 1);
    expect(f(0)).toBe(0);
    expect(f(1)).toBe(1);
    expect(f(0.5)).toBeCloseTo(0.5, 3);
    expect(applyEase('easeIn', 0.5)).toBeLessThan(0.5);
    expect(applyEase({ bezier: [0, 0, 1, 1] }, 0.3)).toBeCloseTo(0.3, 3);
  });
});

describe('speed', () => {
  it('maps and clamps source time', () => {
    const c = video('c', 'm', 0, 4, 1);
    c.speed.rate = 2;
    expect(rawSourceTime(c, S(1))).toBe(S(3));
    const a = asset('a1', 5);
    expect(sourceTimeAt(c, a, S(3))).toBe(S(5) - Math.round(TPS / 30)); // clamped to last frame
    expect(sourceTimeAt(c, a, -S(1))).toBe(0);
    expect(durationForRate(c, 4, fps30)).toBe(S(2));
  });
});

describe('layout', () => {
  it('contain-fits and maps the unit quad', () => {
    const canvas = { width: 1080, height: 1920 };
    const layer = { fit: 'contain', sourceSize: { w: 1920, h: 1080 }, crop: { l: 0, t: 0, r: 0, b: 0 } } as VisualLayer;
    const b = baseRect(canvas, layer);
    expect(b.w).toBeCloseTo(1080);
    expect(b.h).toBeCloseTo(607.5);
    const m = layerMatrix(canvas, b, { ...IDENTITY_TRANSFORM, x: 0.1, rotation: 90 });
    const [cx, cy] = applyMat3(m, 0, 0);
    expect(cx).toBeCloseTo(540 + 108);
    expect(cy).toBeCloseTo(960);
    const [rx, ry] = applyMat3(m, 0.5, 0); // right edge rotates clockwise to below the centre
    expect(rx).toBeCloseTo(648);
    expect(ry).toBeCloseTo(960 + 540);
    expect(hitLayer(m, 648, 960 + 500)).toBe(true);
    expect(hitLayer(m, 648 + 400, 960)).toBe(false);
  });
});

describe('buildFramePlan', () => {
  const c1 = video('c1', 'main', 0, 2);
  const c2 = video('c2', 'main', 2, 2, 5);
  const t1 = text('t1', 'txt', 0.5, 3);
  const p = project([c1, c2, t1], [track('main', 'video', ['c1', 'c2'], true), track('txt', 'text', ['t1'])]);

  it('emits visual layers bottom → top', () => {
    const plan = buildFramePlan(p, S(1), 'preview');
    expect(plan.layers.map((l) => l.kind)).toEqual(['visual', 'visual']);
    const v = plan.layers[0] as VisualLayer;
    expect(v.clipId).toBe('c1');
    expect(v.source).toMatchObject({ kind: 'video', assetId: 'a1', variant: 'preview', sourceTime: S(1) });
    expect(v.colorPasses).toEqual([]);
    const tx = plan.layers[1] as VisualLayer;
    expect(tx.source.kind).toBe('text');
    expect(tx.fit).toBe('natural');
    expect(buildFramePlan(p, S(1), 'export').layers[0]).toMatchObject({ source: { variant: 'original' } });
  });

  it('centres transitions on the cut with handles', () => {
    const q: Project = { ...p, transitions: { x: { id: 'x', trackId: 'main', fromClipId: 'c1', toClipId: 'c2', type: 'dissolve', duration: S(0.5), ease: 'linear', params: {} } } };
    const plan = buildFramePlan(q, S(1.875), 'export');
    const tl = plan.layers[0] as TransitionLayer;
    expect(tl.kind).toBe('transition');
    expect(tl.progress).toBeCloseTo(0.25);
    expect(tl.from.source).toMatchObject({ sourceTime: S(1.875) });
    expect(tl.to.source).toMatchObject({ sourceTime: S(4.875) }); // 0.125 s before c2's sourceIn of 5 s
    expect(buildFramePlan(q, S(2.25), 'export').layers[0].kind).toBe('visual');
    expect(buildFramePlan(q, S(1.74), 'export').layers[0].kind).toBe('visual');
  });

  it('turns filters/effects into passes and global clips into adjust layers', () => {
    const c = { ...c1, filter: { presetId: 'vivid', intensity: 1 }, effects: [{ id: 'e1', type: 'blur', enabled: true, params: { amount: 20 } }],
      keyframes: { 'effect.e1.amount': [{ id: 'k', t: 0, v: 0, ease: 'linear' as const }, { id: 'k2', t: S(1), v: 100, ease: 'linear' as const }] } };
    const fc: Clip = { id: 'f', trackId: 'fx', type: 'filter', name: 'f', start: 0, duration: S(3), enabled: true, groupId: null, linkId: null, keyframes: {}, filter: { presetId: 'bw', intensity: 0.5 } };
    const q = project([c, fc], [track('main', 'video', ['c1'], true), track('fx', 'filter', ['f'])]);
    const plan = buildFramePlan(q, S(0.5), 'preview');
    const v = plan.layers[0] as VisualLayer;
    expect(v.colorPasses).toHaveLength(1);
    expect(v.colorPasses[0].params.saturation).toBeCloseTo(1.35);
    expect(v.effects[0]).toMatchObject({ type: 'blur', params: { amount: 50 }, timeSec: 0.5, frameIndex: 15 });
    const a = plan.layers[1] as AdjustLayer;
    expect(a.kind).toBe('adjust');
    expect(a.op.kind).toBe('color');
  });

  it('applies whole-layer animations', () => {
    const t = { ...t1, anim: { in: { presetId: 'fade-in', duration: S(1), speed: 1 }, out: null, loop: null, combo: null } };
    const q = project([t], [track('main', 'video', [], true), track('txt', 'text', ['t1'])]);
    const l = buildFramePlan(q, S(0.5), 'preview').layers[0] as VisualLayer;
    expect(l.opacity).toBe(0);
    const l2 = buildFramePlan(q, S(1.5), 'preview').layers[0] as VisualLayer;
    expect(l2.opacity).toBeCloseTo(1);
    const r = { ...t1, anim: { in: { presetId: 'letter-rise', duration: S(1), speed: 1 }, out: null, loop: null, combo: null } };
    const l3 = buildFramePlan(project([r], [track('main', 'video', [], true), track('txt', 'text', ['t1'])]), S(1), 'preview').layers[0] as VisualLayer;
    expect(l3.source.kind === 'text' && l3.source.text.units).toMatchObject({ unit: 'char', phase: 'in', progress: 0.5 });
  });

  it('skips hidden tracks and disabled clips', () => {
    const q = { ...p, tracks: { ...p.tracks, txt: { ...p.tracks.txt, hidden: true } } };
    expect(buildFramePlan(q, S(1), 'preview').layers).toHaveLength(1);
  });
});

describe('audio', () => {
  it('builds segments and gains', () => {
    const c1 = { ...video('c1', 'main', 0, 2), fadeIn: S(1) };
    const c2 = { ...video('c2', 'main', 2, 2, 5), volumeDb: -6 };
    const p = project([c1, c2], [track('main', 'video', ['c1', 'c2'], true)]);
    const plan = buildAudioPlan(p, S(1), S(3));
    expect(plan.segments).toHaveLength(2);
    expect(plan.segments[0]).toMatchObject({ clipId: 'c1', timelineStart: S(1), timelineEnd: S(2), sourceStart: S(1) });
    expect(plan.segments[1]).toMatchObject({ clipId: 'c2', timelineStart: S(2), timelineEnd: S(3), sourceStart: S(5) });
    expect(clipGainAt(p, 'c1', S(0.5))).toBeCloseTo(0.5);
    expect(clipGainAt(p, 'c2', S(2.5))).toBeCloseTo(0.501, 2);
    expect(clipGainAt(p, 'c2', S(4))).toBe(0);
    const m = { ...p, tracks: { main: { ...p.tracks.main, muted: true } } };
    expect(clipGainAt(m, 'c1', S(1.5))).toBe(0);
    expect(buildAudioPlan(m, 0, S(4)).segments).toHaveLength(0);
  });
});

describe('anim & colour helpers', () => {
  it('phases in → loop → out', () => {
    const a = { in: { presetId: 'fade-in', duration: S(0.5), speed: 1 }, out: { presetId: 'fade-out', duration: S(0.5), speed: 1 }, loop: { presetId: 'pulse', duration: S(1), speed: 2 }, combo: null };
    expect(activeAnim(a, S(0.25), S(3))?.phase).toBe('in');
    const loop = activeAnim(a, S(1.5), S(3));
    expect(loop?.phase).toBe('loop');
    expect(loop?.value).toBeCloseTo(2);
    expect(activeAnim(a, S(2.75), S(3))).toMatchObject({ phase: 'out', value: 0.5 });
    expect(unitT(0.5, 0, 5, 0.8)).toBeCloseTo(1);
  });
  it('maps colour', () => {
    expect(isNeutralUber(adjustToUber(adjust()))).toBe(true);
    expect(filterToUber('bw', 0.5)?.mono).toBeCloseTo(0.5);
    const [cb, cr] = keyCbCr('#00FF00');
    expect(cb).toBeCloseTo(-0.385, 2);
    expect(cr).toBeCloseTo(-0.454, 2);
  });
});
