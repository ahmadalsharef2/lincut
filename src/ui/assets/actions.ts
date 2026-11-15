// Asset-panel actions: import, and "add at playhead" for every tab. All edits go through
// useProjectStore.apply() with commands from shared/commands (SPEC §6.4).
import type { Clip, ID, MediaAsset, Project, StickerSource, TextStyle } from '../../../shared/model/types'
import {
  addAdjustmentClip,
  addEffectClip,
  addEffectToClip,
  addFilterClip,
  addStickerClip,
  addTextClip,
  addTransition,
  applyFilterToClip,
  insertMediaClip,
  removeAsset,
} from '../../../shared/commands'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { playheadStore } from '../../store/playhead'
import { toast } from '../common'
import { importMedia } from '../../app/session'
import { dialogs } from '../../testing/hooks'

interface ApplyResult {
  ok: boolean
  error?: string
  createdIds?: ID[]
}

const playheadT = (): number => playheadStore.getState().t

function currentProject(): Project | null {
  return useProjectStore.getState().project
}

function report(res: ApplyResult | undefined, fallback: string): boolean {
  if (res && !res.ok) {
    toast(res.error || fallback, 'error')
    return false
  }
  return true
}

/** Select the clips (or transition) a command created, so the inspector shows them. */
function selectCreated(res: ApplyResult | undefined): void {
  const project = currentProject()
  if (!project || !res?.createdIds?.length) return
  const clipIds = res.createdIds.filter((id) => project.clips[id])
  const transitionId = res.createdIds.find((id) => project.transitions[id]) ?? null
  const editor = useEditorStore.getState()
  if (transitionId) editor.selectTransition(transitionId)
  else if (clipIds.length) editor.select(clipIds)
}

/* ───────────────────────────── import ───────────────────────────── */
// One import path for the whole app: W7a's session.importMedia (dialog test bypass, addAssets, derived push).

/** Imports absolute paths into the open project (OS file drop, test hook). Returns the added assets. */
export async function importPaths(paths: string[]): Promise<MediaAsset[]> {
  if (!currentProject()) {
    toast('Open a project before importing media', 'warning')
    return []
  }
  if (!paths.length) return []
  return importMedia(paths)
}

/** Opens the system file picker and imports the chosen files (Media/Audio tab buttons). */
export async function importMediaDialog(kind: 'any' | 'video' | 'audio' | 'image' = 'any'): Promise<void> {
  if (!currentProject()) {
    toast('Open a project before importing media', 'warning')
    return
  }
  let paths: string[] = []
  try {
    paths = await dialogs.openMedia({ multi: true, kind })
  } catch (err) {
    toast(`Couldn't open the file picker: ${err instanceof Error ? err.message : String(err)}`, 'error')
    return
  }
  if (paths.length) await importMedia(paths)
}

/** Paths of files dropped from the OS file manager. */
export function pathsFromFiles(files: FileList | File[]): string[] {
  const out: string[] = []
  for (const f of Array.from(files)) {
    try {
      const p = window.lincut.media.pathForFile(f)
      if (p) out.push(p)
    } catch {
      // not a local file
    }
  }
  return out
}

/* ───────────────────────────── add at playhead ───────────────────────────── */

export function addAssetAtPlayhead(assetId: ID): void {
  const res = useProjectStore.getState().apply(insertMediaClip, { assetId, target: 'auto', at: playheadT() }, 'Add media')
  if (report(res, 'Could not add this media')) selectCreated(res)
}

/** Appends a video/image asset at the end of the main track. */
export function appendAssetToMain(assetId: ID): void {
  const project = currentProject()
  if (!project) return
  const main = project.tracks[project.visualTrackOrder[0]]
  const end = (main?.clipIds ?? []).reduce((m, id) => {
    const c = project.clips[id]
    return c ? Math.max(m, c.start + c.duration) : m
  }, 0)
  const res = useProjectStore.getState().apply(insertMediaClip, { assetId, target: 'main', at: end }, 'Add to main track')
  if (report(res, 'Could not add this media')) selectCreated(res)
}

export function removeAssetFromProject(assetId: ID): void {
  const res = useProjectStore.getState().apply(removeAsset, { assetId }, 'Remove media')
  report(res, 'This media is used on the timeline; delete its clips first')
}

export function addTextAtPlayhead(style?: Partial<TextStyle>): void {
  const res = useProjectStore.getState().apply(addTextClip, style ? { at: playheadT(), style } : { at: playheadT() }, 'Add text')
  if (report(res, 'Could not add text')) selectCreated(res)
}

export function addStickerAtPlayhead(source: StickerSource): void {
  const res = useProjectStore.getState().apply(addStickerClip, { at: playheadT(), source }, 'Add sticker')
  if (report(res, 'Could not add the sticker')) selectCreated(res)
}

export function addAdjustmentAtPlayhead(): void {
  const res = useProjectStore.getState().apply(addAdjustmentClip, { at: playheadT() }, 'Add adjustment layer')
  if (report(res, 'Could not add an adjustment layer')) selectCreated(res)
}

/** The selected video/image clip (the only clip types with their own filter and effect stack). */
export function selectedMediaVisualClip(): Clip | null {
  const project = currentProject()
  if (!project) return null
  const ids = useEditorStore.getState().selection.clipIds
  for (const id of ids) {
    const c = project.clips[id]
    if (c && (c.type === 'video' || c.type === 'image')) return c
  }
  return null
}

export function applyEffect(effectType: string, effectName: string): void {
  const target = selectedMediaVisualClip()
  const store = useProjectStore.getState()
  if (target) {
    const res = store.apply(addEffectToClip, { clipId: target.id, effectType }, `Add effect ${effectName}`)
    if (report(res, 'Could not apply the effect')) toast(`${effectName} applied to ${target.name}`, { kind: 'success', duration: 2000 })
    return
  }
  const res = store.apply(addEffectClip, { at: playheadT(), effectType }, `Add effect ${effectName}`)
  if (report(res, 'Could not add the effect')) selectCreated(res)
}

export function applyFilter(presetId: string, presetName: string): void {
  const target = selectedMediaVisualClip()
  const store = useProjectStore.getState()
  if (target) {
    const res = store.apply(applyFilterToClip, { clipId: target.id, presetId }, `Filter ${presetName}`)
    if (report(res, 'Could not apply the filter')) toast(`${presetName} applied to ${target.name}`, { kind: 'success', duration: 2000 })
    return
  }
  const res = store.apply(addFilterClip, { at: playheadT(), presetId }, `Add filter ${presetName}`)
  if (report(res, 'Could not add the filter')) selectCreated(res)
}

export interface Cut {
  trackId: ID
  fromClipId: ID
  toClipId: ID
  at: number
}

/** Cuts (adjacent clip pairs) on a video track, sorted by time. */
export function cutsOnTrack(project: Project, trackId: ID): Cut[] {
  const track = project.tracks[trackId]
  if (!track || track.kind !== 'video') return []
  const clips = track.clipIds
    .map((id) => project.clips[id])
    .filter((c): c is Clip => !!c)
    .sort((a, b) => a.start - b.start)
  const cuts: Cut[] = []
  for (let i = 0; i + 1 < clips.length; i++) {
    const a = clips[i]
    const b = clips[i + 1]
    const end = a.start + a.duration
    if (Math.abs(end - b.start) <= 2) cuts.push({ trackId, fromClipId: a.id, toClipId: b.id, at: end })
  }
  return cuts
}

/** The cut nearest the playhead: on the selected clip's video track if any, else on the main track. */
export function nearestCut(project: Project, t: number): Cut | null {
  const selected = useEditorStore.getState().selection.clipIds.map((id) => project.clips[id]).find(Boolean)
  const mainId = project.visualTrackOrder[0]
  const trackIds: ID[] = []
  if (selected && project.tracks[selected.trackId]?.kind === 'video') trackIds.push(selected.trackId)
  if (mainId && !trackIds.includes(mainId)) trackIds.push(mainId)
  for (const trackId of trackIds) {
    const cuts = cutsOnTrack(project, trackId)
    if (!cuts.length) continue
    let best = cuts[0]
    for (const c of cuts) if (Math.abs(c.at - t) < Math.abs(best.at - t)) best = c
    return best
  }
  return null
}

export function applyTransition(type: string, name: string): void {
  const project = currentProject()
  if (!project) return
  const cut = nearestCut(project, playheadT())
  if (!cut) {
    toast('Place two clips next to each other on the main track first — transitions go on the cut between them', 'warning')
    return
  }
  const res = useProjectStore.getState().apply(
    addTransition,
    { trackId: cut.trackId, fromClipId: cut.fromClipId, toClipId: cut.toClipId, type },
    `Transition ${name}`,
  )
  if (report(res, 'Could not add the transition')) selectCreated(res)
}

/* ───────────────────────────── drag & drop payloads (W7b → W8) ───────────────────────────── */

export const DND = {
  asset: 'application/x-lincut-asset',
  text: 'application/x-lincut-text',
  sticker: 'application/x-lincut-sticker',
  effect: 'application/x-lincut-effect',
  filter: 'application/x-lincut-filter',
  transition: 'application/x-lincut-transition',
  adjustment: 'application/x-lincut-adjustment',
} as const

export type DndType = (typeof DND)[keyof typeof DND]

export function setDragPayload(e: { dataTransfer: DataTransfer }, type: DndType, payload: object): void {
  e.dataTransfer.setData(type, JSON.stringify(payload))
  e.dataTransfer.effectAllowed = 'copy'
}
