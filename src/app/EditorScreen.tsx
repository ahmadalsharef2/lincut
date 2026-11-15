import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { TopBar } from '../ui/shell/TopBar'
import { AssetPanel } from '../ui/assets/AssetPanel'
import { PlayerPanel } from '../ui/player/PlayerPanel'
import { Inspector } from '../ui/inspector/Inspector'
import { Timeline } from '../ui/timeline/Timeline'
import './editor-screen.css'

interface PaneSizes {
  asset: number // px
  inspector: number // px
  upper: number // fraction of the area below the top bar
}

const DEFAULTS: PaneSizes = { asset: 470, inspector: 400, upper: 0.55 }
const STORAGE_KEY = 'lincut.paneSizes'

function loadSizes(): PaneSizes {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) }
  } catch {
    // ignore unreadable storage
  }
  return DEFAULTS
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The 4-pane editor: assets | player | inspector over the timeline (docs/UI-REFERENCE.md §2). */
export function EditorScreen({ onBackHome }: { onBackHome: () => void }) {
  const [sizes, setSizes] = useState<PaneSizes>(loadSizes)
  const bodyRef = useRef<HTMLDivElement>(null)

  const update = useCallback((patch: Partial<PaneSizes>) => {
    setSizes((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }, [])

  const startDrag = (kind: 'asset' | 'inspector' | 'upper') => (e: ReactPointerEvent<HTMLDivElement>) => {
    const body = bodyRef.current
    if (!body) return
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const rect = body.getBoundingClientRect()
    const onMove = (ev: PointerEvent) => {
      if (kind === 'asset') update({ asset: clamp(ev.clientX - rect.left, 260, rect.width - 700) })
      else if (kind === 'inspector') update({ inspector: clamp(rect.right - ev.clientX, 280, rect.width - 700) })
      else update({ upper: clamp((ev.clientY - rect.top) / rect.height, 320 / rect.height, 1 - 220 / rect.height) })
    }
    const onUp = () => {
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
  }

  const reset = (kind: keyof PaneSizes) => () => update({ [kind]: DEFAULTS[kind] })

  return (
    <div className="lc-editor">
      <TopBar onBackHome={onBackHome} />
      <div className="lc-editor__body" ref={bodyRef} style={{ gridTemplateRows: `${sizes.upper * 100}% 6px 1fr` }}>
        <div className="lc-editor__upper" style={{ gridTemplateColumns: `${sizes.asset}px 6px 1fr 6px ${sizes.inspector}px` }}>
          <section className="lc-pane">
            <AssetPanel />
          </section>
          <div className="lc-splitter lc-splitter--v" onPointerDown={startDrag('asset')} onDoubleClick={reset('asset')} />
          <section className="lc-pane">
            <PlayerPanel />
          </section>
          <div className="lc-splitter lc-splitter--v" onPointerDown={startDrag('inspector')} onDoubleClick={reset('inspector')} />
          <section className="lc-pane">
            <Inspector />
          </section>
        </div>
        <div className="lc-splitter lc-splitter--h" onPointerDown={startDrag('upper')} onDoubleClick={reset('upper')} />
        <section className="lc-pane lc-pane--timeline">
          <Timeline />
        </section>
      </div>
    </div>
  )
}
