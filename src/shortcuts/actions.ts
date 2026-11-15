// Action implementations shared by shortcuts, the TopBar menu and test hooks (SPEC §14).
import type { Clip, ID, Project, Ticks } from '../../shared/model/types'
import { ticksPerFrame, TPS } from '../../shared/time'
import type { Command, CommandResult } from '../store/project'
import {
  addTextClip, deleteClips, deleteLeft, deleteRight, duplicateClips, moveClips, pasteClips, removeTransition, setClipValue, splitClips, updateClip,
} from '../../shared/commands'
import { useProjectStore } from '../store/project'
import { useEditorStore } from '../store/editor'
import { playheadStore } from '../store/playhead'
import { previewEngine } from '../engine'
import { toast } from '../ui/common'
import { useUiStore } from '../app/uiStore'
import { openCropDialog } from '../ui/player/bus'
import { closeProject, createProject, importMedia, saveNow } from '../app/session'

const project = (): Project | null => useProjectStore.getState().project
const playhead = (): Ticks => playheadStore.getState().t
const selection = (): ID[] => useEditorStore.getState().selection.clipIds
function apply<A>(cmd: Command<A>, args: A, label?: string): CommandResult | undefined {
  return useProjectStore.getState().apply(cmd, args, label)
}

function selectClips(clipIds: ID[]) {
  const s = useEditorStore.getState().selection
  useEditorStore.setState({ selection: { ...s, clipIds, transitionId: null, keyframe: null } })
}

const clipEnd = (c: Clip) => c.start + c.duration
const duration = (p: Project) => Object.values(p.clips).reduce((m, c) => Math.max(m, clipEnd(c)), 0)
const frame = (p: Project) => ticksPerFrame(p.canvas.fps)

function report(res: { ok: boolean; error?: string } | void | undefined) {
  if (res && res.ok === false && res.error) toast(res.error, 'warning')
}

function selectedVisual(p: Project): Clip[] {
  return selection().map((id) => p.clips[id]).filter((c): c is Clip => !!c && 'transform' in c)
}

function copySelection(): boolean {
  const p = project()
  if (!p) return false
  const clips = selection().map((id) => p.clips[id]).filter(Boolean)
  if (!clips.length) return false
  useEditorStore.setState({ clipboard: structuredClone(clips) })
  return true
}

function cutPoints(p: Project): Ticks[] {
  const s = new Set<Ticks>([0])
  for (const c of Object.values(p.clips)) {
    s.add(c.start)
    s.add(clipEnd(c))
  }
  return [...s].sort((a, b) => a - b)
}

function setZoom(z: number) {
  useProjectStore.getState().setEditorPref('zoom', Math.min(2400, Math.max(2, z)))
}

function zoomToFit() {
  const p = project()
  if (!p) return
  const el = document.querySelector<HTMLElement>('[data-pane="timeline"]')
  const width = Math.max(200, (el?.clientWidth ?? 1000) - 120)
  const sec = Math.max(1, duration(p) / TPS)
  setZoom((width * 0.9) / sec)
}

/** Run an action that other streams implement (crop dialog, freeze…) by broadcasting it. */
function broadcast(id: string) {
  window.dispatchEvent(new CustomEvent('lincut:action', { detail: { id } }))
}


export const ACTIONS: Record<string, () => void | Promise<unknown>> = {
  'project.new': () => createProject({}),
  'project.close': () => closeProject(),
  'media.import': () => importMedia(),
  'project.save': () => saveNow({ toast: true }),
  'export.open': async () => {
    const p = project()
    if (!p || !Object.keys(p.clips).length) return toast('Add something to the timeline before exporting', 'info')
    await saveNow()
    useUiStore.getState().set({ exportOpen: true })
  },
  'app.quit': async () => {
    await saveNow()
    window.lincut.app.quit()
  },

  'edit.undo': () => useProjectStore.getState().undo(),
  'edit.redo': () => useProjectStore.getState().redo(),
  'edit.copy': () => { copySelection() },
  'edit.cut': () => {
    if (copySelection()) report(apply(deleteClips, { clipIds: selection() }, 'Cut'))
  },
  'edit.paste': () => {
    const clips = useEditorStore.getState().clipboard
    if (!clips?.length) return
    const res = apply(pasteClips, { clips: structuredClone(clips), at: playhead() }, 'Paste')
    report(res)
    if (res?.createdIds?.length) selectClips(res.createdIds)
  },
  'edit.duplicate': () => {
    const ids = selection()
    if (!ids.length) return
    const res = apply(duplicateClips, { clipIds: ids }, 'Duplicate')
    report(res)
    if (res?.createdIds?.length) selectClips(res.createdIds)
  },
  'edit.delete': () => {
    const sel = useEditorStore.getState().selection
    if (sel.transitionId) {
      report(apply(removeTransition, { transitionId: sel.transitionId }, 'Delete transition'))
      useEditorStore.setState({ selection: { ...sel, transitionId: null } })
      return
    }
    if (!sel.clipIds.length) return
    report(apply(deleteClips, { clipIds: sel.clipIds }, 'Delete'))
    selectClips([])
  },
  'edit.rippleDelete': () => {
    const ids = selection()
    if (!ids.length) return
    report(apply(deleteClips, { clipIds: ids, ripple: true }, 'Ripple delete'))
    selectClips([])
  },
  'edit.selectAll': () => {
    const p = project()
    if (p) selectClips(Object.values(p.clips).filter((c) => !p.tracks[c.trackId]?.locked).map((c) => c.id))
  },
  'edit.deselect': () => selectClips([]),

  'play.toggle': () => previewEngine.toggle(),
  'play.prevFrame': () => previewEngine.step(-1),
  'play.nextFrame': () => previewEngine.step(1),
  'play.back5': () => previewEngine.step(-5),
  'play.fwd5': () => previewEngine.step(5),
  'play.prevCut': () => {
    const p = project()
    if (!p) return
    const t = playhead()
    const prev = cutPoints(p).filter((c) => c < t - 1).pop()
    previewEngine.seek(prev ?? 0)
  },
  'play.nextCut': () => {
    const p = project()
    if (!p) return
    const t = playhead()
    const next = cutPoints(p).find((c) => c > t + 1)
    if (next !== undefined) previewEngine.seek(next)
  },
  'play.start': () => previewEngine.seek(0),
  'play.end': () => {
    const p = project()
    if (p) previewEngine.seek(Math.max(0, duration(p) - frame(p)))
  },
  'play.shuttleRev': () => shuttle(-1),
  'play.shuttleStop': () => shuttle(0),
  'play.shuttleFwd': () => shuttle(1),
  'view.fullscreen': () => useEditorStore.setState({ fullscreenPreview: true }),

  'tool.select': () => useEditorStore.setState({ tool: 'select' }),
  'tool.blade': () => useEditorStore.setState({ tool: 'blade' }),
  'edit.split': () => report(apply(splitClips, { clipIds: 'auto', at: playhead() }, 'Split')),
  'edit.splitAll': () => report(apply(splitClips, { clipIds: 'all', at: playhead() }, 'Split all')),
  'edit.deleteLeft': () => report(apply(deleteLeft, { at: playhead(), clipIds: selection().length ? selection() : undefined }, 'Delete left')),
  'edit.deleteRight': () => report(apply(deleteRight, { at: playhead(), clipIds: selection().length ? selection() : undefined }, 'Delete right')),
  'edit.selectLeft': () => {
    const p = project()
    if (p) selectClips(Object.values(p.clips).filter((c) => c.start < playhead() && !p.tracks[c.trackId]?.locked).map((c) => c.id))
  },
  'edit.selectRight': () => {
    const p = project()
    if (p) selectClips(Object.values(p.clips).filter((c) => clipEnd(c) > playhead() && !p.tracks[c.trackId]?.locked).map((c) => c.id))
  },
  'toggle.magnet': () => togglePref('magnet', 'Main-track magnet'),
  'toggle.snapping': () => togglePref('snapping', 'Auto snapping'),
  'toggle.linkage': () => togglePref('linkage', 'Linkage'),
  'zoom.in': () => setZoom((project()?.editor.zoom || 50) * 1.25),
  'zoom.out': () => setZoom((project()?.editor.zoom || 50) / 1.25),
  'zoom.fit': () => zoomToFit(),
  'edit.nudgeLeft': () => nudge(-1),
  'edit.nudgeRight': () => nudge(1),
  'edit.nudgeLeft10': () => nudge(-10),
  'edit.nudgeRight10': () => nudge(10),

  'add.text': () => {
    const res = apply(addTextClip, { at: playhead() }, 'Add text')
    report(res)
    if (res?.createdIds?.length) selectClips(res.createdIds.slice(0, 1))
  },
  'clip.crop': () => {
    const p = project()
    if (!p) return
    const t = playhead()
    const sel = selection().map((id) => p.clips[id]).find((c) => c && (c.type === 'video' || c.type === 'image'))
    const under = Object.values(p.clips).find((c) => (c.type === 'video' || c.type === 'image') && c.start <= t && t < clipEnd(c) && p.tracks[c.trackId]?.isMain)
    const target = sel ?? under
    if (target) openCropDialog(target.id)
    else toast('Select a video or image clip to crop', 'info')
  },
  'clip.mirror': () => {
    const p = project()
    if (!p) return
    for (const c of selectedVisual(p)) {
      if (!('transform' in c)) continue
      report(apply(updateClip, { clipId: c.id, patch: { transform: { flipH: !c.transform.flipH } } }, 'Mirror'))
    }
  },
  'clip.rotate90': () => {
    const p = project()
    if (!p) return
    for (const c of selectedVisual(p)) {
      if (!('transform' in c)) continue
      report(apply(setClipValue, { clipId: c.id, prop: 'transform.rotation', value: c.transform.rotation + 90, at: playhead() }, 'Rotate'))
    }
  },
  'inspector.speed': () => useEditorStore.setState({ inspectorTab: 'speed' }),
  'audio.volUp': () => volume(0.1),
  'audio.volDown': () => volume(-0.1),
  'help.shortcuts': () => useUiStore.getState().set({ shortcutsOpen: !useUiStore.getState().shortcutsOpen }),

  'clip.freeze': () => broadcast('clip.freeze'),
  'clip.reverse': () => broadcast('clip.reverse'),
  'clip.toggleEnabled': () => {
    const p = project()
    if (!p) return
    for (const id of selection()) {
      const c = p.clips[id]
      if (c) report(apply(updateClip, { clipId: id, patch: { enabled: !c.enabled } }, c.enabled ? 'Disable clip' : 'Enable clip'))
    }
  },
  'marker.add': () => broadcast('marker.add'),
  'settings.open': () => useUiStore.getState().openSettings('general'),
  'help.diagnostics': () => useUiStore.getState().openSettings('about'),
  'help.about': () => useUiStore.getState().openSettings('about'),
  'project.settings': () => {
    selectClips([])
    useEditorStore.setState({ inspectorTab: 'project' })
  },
}

function togglePref(k: 'magnet' | 'snapping' | 'linkage', label: string) {
  const p = project()
  if (!p) return
  const v = !p.editor[k]
  useProjectStore.getState().setEditorPref(k, v)
  toast(`${label} ${v ? 'on' : 'off'}`, { duration: 1200 })
}

function nudge(frames: number) {
  const p = project()
  const ids = selection()
  if (!p || !ids.length) return
  report(apply(moveClips, { clipIds: ids, delta: frames * frame(p) }, 'Nudge'))
}

function volume(deltaDb: number) {
  const p = project()
  if (!p) return
  for (const id of selection()) {
    const c = p.clips[id]
    if (!c || !('volumeDb' in c)) continue
    report(apply(setClipValue, { clipId: id, prop: 'volume', value: Math.min(20, Math.max(-60, c.volumeDb + deltaDb)), at: playhead() }, 'Volume'))
  }
}

/** J/K/L: repeated presses accelerate (the engine handles the rate ladder). */
function shuttle(dir: -1 | 0 | 1) {
  previewEngine.shuttle(dir)
}

export function runAction(id: string): void {
  const fn = ACTIONS[id]
  if (!fn) {
    broadcast(id)
    return
  }
  try {
    const r = fn()
    if (r instanceof Promise) r.catch((e: unknown) => toast(String((e as Error)?.message ?? e), 'error'))
  } catch (e) {
    console.error(`[lincut] action ${id} failed`, e)
    toast(String((e as Error)?.message ?? e), 'error')
  }
}
