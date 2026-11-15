// shared/render/plan/index.ts — W3. Public entry of the render plan (SPEC §7.1).
export type {
  Mat3, RenderMode, FramePlan, BackgroundPlan, LayerPlan, SourceRef, TextRasterRequest, TextUnitAnim, ResolvedTransform,
  MaskPlan, ChromaPlan, UberParams, ColorPass, EffectPass, VisualLayer, TransitionLayer, AdjustLayer, AudioPlanSegment, AudioPlan,
} from './types.ts';
export { buildFramePlan, buildVisualLayer, clipAtOnTrack, textRasterKey } from './build-frame.ts';
export type { PlannedTextRequest } from './build-frame.ts';
export { buildAudioPlan } from './build-audio.ts';
export { clipGainAt, clipGainForClip, clipGainCurve, clipIsAudible, fadeEnvelope } from './gain.ts';
export { evalProp, evalTrack, hasKeys, keyNear, adjacentKeys } from './keyframes.ts';
export { layerMatrix, baseRect, applyMat3, invertMat3, layerCorners, hitLayer, mulMat3, emojiBasePx, canvasPxScale, IDENTITY_TRANSFORM } from './layout.ts';
export { E, cubicBezier, easeFn, applyEase, clamp01, lerp } from './easing.ts';
export type { EaseFn, NamedEasing } from './easing.ts';
export {
  clipEnd, clipLocal, isActiveAt, rawSourceTime, sourceTimeAt, clampSourceTime, assetFrameTicks, sourceOut, sourceToLocal,
  durationForRate, keyTimeScaleForRate, maxDurationFor,
} from './speed.ts';
export { NEUTRAL_UBER, neutralUber, adjustToUber, filterToUber, isNeutralUber, hexToRgb01, hexAlpha, keyCbCr, ADJUST_KEYS } from './color.ts';
export { activeAnim, layerAnim, unitAnimState, unitT, evalAnimPreset, identityAnim, hash01, WHOLE_LAYER_H } from './anim.ts';
export type { AnimState, AnimCtx, ActiveAnim } from './anim.ts';
