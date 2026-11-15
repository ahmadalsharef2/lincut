// shared/render/plan/types.ts — FROZEN. Owner W3. Consumed by W4 (compositor), W5 (preview), W6 (export).
import type { ID, Ticks, BlendMode, Crop, HexColor, Rational } from '../../model/types.ts';

export type Mat3 = [number, number, number, number, number, number, number, number, number]; // column-major
export type RenderMode = 'preview' | 'export';

export interface FramePlan {
  t: Ticks;
  canvas: { width: number; height: number; fps: Rational };
  background: BackgroundPlan;
  /** Bottom → top. */
  layers: LayerPlan[];
}

export type BackgroundPlan =
  | { kind: 'color'; color: HexColor }
  | { kind: 'blur'; sigmaFrac: number; source: VisualLayer | null }  // source = bottom main-track layer at t (cover-fit, no transform)
  | { kind: 'image'; source: SourceRef };

export type LayerPlan = VisualLayer | TransitionLayer | AdjustLayer;

export type SourceRef =
  | { kind: 'video'; assetId: ID; variant: 'preview' | 'original' | 'reversed'; sourceTime: Ticks /* startOffset-normalised */ }
  | { kind: 'image'; assetId: ID }
  | { kind: 'text'; clipId: ID; key: string /* hash of text+style+anim state; same key ⇒ same bitmap */; text: TextRasterRequest }
  | { kind: 'emoji'; char: string; px: number };

export interface TextRasterRequest {
  text: string;
  style: import('../../model/types.ts').TextStyle;
  pxScale: number;                         // canvasShort/1080 × output scale
  units: TextUnitAnim | null;              // per-unit (char/word/line) animation state at t
}
export interface TextUnitAnim {
  unit: 'char' | 'word' | 'line';
  presetId: string;
  phase: 'in' | 'out' | 'loop';
  progress: number;                        // 0..1 (in/out), or seconds (loop)
  spread: number;
}

export interface ResolvedTransform {
  x: number; y: number; scale: number; stretchX: number; stretchY: number; rotation: number;
  flipH: boolean; flipV: boolean;
}

export interface MaskPlan {
  shape: 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star';
  cx: number; cy: number; w: number; h: number; rotation: number; feather: number; roundness: number; invert: boolean;
}
export interface ChromaPlan { keyCbCr: [number, number]; similarity: number; smoothness: number; spill: number } // shader units (0..0.5)

/** Uniform values for the uber colour shader (R§12.2), already mapped from ColorAdjust / filter preset. */
export interface UberParams {
  exposure: number; brightness: number; contrast: number; saturation: number; vibrance: number;
  temp: number; tint: number; hueDeg: number; highlights: number; shadows: number;
  lift: [number, number, number]; gamma: [number, number, number]; gain: [number, number, number];
  mono: number; sepia: number;
  splitSh: [number, number, number]; splitHi: [number, number, number]; splitAmt: number; splitBal: number;
  fade: number; vignette: number; vigSoft: number; sharpen: number; grain: number;
}
export interface ColorPass { kind: 'uber'; params: UberParams; extraEffects?: EffectPass[] /* e.g. preset bloom */ }

export interface EffectPass {
  type: string;                            // catalog effect id
  params: Record<string, number | boolean | [number, number, number]>; // resolved (keyframes applied, colours → rgb 0..1)
  timeSec: number;                         // clip-local seconds (for animated effects)
  frameIndex: number;                      // floor(timeSec*fps) for frame-quantised noise
}

export interface VisualLayer {
  kind: 'visual';
  clipId: ID;
  source: SourceRef;
  /** Upright source size in px (after rotation); text/emoji: filled in by the rasterizer at render time (0 here). */
  sourceSize: { w: number; h: number };
  rotation: 0 | 90 | 180 | 270;            // display rotation the compositor must apply when sampling (preview decode of rotated originals)
  crop: Crop;
  fit: 'contain' | 'natural' | 'emoji' | 'cover';  // base-size rule (§6.2); 'cover' only for background
  transform: ResolvedTransform;            // keyframes + whole-layer anim deltas applied
  opacity: number;                         // 0..1, includes anim opacity
  blend: BlendMode;
  blurPx: number;                          // whole-layer anim blur (0 = none)
  chroma: ChromaPlan | null;
  colorPasses: ColorPass[];                // [filter, adjust] — empty when neutral
  effects: EffectPass[];
  mask: MaskPlan | null;
}

export interface TransitionLayer {
  kind: 'transition';
  transitionId: ID;
  type: string;
  progress: number;                        // eased, 0..1
  params: Record<string, number | boolean | [number, number, number]>;
  from: VisualLayer;                       // each rendered to its own canvas-sized FBO first
  to: VisualLayer;
}

export interface AdjustLayer {
  kind: 'adjust';
  clipId: ID;
  /** Operates on the accumulator (everything below). */
  op: { kind: 'effect'; pass: EffectPass } | { kind: 'color'; pass: ColorPass };
  opacity: number;                         // 1 (reserved for P1 intensity-by-opacity)
}

/* ───────── audio ───────── */
export interface AudioPlanSegment {
  clipId: ID;
  assetId: ID;
  timelineStart: Ticks;                    // inclusive
  timelineEnd: Ticks;                      // exclusive
  sourceStart: Ticks;                      // source time at timelineStart (startOffset-normalised)
  rate: number;
  preservePitch: boolean;
  reversed: boolean;
}
export interface AudioPlan { segments: AudioPlanSegment[] }

/* ───────── functions (implemented by W3) ───────── */
export declare function buildFramePlan(project: import('../../model/types.ts').Project, t: Ticks, mode: RenderMode): FramePlan;
export declare function buildAudioPlan(project: import('../../model/types.ts').Project, t0: Ticks, t1: Ticks): AudioPlan;
/** Linear gain of a clip at timeline time t: dbToGain(volume keyframes/static) × fade envelope × mute/track-mute/enabled. Same in preview and export. */
export declare function clipGainAt(project: import('../../model/types.ts').Project, clipId: ID, t: Ticks): number;
export declare function evalProp(clip: import('../../model/types.ts').Clip, prop: import('../../model/types.ts').AnimProp, local: Ticks, staticValue: number): number;
export declare function layerMatrix(canvas: { width: number; height: number }, base: { w: number; h: number }, tr: ResolvedTransform): Mat3;
export declare function baseRect(canvas: { width: number; height: number }, layer: VisualLayer, rasterSize?: { w: number; h: number }): { w: number; h: number };
