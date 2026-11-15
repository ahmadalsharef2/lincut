// Project session glue: create/open/close projects, import media, save. Used by App, TopBar, Home and shortcuts.
import type { CreateProjectInit, ImportResult, MediaDerived } from '../../shared/ipc'
import type { ID, MediaAsset, Project } from '../../shared/model/types'
import { addAssets, insertMediaClip } from '../../shared/commands'
import { saveNow as storeSaveNow, startAutosave as storeStartAutosave } from '../store'
import { useProjectStore } from '../store/project'
import { useEditorStore } from '../store/editor'
import { useMediaStore } from '../store/media'
import { previewEngine } from '../engine'
import { toast } from '../ui/common'
import { dialogs } from '../testing/hooks'
import { useUiStore } from './uiStore'
import { editDefaultsFromSettings } from '../../shared/model/defaults'
import type { Settings } from '../../shared/ipc'

const errMsg = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e))

/** Push app settings (default durations) into the command context. */
export function applySettings(st: Settings): void {
  useProjectStore.getState().setEditDefaults(editDefaultsFromSettings(st))
}
export async function loadSettings(): Promise<void> {
  try {
    applySettings(await window.lincut.app.getSettings())
  } catch (e) {
    console.warn('[lincut] settings unavailable', e)
  }
}

/** W1 starts autosave when the store barrel loads; this is an idempotent safety net. */
export function startAutosave(): void {
  storeStartAutosave()
}

/** Save the open project immediately (Ctrl+S, leaving the editor, before export). */
export async function saveNow(opts: { toast?: boolean } = {}): Promise<boolean> {
  if (!useProjectStore.getState().project) return false
  try {
    const ok = await storeSaveNow()
    if (opts.toast) toast(ok ? 'Saved' : 'Nothing to save', { kind: ok ? 'success' : 'info', duration: 1500 })
    return ok
  } catch (e) {
    toast(`Save failed: ${errMsg(e)}`, 'error')
    return false
  }
}

/** Feed MediaDerived records into the media store. */
export function pushDerived(list: MediaDerived[]): void {
  if (list.length) useMediaStore.getState().setDerivedMany(list)
}

async function enterEditor(p: Project): Promise<void> {
  useProjectStore.getState().load(p)
  useEditorStore.setState({ screen: 'editor' })
  window.lincut.win.setTitle(`${p.name} — LinCut`)
  const assets = Object.values(p.assets)
  if (assets.length) {
    try {
      pushDerived(await window.lincut.media.register(p.id, assets))
    } catch (e) {
      console.warn('[lincut] media.register failed', e)
    }
  }
}

export async function createProject(init: CreateProjectInit = {}): Promise<Project | null> {
  const ui = useUiStore.getState()
  ui.set({ busy: 'Creating project…' })
  try {
    if (useProjectStore.getState().project) await closeProject({ toHome: false })
    const p = await window.lincut.projects.create(init)
    await enterEditor(p)
    return p
  } catch (e) {
    toast(`Could not create project: ${errMsg(e)}`, 'error')
    return null
  } finally {
    ui.set({ busy: null })
  }
}

export async function openProject(id: ID): Promise<Project | null> {
  const ui = useUiStore.getState()
  ui.set({ busy: 'Opening project…' })
  try {
    if (useProjectStore.getState().project?.id === id) {
      useEditorStore.setState({ screen: 'editor' })
      return useProjectStore.getState().project
    }
    if (useProjectStore.getState().project) await closeProject({ toHome: false })
    const p = await window.lincut.projects.load(id)
    await enterEditor(p)
    return p
  } catch (e) {
    toast(`Could not open project: ${errMsg(e)}`, 'error')
    return null
  } finally {
    ui.set({ busy: null })
  }
}

/** Write a 640 px cover from the frame at the cover time (best effort). */
async function writeCover(p: Project): Promise<void> {
  if (!Object.keys(p.clips).length) return
  try {
    const t = p.cover?.kind === 'frame' ? p.cover.time : 0
    const w = 640
    const h = Math.max(2, Math.round((w * p.canvas.height) / p.canvas.width / 2) * 2)
    const still = await Promise.race([
      previewEngine.renderStill(t, { width: w, height: h }),
      new Promise<null>((res) => window.setTimeout(() => res(null), 2000)),
    ])
    if (!still) return
    const c = document.createElement('canvas')
    c.width = still.width
    c.height = still.height
    const ctx = c.getContext('2d')
    if (!ctx) return
    const px = new Uint8ClampedArray(still.width * still.height * 4)
    px.set(still.rgba.subarray(0, px.length))
    ctx.putImageData(new ImageData(px, still.width, still.height), 0, 0)
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.8))
    if (blob) await window.lincut.projects.setCover(p.id, new Uint8Array(await blob.arrayBuffer()))
  } catch (e) {
    console.warn('[lincut] cover failed', e)
  }
}

/** Flush the save, write the cover, close the project, and (by default) return to Home. */
export async function closeProject({ toHome = true }: { toHome?: boolean } = {}): Promise<void> {
  const p = useProjectStore.getState().project
  if (p) {
    try {
      previewEngine.pause()
    } catch {
      // engine not attached
    }
    await saveNow()
    await writeCover(useProjectStore.getState().project ?? p)
    useProjectStore.getState().close()
  }
  useUiStore.getState().set({ exportOpen: false })
  if (toHome) {
    useEditorStore.setState({ screen: 'home' })
    window.lincut.win.setTitle('LinCut')
  }
}

/** Import files into the open project. Opens the media dialog when `paths` is omitted. Returns the new assets. */
export async function importMedia(paths?: string[], opts: { addToTimeline?: boolean } = {}): Promise<MediaAsset[]> {
  const p = useProjectStore.getState().project
  if (!p) return []
  const list = paths ?? (await dialogs.openMedia({ multi: true, kind: 'any' }))
  if (!list.length) return []
  let results: ImportResult[]
  try {
    results = await window.lincut.media.import(p.id, list)
  } catch (e) {
    toast(`Import failed: ${errMsg(e)}`, 'error')
    return []
  }
  const assets = results.flatMap((r) => (r.asset ? [r.asset] : []))
  const failed = results.filter((r) => r.error)
  if (failed.length) toast(`${failed.length} file(s) could not be imported: ${failed[0].error?.message ?? ''}`, 'error')
  if (!assets.length) return []
  const res = useProjectStore.getState().apply(addAssets, { assets }, 'Import media')
  if (res && res.ok === false) toast(res.error ?? 'Import failed', 'error')
  try {
    pushDerived(await window.lincut.media.derived(assets.map((a) => a.id)))
  } catch {
    // derived info arrives later through media:derived events
  }
  if (opts.addToTimeline) {
    for (const a of assets) {
      if (a.kind === 'audio') continue
      const end = Object.values(useProjectStore.getState().project?.clips ?? {}).reduce((m, c) => Math.max(m, c.start + c.duration), 0)
      useProjectStore.getState().apply(insertMediaClip, { assetId: a.id, target: 'main', at: end }, 'Add to timeline')
    }
  }
  toast(assets.length === 1 ? `Imported ${assets[0].name}` : `Imported ${assets.length} files`, { kind: 'success', duration: 2000 })
  return assets
}
