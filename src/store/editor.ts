// src/store/editor.ts — W1. Non-persisted editor UI state (SPEC §6.4). Not undoable.
import { create } from 'zustand'
import type { AnimProp, Clip, ID } from '../../shared/model/types'

export type AssetTab = 'media' | 'audio' | 'text' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'adjustment' | 'captions'

export interface Selection {
  clipIds: ID[]
  transitionId: ID | null
  keyframe: { clipId: ID; prop: AnimProp; keyId: ID } | null
}

export interface EditorState {
  screen: 'home' | 'editor'
  selection: Selection
  tool: 'select' | 'blade'
  clipboard: Clip[] | null
  scrollX: number
  scrollY: number
  inspectorTab: string | null
  previewQuality: 'full' | 'half' | 'quarter'
  fullscreenPreview: boolean
  assetTab: AssetTab
}

export interface EditorActions {
  setScreen(screen: EditorState['screen']): void
  /** Replace the clip selection ('add' toggles membership / appends). Clears transition/keyframe selection. */
  select(clipIds: ID[], mode?: 'replace' | 'add' | 'toggle'): void
  selectTransition(transitionId: ID | null): void
  selectKeyframe(k: Selection['keyframe']): void
  clearSelection(): void
  setTool(tool: EditorState['tool']): void
  setClipboard(clips: Clip[] | null): void
  setScroll(x?: number, y?: number): void
  setInspectorTab(tab: string | null): void
  setPreviewQuality(q: EditorState['previewQuality']): void
  setFullscreenPreview(on: boolean): void
  setAssetTab(tab: AssetTab): void
}

export const EMPTY_SELECTION: Selection = { clipIds: [], transitionId: null, keyframe: null }

export const useEditorStore = create<EditorState & EditorActions>()((set) => ({
  screen: 'home',
  selection: EMPTY_SELECTION,
  tool: 'select',
  clipboard: null,
  scrollX: 0,
  scrollY: 0,
  inspectorTab: null,
  previewQuality: 'full',
  fullscreenPreview: false,
  assetTab: 'media',

  setScreen: (screen) => set({ screen }),
  select: (clipIds, mode = 'replace') =>
    set((s) => {
      let next = clipIds
      if (mode === 'add') next = [...s.selection.clipIds, ...clipIds.filter((id) => !s.selection.clipIds.includes(id))]
      else if (mode === 'toggle') {
        const cur = new Set(s.selection.clipIds)
        for (const id of clipIds) if (cur.has(id)) cur.delete(id); else cur.add(id)
        next = [...cur]
      }
      return { selection: { clipIds: next, transitionId: null, keyframe: null } }
    }),
  selectTransition: (transitionId) => set({ selection: { clipIds: [], transitionId, keyframe: null } }),
  selectKeyframe: (keyframe) => set((s) => ({ selection: { ...s.selection, keyframe } })),
  clearSelection: () => set({ selection: EMPTY_SELECTION }),
  setTool: (tool) => set({ tool }),
  setClipboard: (clipboard) => set({ clipboard }),
  setScroll: (x, y) => set((s) => ({ scrollX: x ?? s.scrollX, scrollY: y ?? s.scrollY })),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setPreviewQuality: (previewQuality) => set({ previewQuality }),
  setFullscreenPreview: (fullscreenPreview) => set({ fullscreenPreview }),
  setAssetTab: (assetTab) => set({ assetTab }),
}))
