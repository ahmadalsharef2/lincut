// shared/catalog/effects.ts — W3. 25 video effects (SPEC §15.2).
// Params are stored and passed to the GL program in UI units (0..100 unless a range is given);
// `shader` gives the linear map to shader units that the GL program applies (H = output height).
import type { EffectParamValue } from '../model/types.ts';
import type { EffectCategory, EffectDef, ParamDef } from './types.ts';

const num = (key: string, label: string, def: number, min = 0, max = 100, shader?: [number, number], unit?: string): ParamDef =>
  ({ key, label, kind: 'number', min, max, default: def, step: 1, shader, unit });
const bool = (key: string, label: string, def: boolean): ParamDef => ({ key, label, kind: 'bool', default: def });
const color = (key: string, label: string, def: string): ParamDef => ({ key, label, kind: 'color', default: def });

export const EFFECT_CATEGORIES: readonly EffectCategory[] = ['Blur', 'Glitch', 'Retro', 'Motion', 'Light', 'Stylize', 'Distort'];

export const EFFECTS: readonly EffectDef[] = [
  { id: 'blur', name: 'Soft Blur', category: 'Blur', animated: false, params: [num('amount', 'Amount', 50, 0, 100, [0, 0.03], 'σ·H')] },
  { id: 'zoom-blur', name: 'Zoom Blur', category: 'Blur', animated: false, params: [num('strength', 'Strength', 50, 0, 100, [0, 0.6]), num('centerX', 'Center X', 0, -50, 50, [-0.5, 0.5]), num('centerY', 'Center Y', 0, -50, 50, [-0.5, 0.5])] },
  { id: 'motion-blur', name: 'Motion Blur', category: 'Blur', animated: false, params: [num('length', 'Length', 40, 0, 100, [0, 0.1]), num('angle', 'Angle', 0, 0, 360, [0, 360], '°')] },
  { id: 'rgb-split', name: 'RGB Split', category: 'Glitch', animated: true, params: [num('offset', 'Offset', 40, 0, 100, [0, 0.02]), num('radial', 'Radial', 0), bool('animate', 'Animate', true)] },
  { id: 'glitch', name: 'Digital Glitch', category: 'Glitch', animated: true, params: [num('intensity', 'Intensity', 60), num('speed', 'Speed', 50, 0, 100, [5, 30], 'fps')] },
  { id: 'vhs', name: 'Tape', category: 'Retro', animated: true, params: [num('intensity', 'Intensity', 70)] },
  { id: 'old-film', name: 'Old Film', category: 'Retro', animated: true, params: [num('intensity', 'Intensity', 70)] },
  { id: 'grain', name: 'Film Grain', category: 'Retro', animated: true, params: [num('amount', 'Amount', 40), bool('color', 'Color', false)] },
  { id: 'shake', name: 'Camera Shake', category: 'Motion', animated: true, params: [num('intensity', 'Intensity', 50), num('frequency', 'Frequency', 50, 0, 100, [2, 16], 'Hz')] },
  { id: 'heartbeat', name: 'Heartbeat', category: 'Motion', animated: true, params: [num('intensity', 'Intensity', 60), num('bpm', 'BPM', 100, 40, 200, [40, 200])] },
  { id: 'flash', name: 'Strobe', category: 'Light', animated: true, params: [num('intensity', 'Intensity', 70), num('rate', 'Rate', 30, 0, 100, [0.5, 8], 'Hz'), num('decay', 'Decay', 50, 0, 100, [2, 16])] },
  { id: 'bw-flash', name: 'Mono Flash', category: 'Light', animated: true, params: [num('intensity', 'Intensity', 80), num('rate', 'Rate', 30, 0, 100, [0.5, 8], 'Hz')] },
  { id: 'light-leak', name: 'Light Leak', category: 'Light', animated: true, params: [num('intensity', 'Intensity', 60), num('speed', 'Speed', 30)] },
  { id: 'bloom', name: 'Glow', category: 'Light', animated: false, params: [num('intensity', 'Intensity', 40), num('threshold', 'Threshold', 60), num('radius', 'Radius', 40, 0, 100, [0.005, 0.04], 'σ·H')] },
  { id: 'neon-edge', name: 'Neon Edges', category: 'Stylize', animated: true, params: [num('intensity', 'Intensity', 70), num('threshold', 'Threshold', 30), num('darken', 'Darken', 60), color('color', 'Color', '#3DDC97'), bool('cycle', 'Color cycle', false)] },
  { id: 'pixelate', name: 'Pixelate', category: 'Stylize', animated: false, params: [num('size', 'Size', 30, 0, 100, [4, 80], 'px@1080')] },
  { id: 'posterize', name: 'Posterize', category: 'Stylize', animated: false, params: [num('levels', 'Levels', 5, 2, 16, [2, 16])] },
  { id: 'duotone', name: 'Duotone', category: 'Stylize', animated: false, params: [color('colorA', 'Shadows', '#1B1464'), color('colorB', 'Highlights', '#FFB347'), num('amount', 'Amount', 100)] },
  { id: 'invert', name: 'Invert', category: 'Stylize', animated: false, params: [num('amount', 'Amount', 100)] },
  { id: 'mirror', name: 'Mirror', category: 'Distort', animated: false, params: [{ key: 'mode', label: 'Mode', kind: 'enum', default: 0, options: [{ value: 0, label: 'Horizontal' }, { value: 1, label: 'Vertical' }, { value: 2, label: 'Quad' }] }] },
  { id: 'kaleidoscope', name: 'Kaleidoscope', category: 'Distort', animated: true, params: [num('segments', 'Segments', 6, 2, 16, [2, 16]), num('angle', 'Angle', 0, 0, 360, [0, 360], '°'), num('spin', 'Spin', 0)] },
  { id: 'fisheye', name: 'Fisheye', category: 'Distort', animated: false, params: [num('strength', 'Strength', 50, -100, 100, [-1, 1])] },
  { id: 'swirl', name: 'Swirl', category: 'Distort', animated: false, params: [num('angle', 'Angle', 50, -100, 100, [-6.2831853, 6.2831853], 'rad'), num('radius', 'Radius', 50, 0, 100, [0, 0.8])] },
  { id: 'wave', name: 'Wave', category: 'Distort', animated: true, params: [num('amplitude', 'Amplitude', 30, 0, 100, [0, 0.03]), num('frequency', 'Frequency', 40, 0, 100, [2, 10]), num('speed', 'Speed', 50)] },
  { id: 'vignette-pulse', name: 'Pulse Vignette', category: 'Light', animated: true, params: [num('intensity', 'Intensity', 60), num('rate', 'Rate', 30, 0, 100, [0.25, 4], 'Hz'), color('tint', 'Tint', '#000000')] },
];

export const EFFECT_IDS: readonly string[] = EFFECTS.map((e) => e.id);
const byId = new Map(EFFECTS.map((e) => [e.id, e] as const));
export const getEffect = (id: string): EffectDef | undefined => byId.get(id);
export const effectsInCategory = (c: EffectCategory): EffectDef[] => EFFECTS.filter((e) => e.category === c);

export function defaultParams(defs: readonly ParamDef[]): Record<string, EffectParamValue> {
  const out: Record<string, EffectParamValue> = {};
  for (const p of defs) out[p.key] = p.default;
  return out;
}
/** Catalog defaults for a new EffectInstance.params. */
export const defaultEffectParams = (id: string): Record<string, EffectParamValue> => defaultParams(getEffect(id)?.params ?? []);

/** Linear map of a UI-unit value to shader units per the param's `shader` range (helper for W4). */
export function toShaderUnits(def: ParamDef, v: number): number {
  if (def.kind !== 'number' || !def.shader) return v;
  const u = (v - def.min) / (def.max - def.min || 1);
  return def.shader[0] + u * (def.shader[1] - def.shader[0]);
}
