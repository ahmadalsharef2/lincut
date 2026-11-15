// shared/commands/catalog-bridge.ts — W1. The only place commands touch W3's catalog.
import type { EffectParamValue, Ease } from '../model/types.ts';
import { defaultEffectParams, getEffect } from '../catalog/effects.ts';
import { defaultTransitionParams, getTransition } from '../catalog/transitions.ts';
import { getFilter } from '../catalog/filters.ts';
import { setEffectParamRangeResolver } from '../model/props.ts';

setEffectParamRangeResolver((type, key) => {
  const def = getEffect(type)?.params.find((p) => p.key === key);
  if (def && def.kind === 'number') return { min: def.min, max: def.max };
  return null;
});

export function effectInfo(type: string): { name: string; params: Record<string, EffectParamValue>; known: boolean } {
  const def = getEffect(type);
  return { name: def?.name ?? type, params: defaultEffectParams(type), known: !!def };
}

export function transitionInfo(type: string): { name: string; params: Record<string, EffectParamValue>; ease: Ease; known: boolean } {
  const def = getTransition(type);
  return { name: def?.name ?? type, params: defaultTransitionParams(type), ease: def?.defaultEase ?? 'linear', known: !!def };
}

export function filterName(presetId: string): string {
  return getFilter(presetId)?.name ?? presetId;
}
