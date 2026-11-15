// shared/catalog/types.ts — W3. Shared shapes for every catalog list.
import type { Ease, HexColor } from '../model/types.ts';
import type { UberParams } from '../render/plan/types.ts';

/** One editable parameter of an effect or transition.
 *  Values are stored in the model (EffectInstance.params / Transition.params) in these UI units,
 *  and the render plan passes them through in the same units (keyframes applied, colours → rgb 0..1).
 *  `shader` documents the linear map [min,max] → shader units that the GL program applies (informational). */
export type ParamDef =
  | { key: string; label: string; kind: 'number'; min: number; max: number; default: number; step?: number; unit?: string; shader?: [number, number] }
  | { key: string; label: string; kind: 'bool'; default: boolean }
  | { key: string; label: string; kind: 'color'; default: HexColor }
  | { key: string; label: string; kind: 'enum'; default: number; options: { value: number; label: string }[] };

export interface FilterDef {
  id: string;
  name: string;
  category: FilterCategory;
  /** Uber-shader units (R§12.3); unlisted params are neutral. Intensity lerps every one from neutral. */
  params: Partial<UberParams>;
  /** Extra bloom pass strength at intensity 1 (0..1), e.g. Dreamy 0.3. */
  bloom?: number;
  /** Representative swatch colours for the UI thumbnail (no image assets needed). */
  swatch: [HexColor, HexColor];
}
export type FilterCategory = 'Featured' | 'Portrait' | 'Cinematic' | 'Retro' | 'Mono' | 'Cool';

export type EffectCategory = 'Blur' | 'Glitch' | 'Retro' | 'Motion' | 'Light' | 'Stylize' | 'Distort';
export interface EffectDef {
  id: string;
  name: string;
  category: EffectCategory;
  params: ParamDef[];
  /** true when the shader animates by itself over time (uses EffectPass.timeSec). */
  animated: boolean;
}

export type TransitionCategory = 'Basic' | 'Slide' | 'Wipe & Shape' | 'Camera' | 'Blur' | 'Distort' | 'Glitch' | '3D & Light';
export interface TransitionDef {
  id: string;
  name: string;
  category: TransitionCategory;
  params: ParamDef[];
  /** gl-transitions source name (MIT) or 'own'. */
  source: string;
  defaultEase: Ease;
}

export type AnimPhase = 'in' | 'out' | 'loop';
export type AnimUnit = 'none' | 'char' | 'word' | 'line';
export interface AnimDef {
  id: string;
  name: string;
  phase: AnimPhase;
  /** 'none' = whole-layer preset (layer deltas); otherwise applied per unit by the text rasterizer. */
  unit: AnimUnit;
  spread: number;
  /** out presets: the in preset they mirror (t' = 1 − t). */
  mirrorOf?: string;
  /** stagger units last → first. */
  reverseOrder?: boolean;
  /** Which clip types offer it in the UI. */
  targets: ('text' | 'sticker' | 'video' | 'image')[];
}

export type EmojiCategory = 'smileys' | 'gestures' | 'hearts' | 'animals' | 'food' | 'travel' | 'activities' | 'objects' | 'symbols';
export interface EmojiDef { char: string; category: EmojiCategory; keywords: string[] }

export interface FontDef {
  family: string;
  /** file name under assets/fonts/ (may be absent on disk; then the system font of that family is used). */
  file: string | null;
  weights: number[];
  category: 'sans' | 'serif' | 'display' | 'script' | 'mono' | 'arabic';
}
