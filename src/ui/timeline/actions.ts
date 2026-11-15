// Timeline editing actions shared by the toolbar, the context menu and timeline-scope keys.
// Exported as `timelineActions` so the shortcut dispatcher (W7a) can reuse them.
import type { Clip, ID, Project, Ticks } from '../../../shared/model/types'
import { secToTicks, ticksPerFrame } from '../../../shared/time'
import * as commandModule from '../../../shared/commands/index'
import {
  splitClips,
  deleteClips,
  deleteLeft,
  deleteRight,
  duplicateClips,
  pasteClips,
  updateClip,
  addTransition,
  removeTransition,
  moveClips,
} from '../../../shared/commands/index'
import { useProjectStore, type Command } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { playheadStore } from '../../store/playhead'
import { openCropDialog } from '../player/bus'

export const DEFAULT_TRANSITION_TYPE = 'dissolve'
export const DEFAULT_TRANSITION_SEC = 0.5

const project = (): Project | null => useProjectStore.getState().project
const playhead = (): Ticks => playheadStore.getState().t
const frameTicks = (p: Project): Ticks => ticksPerFrame(p.canvas.fps)
const snapFrame = (p: Project, t: Ticks): Ticks => Math.round(t / frameTicks(p)) * frameTicks(p)

export function getSelectedIds(): ID[] {
  return useEditorStore.getState().selection?.clipIds ?? []
}

export function setSelection(clipIds: ID[]): void {
  useEditorStore.setState((s) => ({ selection: { ...s.selection, clipIds, transitionId: null, keyframe: null } }))
}

export function selectTransition(transitionId: ID | null): void {
  useEditorStore.setState((s) => ({ selection: { ...s.selection, clipIds: [], transitionId, keyframe: null } }))
}

export function clearSelection(): void {
  useEditorStore.setState((s) => ({ selection: { ...s.selection, clipIds: [], transitionId: null, keyframe: null } }))
}

function selectedClips(p: Project): Clip[] {
  return getSelectedIds()
    .map((id) => p.clips[id])
    .filter((c): c is Clip => !!c)
}

function isLocked(p: Project, c: Clip): boolean {
  return !!p.tracks[c.trackId]?.locked
}

/** Selected, unlocked clips strictly containing t. */
function selectedUnder(p: Project, t: Ticks): ID[] {
  return selectedClips(p)
    .filter((c) => !isLocked(p, c) && c.start < t && c.start + c.duration > t)
    .map((c) => c.id)
}

/** Run a list of argument sets through one command as a single undo step. */
function applyMany<A>(cmd: Command<A>, list: A[], label: string): void {
  if (!list.length) return
  if (list.length === 1) {
    useProjectStore.getState().apply(cmd, list[0], label)
    return
  }
  const composite: Command<null> = (draft, _args, ctx) => {
    for (const a of list) cmd(draft, a, ctx)
    return { ok: true }
  }
  useProjectStore.getState().apply(composite, null, label)
}

type UpdateArgs = Parameters<typeof updateClip>[1]

export const timelineActions = {
  split(all = false): void {
    const p = project()
    if (!p) return
    const at = snapFrame(p, playhead())
    if (all) {
      useProjectStore.getState().apply(splitClips, { clipIds: 'all', at }, 'Split all')
      return
    }
    const sel = selectedUnder(p, at)
    useProjectStore.getState().apply(splitClips, { clipIds: sel.length ? sel : 'auto', at }, 'Split')
  },

  /** Blade click: split one clip at t. */
  splitAt(clipId: ID, t: Ticks): void {
    const p = project()
    if (!p) return
    const at = snapFrame(p, t)
    const c = p.clips[clipId]
    if (!c || at <= c.start || at >= c.start + c.duration) return
    useProjectStore.getState().apply(splitClips, { clipIds: [clipId], at }, 'Split')
  },

  deleteLeft(): void {
    const p = project()
    if (!p) return
    const at = snapFrame(p, playhead())
    const sel = selectedUnder(p, at)
    useProjectStore.getState().apply(deleteLeft, sel.length ? { at, clipIds: sel } : { at }, 'Delete left')
  },

  deleteRight(): void {
    const p = project()
    if (!p) return
    const at = snapFrame(p, playhead())
    const sel = selectedUnder(p, at)
    useProjectStore.getState().apply(deleteRight, sel.length ? { at, clipIds: sel } : { at }, 'Delete right')
  },

  deleteSelection(ripple = false): void {
    const p = project()
    if (!p) return
    const sel = useEditorStore.getState().selection
    if (sel?.transitionId && p.transitions[sel.transitionId]) {
      useProjectStore.getState().apply(removeTransition, { transitionId: sel.transitionId }, 'Delete transition')
      clearSelection()
      return
    }
    const ids = selectedClips(p)
      .filter((c) => !isLocked(p, c))
      .map((c) => c.id)
    if (!ids.length) return
    useProjectStore.getState().apply(deleteClips, ripple ? { clipIds: ids, ripple: true } : { clipIds: ids }, 'Delete')
    clearSelection()
  },

  duplicate(): void {
    const p = project()
    if (!p) return
    const ids = selectedClips(p).map((c) => c.id)
    if (!ids.length) return
    const r = useProjectStore.getState().apply(duplicateClips, { clipIds: ids }, 'Duplicate')
    if (r?.ok && r.createdIds?.length) setSelection(r.createdIds)
  },

  copy(): void {
    const p = project()
    if (!p) return
    const clips = selectedClips(p)
    if (!clips.length) return
    useEditorStore.setState({ clipboard: clips.map((c) => structuredClone(c)) })
  },

  cut(): void {
    timelineActions.copy()
    timelineActions.deleteSelection(false)
  },

  paste(): void {
    const p = project()
    const clips = useEditorStore.getState().clipboard
    if (!p || !clips?.length) return
    const r = useProjectStore.getState().apply(pasteClips, { clips, at: snapFrame(p, playhead()) }, 'Paste')
    if (r?.ok && r.createdIds?.length) setSelection(r.createdIds)
  },

  selectAll(): void {
    const p = project()
    if (!p) return
    setSelection(Object.keys(p.clips).filter((id) => !isLocked(p, p.clips[id])))
  },

  /** [ / ] : select every clip left / right of the playhead. */
  selectSide(side: 'left' | 'right'): void {
    const p = project()
    if (!p) return
    const t = playhead()
    const ids = Object.values(p.clips)
      .filter((c) => !isLocked(p, c) && (side === 'left' ? c.start < t : c.start + c.duration > t))
      .map((c) => c.id)
    setSelection(ids)
  },

  nudge(frames: number): void {
    const p = project()
    if (!p) return
    const ids = selectedClips(p)
      .filter((c) => !isLocked(p, c))
      .map((c) => c.id)
    if (!ids.length) return
    useProjectStore.getState().apply(moveClips, { clipIds: ids, delta: frames * frameTicks(p) }, 'Nudge')
  },

  flipH(): void {
    const p = project()
    if (!p) return
    const list: UpdateArgs[] = []
    for (const c of selectedClips(p)) {
      if (isLocked(p, c) || !('transform' in c)) continue
      list.push({ clipId: c.id, patch: { transform: { flipH: !c.transform.flipH } } } as UpdateArgs)
    }
    applyMany(updateClip, list, 'Mirror')
  },

  rotate90(): void {
    const p = project()
    if (!p) return
    const list: UpdateArgs[] = []
    for (const c of selectedClips(p)) {
      if (isLocked(p, c) || !('transform' in c)) continue
      list.push({ clipId: c.id, patch: { transform: { rotation: c.transform.rotation + 90 } } } as UpdateArgs)
    }
    applyMany(updateClip, list, 'Rotate')
  },

  /** The crop dialog belongs to the player (W5 bus). */
  crop(): void {
    const p = project()
    if (!p) return
    const c = selectedClips(p).find((x) => x.type === 'video' || x.type === 'image')
    if (c) openCropDialog(c.id)
  },

  toggleEnabled(): void {
    const p = project()
    if (!p) return
    const list: UpdateArgs[] = selectedClips(p)
      .filter((c) => !isLocked(p, c))
      .map((c) => ({ clipId: c.id, patch: { enabled: !c.enabled } }) as UpdateArgs)
    applyMany(updateClip, list, 'Deactivate clip')
  },

  addDefaultTransition(trackId: ID, fromClipId: ID, toClipId: ID, type = DEFAULT_TRANSITION_TYPE): void {
    const p = project()
    if (!p) return
    const duration = snapFrame(p, secToTicks(DEFAULT_TRANSITION_SEC))
    const r = useProjectStore
      .getState()
      .apply(addTransition, { trackId, fromClipId, toClipId, type, duration }, 'Add transition')
    if (r?.ok) {
      const tr = Object.values(useProjectStore.getState().project?.transitions ?? {}).find(
        (x) => x.fromClipId === fromClipId && x.toClipId === toClipId,
      )
      if (tr) selectTransition(tr.id)
    }
  },

  /** P1 command; present only when W1 ships it. */
  canSeparateAudio(): boolean {
    return typeof (commandModule as Record<string, unknown>)['extractAudio'] === 'function'
  },

  separateAudio(): void {
    const p = project()
    const extractAudio = (commandModule as Record<string, unknown>)['extractAudio'] as Command<{ clipId: ID }> | undefined
    if (!p || !extractAudio) return
    const list = selectedClips(p)
      .filter((c) => c.type === 'video' && !isLocked(p, c))
      .map((c) => ({ clipId: c.id }))
    applyMany(extractAudio, list, 'Separate audio')
  },
}

export type TimelineActions = typeof timelineActions
