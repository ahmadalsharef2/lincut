// src/store/index.ts — W1. Store barrel + cross-store wiring (selection pruning, media events, autosave).
import { useProjectStore } from './project'
import { useEditorStore, EMPTY_SELECTION } from './editor'
import { installMediaEvents } from './media'
import { startAutosave } from './autosave'

export * from './project'
export * from './editor'
export * from './playhead'
export * from './media'
export * from './autosave'

let wired = false
/** Idempotent; runs on import. Prunes stale selection after edits/undo and starts autosave + media events. */
export function installStores(): void {
  if (wired) return
  wired = true
  let last = useProjectStore.getState().project
  useProjectStore.subscribe((s) => {
    const p = s.project
    if (p === last) return
    const switched = (last?.id ?? null) !== (p?.id ?? null)
    last = p
    const ed = useEditorStore.getState()
    const sel = ed.selection
    if (!p || switched) {
      if (sel.clipIds.length || sel.transitionId || sel.keyframe) useEditorStore.setState({ selection: EMPTY_SELECTION })
      return
    }
    const clipIds = sel.clipIds.filter((id) => p.clips[id])
    const transitionId = sel.transitionId && p.transitions[sel.transitionId] ? sel.transitionId : null
    const keyframe = sel.keyframe && p.clips[sel.keyframe.clipId]?.keyframes[sel.keyframe.prop]?.some((k) => k.id === sel.keyframe?.keyId) ? sel.keyframe : null
    if (clipIds.length !== sel.clipIds.length || transitionId !== sel.transitionId || keyframe !== sel.keyframe) {
      useEditorStore.setState({ selection: { clipIds, transitionId, keyframe } })
    }
  })
  if (typeof window !== 'undefined' && window.lincut) {
    installMediaEvents()
    startAutosave()
  }
}

installStores()
