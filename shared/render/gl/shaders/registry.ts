// Maps every catalog id (shared/catalog effects/transitions/filters) to a GL program.
import { getEffect } from '../../../catalog/effects.ts';
import { getTransition } from '../../../catalog/transitions.ts';
import { FILTER_IDS } from '../../../catalog/filters.ts';
import type { EffectProgram, PassParams } from './effects/types.ts';
import { ParamReader } from './effects/types.ts';
import type { TransitionProgram } from './transitions/types.ts';
import { blur, motionBlur, zoomBlur } from './effects/blur.ts';
import { glitch, rgbSplit } from './effects/glitch.ts';
import { grain, oldFilm, vhs } from './effects/retro.ts';
import { heartbeat, shake } from './effects/motion.ts';
import { bloom, bwFlash, flash, lightLeak, vignettePulse } from './effects/light.ts';
import { duotone, invert, neonEdge, pixelate, posterize } from './effects/stylize.ts';
import { fisheye, kaleidoscope, mirror, swirl, wave } from './effects/distort.ts';
import { dissolve, fadeBlack, fadeWhite, flashT } from './transitions/basic.ts';
import { push, slide, whipPan } from './transitions/slide.ts';
import { circle, clockWipe, heart, star, wipe } from './transitions/wipe.ts';
import { pullIn, spin, zoomIn, zoomInOut, zoomOut } from './transitions/camera.ts';
import { blurDissolve, burn, crosswarp, cube, filmBurn, glitchT, pixelize, ripple, swirlT } from './transitions/misc.ts';

export const EFFECT_PROGRAMS: Readonly<Record<string, EffectProgram>> = {
  blur,
  'zoom-blur': zoomBlur,
  'motion-blur': motionBlur,
  'rgb-split': rgbSplit,
  glitch,
  vhs,
  'old-film': oldFilm,
  grain,
  shake,
  heartbeat,
  flash,
  'bw-flash': bwFlash,
  'light-leak': lightLeak,
  bloom,
  'neon-edge': neonEdge,
  pixelate,
  posterize,
  duotone,
  invert,
  mirror,
  kaleidoscope,
  fisheye,
  swirl,
  wave,
  'vignette-pulse': vignettePulse,
};

export const TRANSITION_PROGRAMS: Readonly<Record<string, TransitionProgram>> = {
  dissolve,
  'fade-black': fadeBlack,
  'fade-white': fadeWhite,
  flash: flashT,
  'slide-left': slide('left'),
  'slide-right': slide('right'),
  'slide-up': slide('up'),
  'slide-down': slide('down'),
  'push-left': push('left'),
  'push-right': push('right'),
  'push-up': push('up'),
  'push-down': push('down'),
  'whip-pan': whipPan,
  'wipe-left': wipe('left'),
  'wipe-right': wipe('right'),
  'wipe-up': wipe('up'),
  'wipe-down': wipe('down'),
  'circle-open': circle(true),
  'circle-close': circle(false),
  'clock-wipe': clockWipe,
  heart,
  star,
  'zoom-in': zoomIn,
  'zoom-out': zoomOut,
  'zoom-in-out': zoomInOut,
  'pull-in': pullIn,
  spin,
  'blur-dissolve': blurDissolve,
  ripple,
  swirl: swirlT,
  crosswarp,
  glitch: glitchT,
  pixelize,
  cube,
  burn,
  'film-burn': filmBurn,
};

/** Every filter preset runs through the uber colour shader (params come from the plan's ColorPass). */
export const FILTER_PROGRAMS: Readonly<Record<string, 'uber'>> = Object.fromEntries(FILTER_IDS.map((id) => [id, 'uber' as const]));

export function effectProgram(type: string): EffectProgram | null {
  return EFFECT_PROGRAMS[type] ?? null;
}

/** Unknown transition ids fall back to a dissolve so a typo never blanks the frame. */
export function transitionProgram(type: string): TransitionProgram {
  return TRANSITION_PROGRAMS[type] ?? dissolve;
}

export function effectParams(type: string, p: PassParams | undefined): ParamReader {
  return new ParamReader(getEffect(type)?.params ?? [], p);
}

export function transitionParams(type: string, p: PassParams | undefined): ParamReader {
  return new ParamReader(getTransition(type)?.params ?? [], p);
}
