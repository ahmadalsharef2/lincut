// shared/commands/index.ts — W1. Every editing command (SPEC §6.4). Each is a pure (draft, args, ctx)
// mutator that ends with normalize(draft); run them through useProjectStore.getState().apply(cmd, args).
import type { Command } from './types.ts';
import * as insert from './insert.ts';
import * as edit from './edit.ts';
import * as props from './props.ts';
import * as transitions from './transitions.ts';
import * as project from './project.ts';

export type * from './types.ts';
export { defaultCtx, ok, fail } from './types.ts';
export { normalize } from './normalize.ts';
export { cloneClip } from './edit.ts';

export {
  insertMediaClip, addTextClip, addStickerClip, addEffectClip, addFilterClip, addAdjustmentClip,
} from './insert.ts';
export type {
  InsertTarget, InsertMediaClipArgs, AddTextClipArgs, AddStickerClipArgs, AddEffectClipArgs, AddFilterClipArgs, AddAdjustmentClipArgs,
} from './insert.ts';
export {
  moveClips, trimClip, splitClips, deleteClips, deleteLeft, deleteRight, duplicateClips, pasteClips, setSpeed,
} from './edit.ts';
export type {
  MoveClipsArgs, TrimClipArgs, SplitClipsArgs, DeleteClipsArgs, DeleteSideArgs, DuplicateClipsArgs, PasteClipsArgs, SetSpeedArgs,
} from './edit.ts';
export {
  updateClip, setClipValue, toggleKeyframe, setKeyframe, removeKeyframe, moveKeyframe, setKeyframeEase,
  applyFilterToClip, addEffectToClip, removeEffectFromClip, reorderEffect, setMask, setChroma,
} from './props.ts';
export type {
  UpdateClipArgs, SetClipValueArgs, ToggleKeyframeArgs, SetKeyframeArgs, RemoveKeyframeArgs, MoveKeyframeArgs,
  SetKeyframeEaseArgs, ApplyFilterToClipArgs, AddEffectToClipArgs, RemoveEffectFromClipArgs, ReorderEffectArgs,
  SetMaskArgs, SetChromaArgs,
} from './props.ts';
export { addTransition, updateTransition, removeTransition, applyTransitionToAll } from './transitions.ts';
export type { AddTransitionArgs, UpdateTransitionArgs, RemoveTransitionArgs, ApplyTransitionToAllArgs } from './transitions.ts';
export {
  addAssets, removeAsset, relinkAsset, setCanvas, setTrackFlags, renameProject, setCoverSettings,
  addMarker, updateMarker, removeMarker,
} from './project.ts';
export type {
  AddAssetsArgs, RemoveAssetArgs, RelinkAssetArgs, SetCanvasArgs, SetTrackFlagsArgs, RenameProjectArgs, SetCoverArgs,
  AddMarkerArgs, UpdateMarkerArgs, RemoveMarkerArgs,
} from './project.ts';

type AnyCommand = Command<never>;
const NOT_COMMANDS = new Set(['cloneClip', 'insertIntoMain', 'trimOne']);

function pick(mod: Record<string, unknown>): Record<string, AnyCommand> {
  const out: Record<string, AnyCommand> = {};
  for (const [k, v] of Object.entries(mod)) if (typeof v === 'function' && !NOT_COMMANDS.has(k)) out[k] = v as AnyCommand;
  return out;
}

/** Commands by export name (test hooks / scripting). */
export const COMMANDS: Readonly<Record<string, AnyCommand>> = {
  ...pick(insert), ...pick(edit), ...pick(props), ...pick(transitions), ...pick(project),
};
