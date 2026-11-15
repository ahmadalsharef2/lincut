// src/store/project.ts — W1. The project document + undo history (SPEC §6.4).
// Every edit goes through apply(cmd, args) (one undo step) or begin/update/commit (one gesture = one step).
import { create } from 'zustand'
import { applyPatches, enablePatches, produce, produceWithPatches, setAutoFreeze, type Patch } from 'immer'
import type { EditorPrefs, ID, Project } from '../../shared/model/types'
import type { EditDefaults } from '../../shared/model/defaults'
import { DEFAULT_EDIT_DEFAULTS } from '../../shared/model/defaults'
import { newId } from '../../shared/model/ids'
import { checkInvariants } from '../../shared/model/invariants'
import { normalize } from '../../shared/commands/normalize'
import type { Command, CommandCtx, CommandResult } from '../../shared/commands/types'
import { useEditorStore } from './editor'

export type { Command, CommandCtx, CommandResult, DeepPartial } from '../../shared/commands/types'

enablePatches()
// Project objects are shared with many readers (engine, timeline canvas, export); never freeze them so an
// accidental in-place sort elsewhere cannot crash the app. History correctness relies on commands only.
setAutoFreeze(false)

interface HistoryEntry { label: string; patches: Patch[]; inverse: Patch[] }
interface Gesture { label: string; base: Project; patches: Patch[]; inverse: Patch[] }

const MAX_HISTORY = 200

export interface ProjectState {
  project: Project | null
  dirty: boolean
  canUndo: boolean
  canRedo: boolean
  /** Labels of the next undo/redo steps (menus, tooltips). */
  undoLabel: string | null
  redoLabel: string | null
  /** Increments on every document change (including undo/redo and editor prefs). */
  revision: number
  /** true while a begin/update/commit gesture is open. */
  inGesture: boolean
  /** Edit defaults handed to commands (durations from app settings). */
  settings: EditDefaults
  lastError: string | null
  /** Run one command as an undoable step. Commands are pure (draft, args) mutators from shared/commands. */
  apply<A>(cmd: Command<A>, args: A, label?: string): CommandResult
  begin(label: string): void
  /** Re-applied from the begin snapshot each time (no history growth). */
  update<A>(cmd: Command<A>, args: A): CommandResult
  commit(): void
  cancel(): void
  undo(): void
  redo(): void
  load(p: Project): void
  close(): void
  setEditorPref<K extends keyof EditorPrefs>(k: K, v: EditorPrefs[K]): void
  setEditDefaults(patch: Partial<EditDefaults>): void
  /** Autosave: the document at `revision` has been written. */
  markSaved(revision: number): void
}

let undoStack: HistoryEntry[] = []
let redoStack: HistoryEntry[] = []
let gesture: Gesture | null = null

const isDev = (() => {
  try {
    return Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV)
  } catch {
    return false
  }
})()

function makeCtx(settings: EditDefaults): CommandCtx {
  let selection: readonly ID[] = []
  try {
    selection = useEditorStore.getState().selection.clipIds
  } catch {
    // editor store unavailable (tests)
  }
  return { newId, now: () => new Date().toISOString(), settings, selection }
}

function run<A>(base: Project, cmd: Command<A>, args: A, settings: EditDefaults): { next: Project; patches: Patch[]; inverse: Patch[]; result: CommandResult } {
  let result: CommandResult = { ok: true }
  try {
    const [next, patches, inverse] = produceWithPatches(base, (draft) => {
      const r = cmd(draft as Project, args, makeCtx(settings))
      if (r) result = r
    })
    if (!result.ok) return { next: base, patches: [], inverse: [], result }
    if (isDev && patches.length) {
      const errs = checkInvariants(next)
      if (errs.length) console.warn('[lincut] invariants after command:', errs)
    }
    return { next, patches, inverse, result }
  } catch (e) {
    console.error('[lincut] command failed', e)
    return { next: base, patches: [], inverse: [], result: { ok: false, error: e instanceof Error ? e.message : String(e) } }
  }
}

function historyFlags() {
  return {
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoLabel: undoStack.length ? undoStack[undoStack.length - 1].label : null,
    redoLabel: redoStack.length ? redoStack[redoStack.length - 1].label : null,
  }
}

function pushHistory(e: HistoryEntry) {
  undoStack.push(e)
  if (undoStack.length > MAX_HISTORY) undoStack = undoStack.slice(-MAX_HISTORY)
  redoStack = []
}

const LABELS: Record<string, string> = {
  addAssets: 'Import media', removeAsset: 'Remove media', relinkAsset: 'Relink media', insertMediaClip: 'Add clip',
  addTextClip: 'Add text', addStickerClip: 'Add sticker', addEffectClip: 'Add effect', addFilterClip: 'Add filter',
  addAdjustmentClip: 'Add adjustment', moveClips: 'Move', trimClip: 'Trim', splitClips: 'Split', deleteClips: 'Delete',
  duplicateClips: 'Duplicate', pasteClips: 'Paste', updateClip: 'Edit clip', setClipValue: 'Edit value',
  toggleKeyframe: 'Keyframe', setKeyframe: 'Keyframe', removeKeyframe: 'Remove keyframe', moveKeyframe: 'Move keyframe',
  setKeyframeEase: 'Keyframe easing', setSpeed: 'Speed', applyFilterToClip: 'Filter', addEffectToClip: 'Add effect',
  removeEffectFromClip: 'Remove effect', reorderEffect: 'Reorder effects', setMask: 'Mask', setChroma: 'Chroma key',
  addTransition: 'Add transition', updateTransition: 'Edit transition', removeTransition: 'Remove transition',
  applyTransitionToAll: 'Apply transition to all', setCanvas: 'Canvas', setTrackFlags: 'Track', renameProject: 'Rename',
  addMarker: 'Add marker', updateMarker: 'Edit marker', removeMarker: 'Remove marker',
}
const cmdLabel = (cmd: Command<unknown>, label?: string) => label ?? LABELS[cmd.name] ?? 'Edit'

export const useProjectStore = create<ProjectState>()((set, get) => ({
  project: null,
  dirty: false,
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  revision: 0,
  inGesture: false,
  settings: { ...DEFAULT_EDIT_DEFAULTS },
  lastError: null,

  apply(cmd, args, label) {
    if (gesture) get().commit()
    const { project, settings } = get()
    if (!project) return { ok: false, error: 'No project open' }
    const { next, patches, inverse, result } = run(project, cmd, args, settings)
    if (!result.ok) {
      set({ lastError: result.error ?? 'Command failed' })
      return result
    }
    if (!patches.length) return result
    pushHistory({ label: cmdLabel(cmd as Command<unknown>, label), patches, inverse })
    set((s) => ({ project: next, dirty: true, revision: s.revision + 1, lastError: null, ...historyFlags() }))
    return result
  },

  begin(label) {
    if (gesture) get().commit()
    const { project } = get()
    if (!project) return
    gesture = { label, base: project, patches: [], inverse: [] }
    set({ inGesture: true })
  },

  update(cmd, args) {
    if (!gesture) get().begin(cmdLabel(cmd as Command<unknown>))
    const g = gesture
    if (!g) return { ok: false, error: 'No project open' }
    const { next, patches, inverse, result } = run(g.base, cmd, args, get().settings)
    if (!result.ok) return result
    g.patches = patches
    g.inverse = inverse
    set((s) => ({ project: next, revision: s.revision + 1 }))
    return result
  },

  commit() {
    const g = gesture
    gesture = null
    if (!g) return
    if (g.patches.length) {
      pushHistory({ label: g.label, patches: g.patches, inverse: g.inverse })
      set({ dirty: true, inGesture: false, ...historyFlags() })
    } else set({ inGesture: false })
  },

  cancel() {
    const g = gesture
    gesture = null
    if (!g) return
    set((s) => ({ project: g.base, inGesture: false, revision: s.revision + 1 }))
  },

  undo() {
    if (gesture) get().cancel()
    const { project } = get()
    const e = undoStack.pop()
    if (!project || !e) return
    try {
      const next = applyPatches(project, e.inverse)
      redoStack.push(e)
      set((s) => ({ project: next, dirty: true, revision: s.revision + 1, ...historyFlags() }))
    } catch (err) {
      console.error('[lincut] undo failed', err)
      set(historyFlags())
    }
  },

  redo() {
    if (gesture) get().commit()
    const { project } = get()
    const e = redoStack.pop()
    if (!project || !e) return
    try {
      const next = applyPatches(project, e.patches)
      undoStack.push(e)
      set((s) => ({ project: next, dirty: true, revision: s.revision + 1, ...historyFlags() }))
    } catch (err) {
      console.error('[lincut] redo failed', err)
      set(historyFlags())
    }
  },

  load(p) {
    gesture = null
    undoStack = []
    redoStack = []
    let project = p
    try {
      project = produce(p, (d) => { normalize(d as Project) })
    } catch (e) {
      console.warn('[lincut] normalize on load failed', e)
    }
    set((s) => ({ project, dirty: false, inGesture: false, revision: s.revision + 1, lastError: null, ...historyFlags() }))
  },

  close() {
    gesture = null
    undoStack = []
    redoStack = []
    set((s) => ({ project: null, dirty: false, inGesture: false, revision: s.revision + 1, lastError: null, ...historyFlags() }))
  },

  setEditorPref(k, v) {
    const { project } = get()
    if (!project) return
    const next = produce(project, (d) => {
      ;(d.editor as EditorPrefs)[k] = v
      if (k === 'magnet' && v === true) normalize(d as Project)
    })
    if (gesture) gesture.base = produce(gesture.base, (d) => { ;(d.editor as EditorPrefs)[k] = v })
    set((s) => ({ project: next, dirty: true, revision: s.revision + 1 }))
  },

  setEditDefaults(patch) {
    set((s) => ({ settings: { ...s.settings, ...patch } }))
  },

  markSaved(revision) {
    if (get().revision === revision) set({ dirty: false })
  },
}))

/** Convenience: run a command on the open project. */
export function applyCommand<A>(cmd: Command<A>, args: A, label?: string): CommandResult {
  return useProjectStore.getState().apply(cmd, args, label)
}

/** Current project or null (non-reactive). */
export const getProject = (): Project | null => useProjectStore.getState().project
