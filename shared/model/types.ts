// shared/model/types.ts — FROZEN. Owner W1.
// Strip-types rules: no enum / namespace / parameter properties; `import type` only.

export type ID = string;           // nanoid(12)
export type Ticks = number;        // integer flicks (TPS = 705_600_000 per second)
export interface Rational { num: number; den: number }
export type HexColor = string;     // '#RRGGBB' or '#RRGGBBAA'

export const SCHEMA_VERSION = 1;

/* ═════════════════════════════ Project ═════════════════════════════ */

export interface Project {
  schemaVersion: number;
  id: ID;
  name: string;
  createdAt: string;               // ISO 8601
  modifiedAt: string;              // ISO 8601, set by autosave
  canvas: CanvasSettings;
  assets: Record<ID, MediaAsset>;
  tracks: Record<ID, Track>;
  /** Visual tracks, bottom → top (render order). Index 0 is ALWAYS the main track. */
  visualTrackOrder: ID[];
  /** Audio tracks, top → bottom as displayed under the main track. Order has no mix meaning. */
  audioTrackOrder: ID[];
  clips: Record<ID, Clip>;
  transitions: Record<ID, Transition>;
  markers: Marker[];               // sorted by time (P1 UI; model is P0)
  editor: EditorPrefs;
  cover: CoverSettings | null;     // null = frame at t=0
  mediaPolicy: 'reference' | 'copy';
}

export interface EditorPrefs {     // persisted per project, not undoable
  magnet: boolean;                 // P   default true
  snapping: boolean;               // N   default true
  linkage: boolean;                // `   default true
  previewAxis: boolean;            // S   default false (P1)
  zoom: number;                    // timeline px per second, default = fit
}

export type CoverSettings = { kind: 'frame'; time: Ticks } | { kind: 'image'; assetId: ID };

/* ═════════════════════════════ Canvas ═════════════════════════════ */

export type AspectPreset =
  | 'original' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '4:5' | '21:9' | '2:1' | '1.85:1' | 'custom';

export interface CanvasSettings {
  aspect: AspectPreset;
  /** Working resolution. Even integers; short side is 1080 for presets ("1080-normalised").
   *  Export resolution scales this. Custom allows any even WxH in [64, 8192]. */
  width: number;
  height: number;
  fps: Rational;                   // one of FPS_PRESETS
  /** true until the first video/image lands on an empty main track; then the canvas adopts
   *  that asset's aspect + fps and this flips to false ("Adapted"). */
  adapted: boolean;
  background: CanvasBackground;
  sampleRate: 48000;
  channels: 2;
}

export type CanvasBackground =
  | { kind: 'color'; color: HexColor }                 // default { color: '#000000' }
  | { kind: 'blur'; level: 1 | 2 | 3 | 4 }             // blurred cover-fit copy of the main-track frame
  | { kind: 'image'; assetId: ID };                    // cover-fit image

/* ═════════════════════════════ Tracks ═════════════════════════════ */

export type TrackKind = 'video' | 'text' | 'sticker' | 'effect' | 'filter' | 'adjustment' | 'audio';

export interface Track {
  id: ID;
  kind: TrackKind;
  isMain: boolean;                 // exactly one; kind 'video'; visualTrackOrder[0]
  name: string;                    // "Main", "Video 2", "Text 1", "Audio 1" …
  clipIds: ID[];                   // sorted by clip.start; clips never overlap
  locked: boolean;
  hidden: boolean;                 // visual kinds: not rendered
  muted: boolean;                  // video/audio: not mixed
  height: 'S' | 'M' | 'L';
}

export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'effect' | 'filter' | 'adjustment';

export const TRACK_ACCEPTS: Readonly<Record<TrackKind, readonly ClipType[]>> = {
  video: ['video', 'image'],
  text: ['text'],
  sticker: ['sticker'],
  effect: ['effect'],
  filter: ['filter'],
  adjustment: ['adjustment'],
  audio: ['audio'],
};

/* ═════════════════════════════ Keyframes ═════════════════════════════ */

export type Ease =
  | 'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut'
  | { bezier: [number, number, number, number] };       // CSS cubic-bezier (P1 graph editor)

export interface Keyframe {
  id: ID;
  t: Ticks;                        // clip-local timeline time (0 = clip start). May lie outside [0,duration] after trims.
  v: number;                       // value in the property's model units
  ease: Ease;                      // easing of the segment from this key to the next
}
export type KeyframeTrack = Keyframe[];                // sorted by t, unique t

export type TransformProp =
  | 'transform.x' | 'transform.y' | 'transform.scale'
  | 'transform.stretchX' | 'transform.stretchY' | 'transform.rotation';
export type AdjustKey =
  | 'exposure' | 'brightness' | 'contrast' | 'saturation' | 'vibrance' | 'temperature' | 'tint'
  | 'hue' | 'highlights' | 'shadows' | 'fade' | 'vignette' | 'grain' | 'sharpen';
export type MaskProp = 'mask.cx' | 'mask.cy' | 'mask.w' | 'mask.h' | 'mask.rotation' | 'mask.feather' | 'mask.roundness';
export type ChromaProp = 'chroma.similarity' | 'chroma.smoothness' | 'chroma.spill';

/** Keyframeable property paths. `effect.<instanceId>.<paramKey>` for numeric effect params;
 *  `transition` params are not keyframeable. 'volume' is in dB. */
export type AnimProp =
  | TransformProp | 'opacity' | 'volume'
  | `adjust.${AdjustKey}` | MaskProp | ChromaProp | 'filter.intensity'
  | `effect.${string}.${string}`;

export type KeyframeMap = Partial<Record<AnimProp, KeyframeTrack>>;

/* ═════════════════════════════ Clip building blocks ═════════════════════════════ */

export interface Transform {
  /** Layer-centre offset from canvas centre, in canvas widths (x) / heights (y). +x right, +y DOWN. */
  x: number;
  y: number;
  /** Uniform scale; 1 = base size (§6.2 layout rules). Range 0.01..20. */
  scale: number;
  /** Non-uniform multipliers applied after `scale`; 1 = none. */
  stretchX: number;
  stretchY: number;
  rotation: number;                // degrees, clockwise on screen, unbounded (−3600..3600)
  flipH: boolean;
  flipV: boolean;
}

export type BlendMode =
  | 'normal' | 'darken' | 'multiply' | 'colorBurn' | 'linearBurn'
  | 'lighten' | 'screen' | 'colorDodge' | 'add'
  | 'overlay' | 'softLight' | 'hardLight' | 'difference' | 'exclusion';

export interface AnimRef {
  presetId: string;                // shared/catalog/anims.ts id
  duration: Ticks;                 // in/out: default 0.5 s; loop: period hint (ignored if preset defines its own)
  speed: number;                   // loop speed multiplier 0.25..4 (in/out: 1)
}
export interface ClipAnimations {
  in: AnimRef | null;
  out: AnimRef | null;
  loop: AnimRef | null;            // text/sticker (P0); video/image (P1)
  combo: AnimRef | null;           // video/image only (P1); mutually exclusive with in/out
}

export interface Crop { l: number; t: number; r: number; b: number }  // fraction removed per side of the upright source, each 0..0.95, l+r<0.95, t+b<0.95

export type MaskShape = 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star';
export interface Mask {
  shape: MaskShape;
  cx: number; cy: number;          // centre offset from layer centre, in layer widths/heights (+y down)
  w: number; h: number;            // full extents in layer widths/heights (linear: ignored; mirror: h = band height)
  rotation: number;                // degrees clockwise
  feather: number;                 // 0..1 → 0..50% of the layer's short side
  roundness: number;               // rectangle only, 0..1
  invert: boolean;
}

export interface ChromaKey {
  color: HexColor;                 // key colour (eyedropper)
  similarity: number;              // 0..1 (UI 0..100) → shader uSim = v*0.5
  smoothness: number;              // 0..1 → uSmooth = v*0.5   (edge feather)
  spill: number;                   // 0..1 → uSpill = v*0.5
}

/** Normalised "Adjust" values; 0 = neutral for every key. Mapping to uber-shader uniforms is in §7.4. */
export interface ColorAdjust {
  exposure: number;   brightness: number; contrast: number;  saturation: number; vibrance: number; // −1..1
  temperature: number; tint: number;      hue: number;       highlights: number; shadows: number;  // −1..1
  fade: number;       vignette: number;   grain: number;     sharpen: number;                      // fade/grain/sharpen 0..1, vignette −1..1
  lut: { assetId: ID; intensity: number } | null;      // P1 (.cube)
}

export interface FilterRef { presetId: string; intensity: number }       // intensity 0..1, default 0.8

export type EffectParamValue = number | boolean | HexColor;
export interface EffectInstance {
  id: ID;
  type: string;                    // shared/catalog/effects.ts id
  enabled: boolean;
  params: Record<string, EffectParamValue>;  // keys per catalog schema; numbers in UI units (0..100 unless schema says otherwise)
}

export interface Speed {
  rate: number;                    // 0.1..100; source seconds per timeline second
  preservePitch: boolean;          // default true
  curve: SpeedCurve | null;        // P2; null in v1
}
export interface SpeedCurve { presetId: string | null; points: { u: number; rate: number }[] }

export interface AudioProps {
  volumeDb: number;                // −60..+20; −60 = silent
  fadeIn: Ticks;                   // 0..duration
  fadeOut: Ticks;
  muted: boolean;
  fx: AudioFx;
}
export interface AudioFx {          // all P1; defaults off
  normalize: boolean;
  denoise: 'off' | 'light' | 'voice' | 'strong';
  voice: { presetId: string; params: Record<string, number> } | null;
}

/* ═════════════════════════════ Clips ═════════════════════════════ */

interface ClipBase {
  id: ID;
  trackId: ID;
  type: ClipType;
  name: string;
  start: Ticks;                    // timeline position, frame-aligned
  duration: Ticks;                 // timeline duration, frame-aligned, ≥ 1 frame
  enabled: boolean;                // false → not rendered/mixed (V, P1 UI)
  groupId: ID | null;              // P1
  linkId: ID | null;               // links a video clip and its extracted audio clip (P1)
  keyframes: KeyframeMap;
}

interface VisualBase {
  transform: Transform;
  opacity: number;                 // 0..1
  blend: BlendMode;
  anim: ClipAnimations;
}

interface MediaVisual extends VisualBase {
  crop: Crop;
  mask: Mask | null;
  chroma: ChromaKey | null;
  adjust: ColorAdjust;
  filter: FilterRef | null;
  effects: EffectInstance[];       // applied in array order
}

export interface VideoClip extends ClipBase, MediaVisual, AudioProps {
  type: 'video';
  assetId: ID;
  /** Source time (asset-local, startOffset-normalised) of the clip's first frame. */
  sourceIn: Ticks;
  speed: Speed;
  reversed: boolean;               // P1: plays source backwards from sourceIn
  audioDetached: boolean;          // P1: true after "extract audio" (own audio not mixed)
}

export interface ImageClip extends ClipBase, MediaVisual {
  type: 'image';
  assetId: ID;
}

export interface AudioClip extends ClipBase, AudioProps {
  type: 'audio';
  assetId: ID;
  sourceIn: Ticks;
  speed: Speed;
  beats: Ticks[];                  // P1: beat marker times in SOURCE time
}

export interface TextClip extends ClipBase, VisualBase {
  type: 'text';
  text: string;                    // '\n' = line break
  style: TextStyle;
  captionGroupId: ID | null;       // P1: auto-caption batch
}

export type StickerSource = { kind: 'emoji'; char: string } | { kind: 'image'; assetId: ID };
export interface StickerClip extends ClipBase, VisualBase {
  type: 'sticker';
  source: StickerSource;
}

/** Applies its effect to the composite of all visual tracks BELOW its track. */
export interface EffectClip extends ClipBase { type: 'effect'; effect: EffectInstance }
/** Applies a filter preset to the composite below (adjustment-layer scope). */
export interface FilterClip extends ClipBase { type: 'filter'; filter: FilterRef }
/** Applies colour adjustments to the composite below. */
export interface AdjustmentClip extends ClipBase { type: 'adjustment'; adjust: ColorAdjust }

export type Clip =
  | VideoClip | ImageClip | AudioClip | TextClip | StickerClip | EffectClip | FilterClip | AdjustmentClip;
export type VisualClip = VideoClip | ImageClip | TextClip | StickerClip;
export type MediaClip = VideoClip | ImageClip | AudioClip;

export interface TextStyle {
  fontFamily: string;              // CSS family name (bundled or system)
  fontWeight: number;              // 100..900
  italic: boolean;
  underline: boolean;
  textCase: 'none' | 'upper' | 'lower';
  fontSize: number;                // px on a 1080-px reference short side (scaled by canvasShort/1080)
  color: HexColor;                 // fill incl. alpha
  letterSpacing: number;           // em, −0.2..1
  lineHeight: number;              // multiplier 0.8..3
  align: 'left' | 'center' | 'right';
  maxWidth: number;                // wrap width as fraction of canvas width; 0 = no wrapping
  stroke: { enabled: boolean; color: HexColor; width: number };                 // width px @1080
  background: { enabled: boolean; color: HexColor; opacity: number; radius: number; padX: number; padY: number }; // radius 0..1 of box short side; pads px @1080
  shadow: { enabled: boolean; color: HexColor; opacity: number; blur: number; distance: number; angle: number }; // px @1080, angle deg (0 = right, 90 = down)
  glow: { enabled: boolean; color: HexColor; radius: number; intensity: number }; // P1
  curve: number;                   // P2; 0 = straight
}

/* ═════════════════════════════ Transitions & markers ═════════════════════════════ */

export interface Transition {
  id: ID;
  trackId: ID;                     // a video-kind track
  fromClipId: ID;                  // outgoing clip; from.start + from.duration === to.start
  toClipId: ID;
  type: string;                    // shared/catalog/transitions.ts id
  duration: Ticks;                 // frame-aligned; 0.1 s ≤ d ≤ min(5 s, from.duration, to.duration)
  ease: Ease;                      // applied to progress; default 'linear' (preset may define its own curve)
  params: Record<string, EffectParamValue>;
}

export type MarkerColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink';
export interface Marker { id: ID; time: Ticks; color: MarkerColor; label: string }

/* ═════════════════════════════ Media ═════════════════════════════ */

export type AssetKind = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: ID;
  kind: AssetKind;
  name: string;                    // file basename
  path: string;                    // absolute path of the ORIGINAL (export source)
  origin: 'user' | 'generated';    // generated = freeze frame / TTS / extracted audio (in <project>/media)
  size: number;
  mtimeMs: number;
  /** sha1 hex of (size + first 1 MiB + last 1 MiB). Cache key and relink identity. */
  fingerprint: string;
  importedAt: string;
  duration: Ticks;                 // 0 for images
  /** First presentation timestamp of the file (ffprobe start_time), subtracted everywhere so source time 0 = first frame. */
  startOffset: Ticks;
  container: string;               // ffprobe format_name
  video: VideoInfo | null;         // images have video info (1 frame)
  audio: AudioInfo | null;
}

export interface ColorInfo {
  matrix: 'bt709' | 'bt601' | 'bt2020' | 'unknown';
  transfer: 'bt709' | 'srgb' | 'pq' | 'hlg' | 'unknown';
  primaries: 'bt709' | 'bt601' | 'bt2020' | 'unknown';
  range: 'tv' | 'pc' | 'unknown';
}

export interface VideoInfo {
  width: number; height: number;   // DISPLAY size (rotation applied, SAR applied to width)
  codedWidth: number; codedHeight: number;
  rotation: 0 | 90 | 180 | 270;    // clockwise display rotation
  sar: Rational;
  codec: string;                   // ffprobe codec_name
  profile: string | null;
  pixFmt: string;
  bitDepth: number;
  hasAlpha: boolean;
  fps: Rational;                   // avg_frame_rate (images: 0/1)
  isVFR: boolean;
  interlaced: boolean;
  color: ColorInfo;
  hdr: boolean;
  frameCount: number;              // 0 if unknown
}

export interface AudioInfo {
  codec: string;
  sampleRate: number;
  channels: number;
  streamIndex: number;             // ffprobe stream index used
}
