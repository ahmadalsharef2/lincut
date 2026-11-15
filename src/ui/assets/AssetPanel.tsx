// Top-left media browser (SPEC §13.2 "Asset panel", docs/UI-REFERENCE.md §4).
import { useEffect, useRef, useState, type DragEvent, type RefObject, type WheelEvent } from 'react'
import { ArrowLeftRight, ChevronLeft, ChevronRight, Film, Music, Palette, SlidersHorizontal, Smile, Sparkles, Type, type LucideIcon } from 'lucide-react'
import { importPaths, pathsFromFiles } from './actions'
import { useEditorStore } from '../../store/editor'
import type { PanelTab } from './panelState'
import { MediaTab } from './MediaTab'
import { AudioTab } from './AudioTab'
import { TextTab } from './TextTab'
import { StickersTab } from './StickersTab'
import { EffectsTab } from './EffectsTab'
import { TransitionsTab } from './TransitionsTab'
import { FiltersTab } from './FiltersTab'
import { AdjustmentTab } from './AdjustmentTab'
import { registerAssetTestHooks } from './testHooks'
import './asset-panel.css'

const TABS: { id: PanelTab; label: string; icon: LucideIcon }[] = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'stickers', label: 'Stickers', icon: Smile },
  { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'transitions', label: 'Transitions', icon: ArrowLeftRight },
  { id: 'filters', label: 'Filters', icon: Palette },
  { id: 'adjustment', label: 'Adjustment', icon: SlidersHorizontal },
]

registerAssetTestHooks()

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

/** Which edges of a horizontally scrolling element have hidden content. */
function useOverflow(ref: RefObject<HTMLDivElement | null>): { left: boolean; right: boolean; update: () => void } {
  const [state, setState] = useState({ left: false, right: false })
  const update = () => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setState((s) => (s.left === left && s.right === right ? s : { left, right }))
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ...state, update }
}

export function AssetPanel() {
  const storeTab = useEditorStore((s) => s.assetTab)
  const setTab = useEditorStore((s) => s.setAssetTab)
  const tab: PanelTab = storeTab === 'captions' ? 'media' : storeTab
  const tabsRef = useRef<HTMLDivElement>(null)
  const overflow = useOverflow(tabsRef)
  const scrollTabs = (dir: -1 | 1) => tabsRef.current?.scrollBy({ left: dir * 160, behavior: 'smooth' })

  // OS file drops: import and show the Media tab. preventDefault() tells EditorScreen's window-level drop
  // handler (W7a) that the drop was handled; it still resets its own overlay.
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e) || e.defaultPrevented) return
    e.preventDefault()
    const paths = pathsFromFiles(e.dataTransfer.files)
    if (!paths.length) return
    if (tab !== 'media' && tab !== 'audio') setTab('media')
    void importPaths(paths)
  }

  // Vertical wheel scrolls the tab strip horizontally when it overflows.
  const onTabsWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
  }

  return (
    <div className="lc-assets" data-testid="asset-panel" onDragOver={onDragOver} onDrop={onDrop}>
      <div className="lc-assets__tabs-wrap">
        {overflow.left && (
          <button type="button" className="lc-assets__tabs-more lc-assets__tabs-more--left" aria-label="Scroll tabs left" tabIndex={-1} onClick={() => scrollTabs(-1)}>
            <ChevronLeft size={14} />
          </button>
        )}
        <div className="lc-assets__tabs" role="tablist" aria-label="Asset categories" ref={tabsRef} onWheel={onTabsWheel} onScroll={overflow.update}>
          {TABS.map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className="lc-assets__tab"
                data-testid={`asset-tab-${t.id}-button`}
                onClick={() => setTab(t.id)}
              >
                <Icon size={18} strokeWidth={1.75} aria-hidden />
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>
        {overflow.right && (
          <button type="button" className="lc-assets__tabs-more lc-assets__tabs-more--right" aria-label="Scroll tabs right" tabIndex={-1} onClick={() => scrollTabs(1)}>
            <ChevronRight size={14} />
          </button>
        )}
      </div>
      <div className="lc-assets__body" role="tabpanel">
        {tab === 'media' && <MediaTab />}
        {tab === 'audio' && <AudioTab />}
        {tab === 'text' && <TextTab />}
        {tab === 'stickers' && <StickersTab />}
        {tab === 'effects' && <EffectsTab />}
        {tab === 'transitions' && <TransitionsTab />}
        {tab === 'filters' && <FiltersTab />}
        {tab === 'adjustment' && <AdjustmentTab />}
      </div>
    </div>
  )
}
