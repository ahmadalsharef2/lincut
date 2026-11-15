// Timeline toolbar (SPEC §13.2): tools, undo/redo | split, delete left/right, delete | crop, mirror,
// rotate … magnet, snapping, linkage | zoom −, slider, +, fit.
import { useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  ArrowLeftRight,
  ArrowLeftToLine,
  ArrowRightToLine,
  BetweenVerticalStart,
  ChevronDown,
  Crop,
  Link,
  Magnet,
  Maximize2,
  MousePointer2,
  Redo2,
  RotateCw,
  Scissors,
  SquareSplitHorizontal,
  Trash,
  Undo2,
  Unlink,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { IconButton, openContextMenu } from '../common'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { timelineActions } from './actions'
import type { TimelineController } from './controller'
import { sliderToZoom, zoomToSlider } from './layout'

export function TimelineToolbar({ ctrl, zoom }: { ctrl: TimelineController; zoom: number }) {
  const canUndo = useProjectStore((s) => s.canUndo)
  const canRedo = useProjectStore((s) => s.canRedo)
  const magnet = useProjectStore((s) => s.project?.editor.magnet ?? true)
  const snapping = useProjectStore((s) => s.project?.editor.snapping ?? true)
  const linkage = useProjectStore((s) => s.project?.editor.linkage ?? true)
  const hasClips = useProjectStore((s) => !!s.project && Object.keys(s.project.clips).length > 0)
  const tool = useEditorStore((s) => s.tool)
  const selection = useEditorStore((s) => s.selection)
  const visualSelected = useProjectStore((s) => {
    const p = s.project
    if (!p) return false
    return (selection?.clipIds ?? []).some((id) => {
      const c = p.clips[id]
      return !!c && (c.type === 'video' || c.type === 'image')
    })
  })
  const anySelected = (selection?.clipIds?.length ?? 0) > 0 || !!selection?.transitionId
  const [dragZoom, setDragZoom] = useState<number | null>(null)

  const setPref = (k: 'magnet' | 'snapping' | 'linkage', v: boolean) => useProjectStore.getState().setEditorPref(k, v)
  const setTool = (t: 'select' | 'blade') => useEditorStore.setState({ tool: t })

  const openToolMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    openContextMenu({ x: r.left, y: r.bottom + 4 }, [
      { label: 'Select', icon: MousePointer2, shortcut: 'A', checked: tool === 'select', onSelect: () => setTool('select') },
      { label: 'Split', icon: Scissors, shortcut: 'B', checked: tool === 'blade', onSelect: () => setTool('blade') },
    ])
  }

  const sliderVal = zoomToSlider(dragZoom ?? zoom)

  return (
    <div className="lc-tl-toolbar" role="toolbar" aria-label="Timeline tools">
      <div className="lc-tl-toolbar__group">
        <button type="button" className="lc-tl-toolmenu" onClick={openToolMenu} aria-label="Tool" title={tool === 'blade' ? 'Split  B' : 'Select  A'}>
          {tool === 'blade' ? <Scissors size={16} strokeWidth={1.75} /> : <MousePointer2 size={16} strokeWidth={1.75} />}
          <ChevronDown size={12} strokeWidth={1.75} />
        </button>
        <IconButton icon={Undo2} label="Undo" shortcut="Ctrl+Z" disabled={!canUndo} onClick={() => useProjectStore.getState().undo()} />
        <IconButton icon={Redo2} label="Redo" shortcut="Ctrl+Shift+Z" disabled={!canRedo} onClick={() => useProjectStore.getState().redo()} />
        <span className="lc-tl-toolbar__sep" />
        <IconButton icon={SquareSplitHorizontal} label="Split" shortcut="Ctrl+B" disabled={!hasClips} onClick={() => timelineActions.split()} />
        <IconButton icon={ArrowLeftToLine} label="Delete left" shortcut="Q" disabled={!hasClips} onClick={() => timelineActions.deleteLeft()} />
        <IconButton icon={ArrowRightToLine} label="Delete right" shortcut="W" disabled={!hasClips} onClick={() => timelineActions.deleteRight()} />
        <IconButton icon={Trash} label="Delete" shortcut="Delete" disabled={!anySelected} onClick={() => timelineActions.deleteSelection()} />
        <span className="lc-tl-toolbar__sep" />
        <IconButton icon={Crop} label="Crop" shortcut="C" disabled={!visualSelected} onClick={() => timelineActions.crop()} />
        <IconButton icon={ArrowLeftRight} label="Mirror" shortcut="Shift+H" disabled={!visualSelected} onClick={() => timelineActions.flipH()} />
        <IconButton icon={RotateCw} label="Rotate 90°" shortcut="Ctrl+Shift+R" disabled={!visualSelected} onClick={() => timelineActions.rotate90()} />
      </div>
      <div className="lc-tl-toolbar__group">
        <IconButton icon={Magnet} label="Main track magnet" shortcut="P" active={magnet} onClick={() => setPref('magnet', !magnet)} />
        <IconButton icon={BetweenVerticalStart} label="Auto snapping" shortcut="N" active={snapping} onClick={() => setPref('snapping', !snapping)} />
        <IconButton icon={linkage ? Link : Unlink} label="Linkage" shortcut="`" active={linkage} onClick={() => setPref('linkage', !linkage)} />
        <span className="lc-tl-toolbar__sep" />
        <IconButton icon={ZoomOut} label="Zoom out" shortcut="Ctrl+−" onClick={() => ctrl.zoomOut()} />
        <input
          className="lc-tl-zoom"
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(sliderVal * 1000)}
          aria-label="Timeline zoom"
          style={{ ['--lc-tl-zoom-pct' as string]: `${sliderVal * 100}%` }}
          onChange={(e) => {
            const z = sliderToZoom(Number(e.currentTarget.value) / 1000)
            setDragZoom(z)
            ctrl.setZoom(z)
          }}
          onPointerUp={() => setDragZoom(null)}
          onBlur={() => setDragZoom(null)}
        />
        <IconButton icon={ZoomIn} label="Zoom in" shortcut="Ctrl+=" onClick={() => ctrl.zoomIn()} />
        <IconButton icon={Maximize2} label="Zoom to fit" shortcut="Shift+Z" onClick={() => ctrl.zoomFit()} />
      </div>
    </div>
  )
}
