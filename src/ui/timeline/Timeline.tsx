// Timeline panel (SPEC §13.2, docs/UI-REFERENCE.md §7–8): toolbar, DOM track headers and one canvas.
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { openContextMenu } from '../common'
import { TimelineController, getTimelineController } from './controller'
import { registerTestHook } from '../../testing/hooks'
import { TimelineToolbar } from './Toolbar'
import { TrackHeaders } from './TrackHeaders'
import { clipMenuEntries } from './clipMenu'
import './timeline.css'

export { timelineActions } from './actions'
export { getTimelineController } from './controller'

// Test hooks (SPEC §4.2): where a clip / a time is on screen, so e2e tests can click the real canvas.
registerTestHook('timelineClipRect', ((clipId: string) => getTimelineController()?.clipClientRect(clipId) ?? null) as never)
registerTestHook('timelineTimeX', ((t: number) => getTimelineController()?.timeClientX(t) ?? null) as never)

// Timeline-scope keys (Ctrl+A, [ ], Alt+←/→ …) are dispatched by src/shortcuts while focus or the pointer is
// inside [data-pane="timeline"] (EditorScreen); they call the same commands as `timelineActions`.

export function Timeline() {
  const [ctrl] = useState(() => new TimelineController())
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ui = useSyncExternalStore(ctrl.subscribeUi, ctrl.getUi)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    ctrl.onClipMenu = ({ clientX, clientY, clipId }) => openContextMenu({ x: clientX, y: clientY }, clipMenuEntries(clipId))
    ctrl.mount(canvas)
    return () => {
      ctrl.onClipMenu = null
      ctrl.unmount()
    }
  }, [ctrl])

  // horizontal scrollbar
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbFrac = ui.contentW > 0 ? Math.min(1, ui.width / ui.contentW) : 1
  const maxScroll = Math.max(1, ui.contentW - ui.width)
  const posFrac = ui.contentW > ui.width ? ui.scrollX / maxScroll : 0
  const onThumbDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const track = trackRef.current
    if (!track) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startScroll = ui.scrollX
    const trackW = track.getBoundingClientRect().width
    const free = Math.max(1, trackW * (1 - thumbFrac))
    const onMove = (ev: PointerEvent) => ctrl.setScrollX(startScroll + ((ev.clientX - startX) / free) * maxScroll)
    const onUp = () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
  }
  const onTrackDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const track = trackRef.current
    if (!track || e.target !== track) return
    const r = track.getBoundingClientRect()
    const frac = (e.clientX - r.left) / r.width
    ctrl.setScrollX(frac * ui.contentW - ui.width / 2)
  }

  return (
    <div className="lc-timeline">
      <TimelineToolbar ctrl={ctrl} zoom={ui.zoom} />
      <div className="lc-tl-body">
        <TrackHeaders layout={ui.layout} scrollY={ui.scrollY} />
        <div className="lc-tl-canvas-col">
          <div className="lc-tl-canvas-wrap">
            <canvas ref={canvasRef} className="lc-tl-canvas" tabIndex={0} aria-label="Timeline" data-testid="timeline-canvas" />
          </div>
          <div className="lc-tl-hscroll" ref={trackRef} onPointerDown={onTrackDown}>
            {thumbFrac < 1 && (
              <div
                className="lc-tl-hscroll__thumb"
                style={{ width: `${thumbFrac * 100}%`, left: `${posFrac * (1 - thumbFrac) * 100}%` }}
                onPointerDown={onThumbDown}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
