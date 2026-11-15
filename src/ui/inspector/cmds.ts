// Composite commands built from the shared command set, so a multi-clip edit stays one step.
import type { AnimProp, ID, Project, Ticks } from '../../../shared/model/types'
import { applyFilterToClip, setClipValue, toggleKeyframe, updateClip } from '../../../shared/commands/index'

type Draft = Project
type Ctx = Parameters<typeof setClipValue>[2]
export type ClipPatch = Parameters<typeof updateClip>[1]['patch']

export interface SetManyArgs {
  clipIds: ID[]
  prop: AnimProp
  value: number
  at: Ticks
}

export function setValueMany(draft: Draft, args: SetManyArgs, ctx: Ctx): void {
  for (const clipId of args.clipIds) {
    if (draft.clips[clipId]) setClipValue(draft, { clipId, prop: args.prop, value: args.value, at: args.at }, ctx)
  }
}

export function toggleKeyMany(draft: Draft, args: { clipIds: ID[]; prop: AnimProp; at: Ticks }, ctx: Ctx): void {
  for (const clipId of args.clipIds) {
    if (draft.clips[clipId]) toggleKeyframe(draft, { clipId, prop: args.prop, at: args.at }, ctx)
  }
}

export function patchMany(draft: Draft, args: { patches: { clipId: ID; patch: ClipPatch }[] }, ctx: Ctx): void {
  for (const p of args.patches) {
    if (draft.clips[p.clipId]) updateClip(draft, { clipId: p.clipId, patch: p.patch }, ctx)
  }
}

/** "Apply to all": the same filter preset on every video/image clip of the project. */
export function applyFilterToAll(draft: Draft, args: { presetId: string | null; intensity?: number }, ctx: Ctx): void {
  for (const c of Object.values(draft.clips)) {
    if (c.type === 'video' || c.type === 'image') {
      applyFilterToClip(draft, { clipId: c.id, presetId: args.presetId, intensity: args.intensity }, ctx)
    }
  }
}
