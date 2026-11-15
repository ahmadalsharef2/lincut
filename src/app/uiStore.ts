// App-shell UI state (dialogs, layout). Not persisted in the project; pane sizes persist in localStorage.
import { create } from 'zustand'

export interface PaneSizes {
  asset: number // px
  inspector: number // px; 0 = hidden
  upper: number // fraction of the editor body height
}

export type LayoutPreset = 'default' | 'largePlayer' | 'largeTimeline' | 'noInspector'
export const LAYOUT_PRESETS: Record<LayoutPreset, { label: string; sizes: PaneSizes }> = {
  default: { label: 'Default', sizes: { asset: 490, inspector: 360, upper: 0.55 } },
  largePlayer: { label: 'Large player', sizes: { asset: 360, inspector: 320, upper: 0.68 } },
  largeTimeline: { label: 'Large timeline', sizes: { asset: 490, inspector: 360, upper: 0.42 } },
  noInspector: { label: 'Inspector hidden', sizes: { asset: 490, inspector: 0, upper: 0.55 } },
}

const KEY = 'lincut.layout.v2'
function load(): { preset: LayoutPreset; sizes: PaneSizes } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { preset?: LayoutPreset; sizes?: Partial<PaneSizes> } | null
    if (raw?.preset && raw.preset in LAYOUT_PRESETS) {
      return { preset: raw.preset, sizes: { ...LAYOUT_PRESETS[raw.preset].sizes, ...raw.sizes } }
    }
  } catch {
    // ignore unreadable storage
  }
  return { preset: 'default', sizes: LAYOUT_PRESETS.default.sizes }
}
function save(preset: LayoutPreset, sizes: PaneSizes) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ preset, sizes }))
  } catch {
    // ignore
  }
}

export type SettingsTab = 'general' | 'defaults' | 'performance' | 'shortcuts' | 'about'

export interface UiState {
  exportOpen: boolean
  shortcutsOpen: boolean
  settingsOpen: boolean
  settingsTab: SettingsTab
  aboutOpen: boolean
  busy: string | null // e.g. "Opening project…"
  layoutPreset: LayoutPreset
  paneSizes: PaneSizes
  setPaneSizes(patch: Partial<PaneSizes>): void
  applyLayoutPreset(p: LayoutPreset): void
  openSettings(tab?: SettingsTab): void
  set(patch: Partial<Pick<UiState, 'exportOpen' | 'shortcutsOpen' | 'settingsOpen' | 'aboutOpen' | 'busy' | 'settingsTab'>>): void
}

const initial = load()

export const useUiStore = create<UiState>((set, get) => ({
  exportOpen: false,
  shortcutsOpen: false,
  settingsOpen: false,
  settingsTab: 'general',
  aboutOpen: false,
  busy: null,
  layoutPreset: initial.preset,
  paneSizes: initial.sizes,
  setPaneSizes(patch) {
    const sizes = { ...get().paneSizes, ...patch }
    save(get().layoutPreset, sizes)
    set({ paneSizes: sizes })
  },
  applyLayoutPreset(p) {
    const sizes = LAYOUT_PRESETS[p].sizes
    save(p, sizes)
    set({ layoutPreset: p, paneSizes: sizes })
  },
  openSettings(tab = 'general') {
    set({ settingsOpen: true, settingsTab: tab })
  },
  set(patch) {
    set(patch)
  },
}))
