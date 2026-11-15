// shared/catalog/transitions.ts — W3. 36 transitions (SPEC §15.3), centred on the cut, default 0.5 s.
// Direction/variant is encoded in the id (e.g. 'wipe-left'); numeric params are 0..100 sliders,
// `shader` gives the gl-transitions unit range the GL program maps to.
import type { EffectParamValue } from '../model/types.ts';
import type { ParamDef, TransitionCategory, TransitionDef } from './types.ts';
import { defaultParams } from './effects.ts';

const num = (key: string, label: string, def: number, shader: [number, number]): ParamDef =>
  ({ key, label, kind: 'number', min: 0, max: 100, default: def, step: 1, shader });
const smooth = (def: number) => num('smoothness', 'Softness', def, [0, 1]);

export const TRANSITION_CATEGORIES: readonly TransitionCategory[] = ['Basic', 'Slide', 'Wipe & Shape', 'Camera', 'Blur', 'Distort', 'Glitch', '3D & Light'];
export const DEFAULT_TRANSITION_SEC = 0.5;

const T = (id: string, name: string, category: TransitionCategory, source: string, params: ParamDef[] = []): TransitionDef =>
  ({ id, name, category, source, params, defaultEase: 'linear' });

export const TRANSITIONS: readonly TransitionDef[] = [
  T('dissolve', 'Dissolve', 'Basic', 'own'),
  T('fade-black', 'Dip to Black', 'Basic', 'FadeColor'),
  T('fade-white', 'Dip to White', 'Basic', 'FadeColor'),
  T('flash', 'Flash', 'Basic', 'own'),

  T('slide-left', 'Slide ←', 'Slide', 'own'),
  T('slide-right', 'Slide →', 'Slide', 'own'),
  T('slide-up', 'Slide ↑', 'Slide', 'own'),
  T('slide-down', 'Slide ↓', 'Slide', 'own'),
  T('push-left', 'Push ←', 'Slide', 'Directional'),
  T('push-right', 'Push →', 'Slide', 'Directional'),
  T('push-up', 'Push ↑', 'Slide', 'Directional'),
  T('push-down', 'Push ↓', 'Slide', 'Directional'),
  T('whip-pan', 'Whip', 'Slide', 'WhipPan'),

  T('wipe-left', 'Wipe ←', 'Wipe & Shape', 'DirectionalWipe', [smooth(50)]),
  T('wipe-right', 'Wipe →', 'Wipe & Shape', 'DirectionalWipe', [smooth(50)]),
  T('wipe-up', 'Wipe ↑', 'Wipe & Shape', 'DirectionalWipe', [smooth(50)]),
  T('wipe-down', 'Wipe ↓', 'Wipe & Shape', 'DirectionalWipe', [smooth(50)]),
  T('circle-open', 'Iris Open', 'Wipe & Shape', 'CircleOpen', [smooth(30)]),
  T('circle-close', 'Iris Close', 'Wipe & Shape', 'CircleOpen', [smooth(30)]),
  T('clock-wipe', 'Clock', 'Wipe & Shape', 'own'),
  T('heart', 'Heart', 'Wipe & Shape', 'HeartWipe'),
  T('star', 'Star', 'Wipe & Shape', 'StarWipe'),

  T('zoom-in', 'Zoom In', 'Camera', 'SimpleZoom'),
  T('zoom-out', 'Zoom Out', 'Camera', 'SimpleZoomOut'),
  T('zoom-in-out', 'Zoom Through', 'Camera', 'ZoomInOut'),
  T('pull-in', 'Rush', 'Camera', 'CrossZoom', [num('strength', 'Strength', 40, [0, 1])]),
  T('spin', 'Spin', 'Camera', 'RotateScaleFade'),

  T('blur-dissolve', 'Defocus', 'Blur', 'DefocusBlur', [num('amount', 'Blur', 50, [0, 2])]),

  T('ripple', 'Ripple', 'Distort', 'Ripple', [num('amplitude', 'Amplitude', 50, [0, 200]), num('speed', 'Speed', 50, [0, 100])]),
  T('swirl', 'Twist', 'Distort', 'Swirl'),
  T('crosswarp', 'Warp', 'Distort', 'CrossWarp'),

  T('glitch', 'Glitch', 'Glitch', 'GlitchMemories'),
  T('pixelize', 'Pixel Dissolve', 'Glitch', 'Pixelize'),

  T('cube', 'Cube', '3D & Light', 'Cube', [num('reflection', 'Reflection', 40, [0, 1])]),
  T('burn', 'Burn', '3D & Light', 'BurnThrough', [{ key: 'color', label: 'Color', kind: 'color', default: '#FF8000' }]),
  T('film-burn', 'Film Burn', '3D & Light', 'FilmBurn'),
];

export const TRANSITION_IDS: readonly string[] = TRANSITIONS.map((t) => t.id);
const byId = new Map(TRANSITIONS.map((t) => [t.id, t] as const));
export const getTransition = (id: string): TransitionDef | undefined => byId.get(id);
export const transitionsInCategory = (c: TransitionCategory): TransitionDef[] => TRANSITIONS.filter((t) => t.category === c);
export const defaultTransitionParams = (id: string): Record<string, EffectParamValue> => defaultParams(getTransition(id)?.params ?? []);
