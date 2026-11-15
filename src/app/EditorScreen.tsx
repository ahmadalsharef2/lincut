import { useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Upload } from 'lucide-react'
import { TopBar } from '../ui/shell/TopBar'
import { AssetPanel } from '../ui/assets/AssetPanel'
import { PlayerPanel } from '../ui/player/PlayerPanel'
import { Inspector } from '../ui/inspector/Inspector'
import { Timeline } from '../ui/timeline/Timeline'
import { ExportDialog } from '../ui/export/ExportDialog'
import { importMedia } from './session'
import { ErrorBoundary } from './ErrorBoundary'
import { LAYOUT_PRESETS, useUiStore, type PaneSizes } from './uiStore'
import './editor-screen.css'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** True for drags of OS files (not LinCut's internal asset/effect drags). */
function isOsFileDrag(e: DragEvent): boolean {
  const types = Array.from(e.dataTransfer?.types ?? [])
  return types.includes('Files') && !types.some((t) => t.startsWith('application/x-lincut'))
}

/** The 4-pane editor: assets | player | inspector over the timeline (docs/UI-REFERENCE.md §2). */
export function EditorScreen({ onBackHome }: { onBackHome: () => void }) {
  const sizes = useUiStore((s) => s.paneSizes)
  const setPaneSizes = useUiStore((s) => s.setPaneSizes)
  const preset = useUiStore((s) => s.layoutPreset)
  const exportOpen = useUiStore((s) => s.exportOpen)
  const setUi = useUiStore((s) => s.set)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [dropping, setDropping] = useState(false)
  const dragDepth = useRef(0)
  const showInspector = sizes.inspector > 0

  const startDrag = (kind: 'asset' | 'inspector' | 'upper') => (e: ReactPointerEvent<HTMLDivElement>) => {
    const body = bodyRef.current
    if (!body || e.button !== 0) return
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    target.classList.add('lc-splitter--active')
    const rect = body.getBoundingClientRect()
    const onMove = (ev: PointerEvent) => {
      const s = useUiStore.getState().paneSizes
      if (kind === 'asset') setPaneSizes({ asset: clamp(ev.clientX - rect.left, 260, rect.width - s.inspector - 360) })
      else if (kind === 'inspector') setPaneSizes({ inspector: clamp(rect.right - ev.clientX, 280, rect.width - s.asset - 360) })
      else setPaneSizes({ upper: clamp((ev.clientY - rect.top) / rect.height, 320 / rect.height, 1 - 220 / rect.height) })
    }
    const onUp = () => {
      target.classList.remove('lc-splitter--active')
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }

  const reset = (kind: keyof PaneSizes) => () => setPaneSizes({ [kind]: LAYOUT_PRESETS[preset].sizes[kind] || LAYOUT_PRESETS.default.sizes[kind] })

  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(e)) return
    dragDepth.current++
    setDropping(true)
  }
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(e)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDropping(false)
  }
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    dragDepth.current = 0
    setDropping(false)
    if (!isOsFileDrag(e) || e.defaultPrevented) return
    e.preventDefault()
    const paths = Array.from(e.dataTransfer.files)
      .map((f) => {
        try {
          return window.lincut.media.pathForFile(f)
        } catch {
          return ''
        }
      })
      .filter(Boolean)
    if (paths.length) void importMedia(paths)
  }

  const cols = showInspector ? `${sizes.asset}px 6px minmax(0, 1fr) 6px ${sizes.inspector}px` : `${sizes.asset}px 6px minmax(0, 1fr)`

  return (
    <div className="lc-editor" onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={onDragOver} onDrop={onDrop}>
      <ErrorBoundary name="Title bar">
        <TopBar onBackHome={onBackHome} />
      </ErrorBoundary>
      <div className="lc-editor__body" ref={bodyRef} style={{ gridTemplateRows: `${sizes.upper * 100}% 6px minmax(0, 1fr)` }}>
        <div className="lc-editor__upper" style={{ gridTemplateColumns: cols }}>
          <section className="lc-pane" data-pane="assets">
            <ErrorBoundary name="Media panel">
              <AssetPanel />
            </ErrorBoundary>
          </section>
          <div className="lc-splitter lc-splitter--v" role="separator" aria-orientation="vertical" onPointerDown={startDrag('asset')} onDoubleClick={reset('asset')} />
          <section className="lc-pane" data-pane="player">
            <ErrorBoundary name="Player">
              <PlayerPanel />
            </ErrorBoundary>
          </section>
          {showInspector && (
            <>
              <div className="lc-splitter lc-splitter--v" role="separator" aria-orientation="vertical" onPointerDown={startDrag('inspector')} onDoubleClick={reset('inspector')} />
              <section className="lc-pane" data-pane="inspector">
                <ErrorBoundary name="Inspector">
                  <Inspector />
                </ErrorBoundary>
              </section>
            </>
          )}
        </div>
        <div className="lc-splitter lc-splitter--h" role="separator" aria-orientation="horizontal" onPointerDown={startDrag('upper')} onDoubleClick={reset('upper')} />
        <section className="lc-pane lc-pane--timeline" data-pane="timeline">
          <ErrorBoundary name="Timeline">
            <Timeline />
          </ErrorBoundary>
        </section>
      </div>
      {dropping && (
        <div className="lc-dropzone" aria-hidden>
          <div className="lc-dropzone__card">
            <Upload size={28} />
            <div className="lc-dropzone__title">Drop to import</div>
            <div className="lc-dropzone__sub">Videos, audio and images</div>
          </div>
        </div>
      )}
      <ErrorBoundary name="Export">
        <ExportDialog open={exportOpen} onClose={() => setUi({ exportOpen: false })} />
      </ErrorBoundary>
    </div>
  )
}
