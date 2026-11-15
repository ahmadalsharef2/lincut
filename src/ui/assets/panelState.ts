import { create } from 'zustand'
import type { AssetTab } from '../../store/editor'

/** The active tab itself lives in useEditorStore.assetTab (W1) so other streams can switch it. */
export type PanelTab = Exclude<AssetTab, 'captions'>

export type MediaKindFilter = 'all' | 'video' | 'audio' | 'image'
export type MediaSort = 'date' | 'name' | 'duration'
export type MediaView = 'grid' | 'list'

interface AssetPanelState {
  /** Active sub-nav item per tab (category id or 'all'). */
  subNav: Partial<Record<PanelTab, string>>
  /** Search text per tab. */
  query: Partial<Record<PanelTab, string>>
  mediaKind: MediaKindFilter
  mediaSort: MediaSort
  mediaView: MediaView
  setSubNav(tab: PanelTab, id: string): void
  setQuery(tab: PanelTab, q: string): void
  setMediaKind(k: MediaKindFilter): void
  setMediaSort(s: MediaSort): void
  setMediaView(v: MediaView): void
}

/** Asset-panel UI state (not persisted, not undoable). Kept outside React so it survives remounts. */
export const useAssetPanelStore = create<AssetPanelState>()((set) => ({
  subNav: {},
  query: {},
  mediaKind: 'all',
  mediaSort: 'date',
  mediaView: 'grid',
  setSubNav: (tab, id) => set((s) => ({ subNav: { ...s.subNav, [tab]: id } })),
  setQuery: (tab, q) => set((s) => ({ query: { ...s.query, [tab]: q } })),
  setMediaKind: (mediaKind) => set({ mediaKind }),
  setMediaSort: (mediaSort) => set({ mediaSort }),
  setMediaView: (mediaView) => set({ mediaView }),
}))
