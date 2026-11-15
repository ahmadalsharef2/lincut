// shared/model/defaults.ts — W1. Factories and default values (SPEC §5.3).
import type {
  AdjustmentClip, AnimRef, AspectPreset, AudioClip, AudioProps, CanvasSettings, ChromaKey, ClipAnimations,
  ColorAdjust, Crop, EditorPrefs, EffectClip, EffectInstance, EffectParamValue, FilterClip, FilterRef, HexColor,
  ID, ImageClip, Mask, MaskShape, MediaAsset, Project, Rational, Speed, StickerClip, StickerSource, TextClip,
  TextStyle, Ticks, Track, TrackKind, Transform, VideoClip,
} from './types.ts';
import { SCHEMA_VERSION } from './types.ts';
import { FPS_PRESETS, secToTicks } from '../time.ts';
import { newId } from './ids.ts';

/* ───────── Edit defaults (durations are settings, SPEC §5.3) ───────── */

export interface EditDefaults {
  imageSec: number;
  textSec: number;
  /** sticker / effect / filter / adjustment clips */
  overlaySec: number;
  transitionSec: number;
  animSec: number;
  freezeSec: number;
}

export const DEFAULT_EDIT_DEFAULTS: EditDefaults = {
  imageSec: 5, textSec: 3, overlaySec: 3, transitionSec: 0.5, animSec: 0.5, freezeSec: 3,
};

/** Map app Settings (shared/ipc.ts) fields onto EditDefaults. */
export function editDefaultsFromSettings(s: {
  defaultImageSec?: number; defaultTextSec?: number; defaultTransitionSec?: number; defaultFreezeSec?: number;
}): EditDefaults {
  const pos = (v: number | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
  return {
    ...DEFAULT_EDIT_DEFAULTS,
    imageSec: pos(s.defaultImageSec, DEFAULT_EDIT_DEFAULTS.imageSec),
    textSec: pos(s.defaultTextSec, DEFAULT_EDIT_DEFAULTS.textSec),
    transitionSec: pos(s.defaultTransitionSec, DEFAULT_EDIT_DEFAULTS.transitionSec),
    freezeSec: pos(s.defaultFreezeSec, DEFAULT_EDIT_DEFAULTS.freezeSec),
  };
}

/* ───────── Canvas / aspect ───────── */

/** Width / height ratio for each fixed preset. */
export const ASPECT_RATIOS: Readonly<Record<Exclude<AspectPreset, 'original' | 'custom'>, number>> = {
  '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:3': 4 / 3, '3:4': 3 / 4, '4:5': 4 / 5,
  '21:9': 21 / 9, '2:1': 2, '1.85:1': 1.85,
};

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/** "1080-normalised" working size for a width/height ratio: short side 1080, long side rounded to even. */
export function dimsForRatio(ratio: number): { width: number; height: number } {
  if (!Number.isFinite(ratio) || ratio <= 0) return { width: 1920, height: 1080 };
  if (ratio >= 1) return { width: even(1080 * ratio), height: 1080 };
  return { width: 1080, height: even(1080 / ratio) };
}

/** The fixed preset matching w×h within 1 %, else 'original'. */
export function aspectForDims(width: number, height: number): AspectPreset {
  const r = width / height;
  for (const [k, v] of Object.entries(ASPECT_RATIOS)) {
    if (Math.abs(v - r) / v < 0.01) return k as AspectPreset;
  }
  return 'original';
}

export const isAspectPreset = (a: string): a is AspectPreset =>
  a === 'original' || a === 'custom' || Object.prototype.hasOwnProperty.call(ASPECT_RATIOS, a);

export function defaultCanvas(): CanvasSettings {
  return {
    aspect: '16:9', width: 1920, height: 1080, fps: { num: 30, den: 1 }, adapted: true,
    background: { kind: 'color', color: '#000000' }, sampleRate: 48000, channels: 2,
  };
}

export function defaultEditorPrefs(): EditorPrefs {
  return { magnet: true, snapping: true, linkage: true, previewAxis: false, zoom: 0 };
}

/* ───────── Projects & tracks ───────── */

const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));

/** "MMDD", with " (2)", " (3)" … appended on collision with `existing`. */
export function defaultProjectName(existing: readonly string[] = [], date: Date = new Date()): string {
  const base = pad2(date.getMonth() + 1) + pad2(date.getDate());
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const n = `${base} (${i})`;
    if (!taken.has(n)) return n;
  }
}

export function createTrack(kind: TrackKind, name: string, isMain = false, id: ID = newId()): Track {
  return { id, kind, isMain, name, clipIds: [], locked: false, hidden: false, muted: false, height: 'M' };
}

export interface CreateProjectOptions {
  name?: string;
  aspect?: string;
  width?: number;
  height?: number;
  fps?: Rational;
  id?: ID;
  now?: string;
  existingNames?: readonly string[];
}

function sameRational(a: Rational, b: Rational) { return a.num * b.den === b.num * a.den; }

/** New empty project (SPEC §5.3). An explicit aspect/size/fps disables canvas adaptation. */
export function createProject(init: CreateProjectOptions = {}): Project {
  const now = init.now ?? new Date().toISOString();
  const canvas = defaultCanvas();
  let explicitSize = false;
  if (init.aspect && isAspectPreset(init.aspect) && init.aspect !== 'original' && init.aspect !== 'custom') {
    const d = dimsForRatio(ASPECT_RATIOS[init.aspect]);
    canvas.aspect = init.aspect; canvas.width = d.width; canvas.height = d.height;
    explicitSize = true;
  } else if (init.width && init.height && init.width > 0 && init.height > 0) {
    canvas.width = Math.min(8192, Math.max(64, even(init.width)));
    canvas.height = Math.min(8192, Math.max(64, even(init.height)));
    const a = aspectForDims(canvas.width, canvas.height);
    canvas.aspect = a === 'original' ? 'custom' : a;
    explicitSize = true;
  }
  if (init.fps && init.fps.num > 0 && init.fps.den > 0) {
    const preset = FPS_PRESETS.find((p) => sameRational(p, init.fps as Rational));
    canvas.fps = preset ? { ...preset } : { num: 30, den: 1 };
  }
  if (explicitSize) canvas.adapted = false;
  const main = createTrack('video', 'Main', true);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: init.id ?? newId(),
    name: init.name?.trim() || defaultProjectName(init.existingNames ?? []),
    createdAt: now,
    modifiedAt: now,
    canvas,
    assets: {},
    tracks: { [main.id]: main },
    visualTrackOrder: [main.id],
    audioTrackOrder: [],
    clips: {},
    transitions: {},
    markers: [],
    editor: defaultEditorPrefs(),
    cover: null,
    mediaPolicy: 'reference',
  };
}

/* ───────── Building blocks ───────── */

export const defaultTransform = (): Transform =>
  ({ x: 0, y: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, flipH: false, flipV: false });
export const defaultCrop = (): Crop => ({ l: 0, t: 0, r: 0, b: 0 });
export const defaultColorAdjust = (): ColorAdjust => ({
  exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0,
  hue: 0, highlights: 0, shadows: 0, fade: 0, vignette: 0, grain: 0, sharpen: 0, lut: null,
});
export const defaultAnimations = (): ClipAnimations => ({ in: null, out: null, loop: null, combo: null });
export const defaultSpeed = (): Speed => ({ rate: 1, preservePitch: true, curve: null });
export const defaultAudioProps = (): AudioProps => ({
  volumeDb: 0, fadeIn: 0, fadeOut: 0, muted: false, fx: { normalize: false, denoise: 'off', voice: null },
});
export const DEFAULT_FILTER_INTENSITY = 0.8;
export const defaultFilterRef = (presetId: string): FilterRef => ({ presetId, intensity: DEFAULT_FILTER_INTENSITY });

export function defaultAnimRef(presetId: string, durationSec = DEFAULT_EDIT_DEFAULTS.animSec): AnimRef {
  return { presetId, duration: secToTicks(durationSec), speed: 1 };
}

export function defaultMask(shape: MaskShape = 'circle'): Mask {
  return { shape, cx: 0, cy: 0, w: 0.5, h: 0.5, rotation: 0, feather: 0.05, roundness: 0, invert: false };
}

export function defaultChroma(color: HexColor = '#00FF00'): ChromaKey {
  return { color, similarity: 0.3, smoothness: 0.16, spill: 0.24 };
}

export function defaultTextStyle(): TextStyle {
  return {
    fontFamily: 'Inter', fontWeight: 700, italic: false, underline: false, textCase: 'none',
    fontSize: 80, color: '#FFFFFF', letterSpacing: 0, lineHeight: 1.2, align: 'center', maxWidth: 0.8,
    stroke: { enabled: false, color: '#000000', width: 6 },
    background: { enabled: false, color: '#000000', opacity: 0.6, radius: 0.2, padX: 24, padY: 12 },
    shadow: { enabled: false, color: '#000000', opacity: 0.5, blur: 8, distance: 4, angle: 90 },
    glow: { enabled: false, color: '#FFFFFF', radius: 12, intensity: 0.5 },
    curve: 0,
  };
}
export const DEFAULT_TEXT = 'Text';

/** Merge a partial style (nested objects merged one level) over the default/base style. */
export function mergeTextStyle(base: TextStyle, patch: Partial<TextStyle> | undefined): TextStyle {
  if (!patch) return base;
  return {
    ...base, ...patch,
    stroke: { ...base.stroke, ...(patch.stroke ?? {}) },
    background: { ...base.background, ...(patch.background ?? {}) },
    shadow: { ...base.shadow, ...(patch.shadow ?? {}) },
    glow: { ...base.glow, ...(patch.glow ?? {}) },
  };
}

export function createEffectInstance(type: string, params: Record<string, EffectParamValue> = {}, id: ID = newId()): EffectInstance {
  return { id, type, enabled: true, params: { ...params } };
}

/* ───────── Clip factories (caller sets trackId/start/duration as needed) ───────── */

interface Placement { id?: ID; trackId: ID; start: Ticks; duration: Ticks; name?: string }

function base(p: Placement, name: string) {
  return {
    id: p.id ?? newId(), trackId: p.trackId, name: p.name ?? name, start: p.start, duration: p.duration,
    enabled: true, groupId: null, linkId: null, keyframes: {},
  };
}
const visualBase = () => ({ transform: defaultTransform(), opacity: 1, blend: 'normal' as const, anim: defaultAnimations() });
const mediaVisual = () => ({
  ...visualBase(), crop: defaultCrop(), mask: null, chroma: null, adjust: defaultColorAdjust(), filter: null,
  effects: [] as EffectInstance[],
});

export function createVideoClip(p: Placement & { asset: MediaAsset; sourceIn?: Ticks }): VideoClip {
  return {
    ...base(p, p.asset.name), ...mediaVisual(), ...defaultAudioProps(), type: 'video', assetId: p.asset.id,
    sourceIn: p.sourceIn ?? 0, speed: defaultSpeed(), reversed: false, audioDetached: false,
  };
}

export function createImageClip(p: Placement & { asset: MediaAsset }): ImageClip {
  return { ...base(p, p.asset.name), ...mediaVisual(), type: 'image', assetId: p.asset.id };
}

export function createAudioClip(p: Placement & { asset: MediaAsset; sourceIn?: Ticks }): AudioClip {
  return {
    ...base(p, p.asset.name), ...defaultAudioProps(), type: 'audio', assetId: p.asset.id,
    sourceIn: p.sourceIn ?? 0, speed: defaultSpeed(), beats: [],
  };
}

export function textClipName(text: string): string {
  const first = (text.split('\n').find((l) => l.trim().length > 0) ?? '').trim();
  return first ? (first.length > 32 ? first.slice(0, 31) + '…' : first) : 'Text';
}

export function createTextClip(p: Placement & { text?: string; style?: Partial<TextStyle> }): TextClip {
  const text = p.text ?? DEFAULT_TEXT;
  return {
    ...base(p, textClipName(text)), ...visualBase(), type: 'text', text,
    style: mergeTextStyle(defaultTextStyle(), p.style), captionGroupId: null,
  };
}

export function createStickerClip(p: Placement & { source: StickerSource; assetName?: string }): StickerClip {
  const name = p.source.kind === 'emoji' ? p.source.char : (p.assetName ?? 'Sticker');
  return { ...base(p, name), ...visualBase(), type: 'sticker', source: p.source };
}

export function createEffectClip(p: Placement & { effect: EffectInstance; effectName?: string }): EffectClip {
  return { ...base(p, p.effectName ?? p.effect.type), type: 'effect', effect: p.effect };
}

export function createFilterClip(p: Placement & { presetId: string; filterName?: string }): FilterClip {
  return { ...base(p, p.filterName ?? p.presetId), type: 'filter', filter: defaultFilterRef(p.presetId) };
}

export function createAdjustmentClip(p: Placement): AdjustmentClip {
  return { ...base(p, 'Adjustment'), type: 'adjustment', adjust: defaultColorAdjust() };
}
