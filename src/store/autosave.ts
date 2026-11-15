// src/store/autosave.ts — W1. Debounced autosave via window.lincut.projects.save (SPEC §12, deadline: 800 ms
// after the last change, at least every 10 s during continuous edits). saveNow() for Ctrl+S / leave / export.
import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'
import type { Project } from '../../shared/model/types'
import { useProjectStore } from './project'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'
export interface SaveStatus { state: SaveState; at: string | null; error: string | null }

const DEBOUNCE_MS = 800
const MAX_WAIT_MS = 10_000
/** A rolling snapshot is requested at most every 5 minutes of editing (SPEC §12). */
const SNAPSHOT_EVERY_MS = 5 * 60_000
let lastSnapshotAt = Date.now()

export const saveStatusStore = createStore<SaveStatus>()(() => ({ state: 'idle', at: null, error: null }))

/** { state: 'idle'|'saving'|'saved'|'error', at: ISO time of the last successful save | null } */
export function useSaveStatus(): SaveStatus {
  return useStore(saveStatusStore)
}

let timer: ReturnType<typeof setTimeout> | null = null
let firstPendingAt = 0
let inFlight: Promise<boolean> | null = null
let queued = false

const api = () => (typeof window !== 'undefined' ? window.lincut : undefined)

async function doSave(): Promise<boolean> {
  const st = useProjectStore.getState()
  const p: Project | null = st.project
  const lc = api()
  if (!p || !lc?.projects?.save) return false
  const revision = st.revision
  saveStatusStore.setState({ state: 'saving', error: null })
  try {
    const snapshot = Date.now() - lastSnapshotAt >= SNAPSHOT_EVERY_MS
    const res = await lc.projects.save({ ...p, modifiedAt: new Date().toISOString() }, snapshot ? { snapshot: true } : undefined)
    if (snapshot) lastSnapshotAt = Date.now()
    useProjectStore.getState().markSaved(revision)
    saveStatusStore.setState({ state: 'saved', at: res?.modifiedAt ?? new Date().toISOString(), error: null })
    return true
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.warn('[lincut] autosave failed', e)
    saveStatusStore.setState({ state: 'error', error: msg })
    throw e
  }
}

function runSave(): Promise<boolean> {
  if (inFlight) {
    queued = true
    return inFlight
  }
  inFlight = doSave().finally(() => {
    inFlight = null
    if (queued) {
      queued = false
      if (useProjectStore.getState().dirty) schedule(0)
    }
  })
  return inFlight
}

function schedule(delay = DEBOUNCE_MS) {
  const now = Date.now()
  if (!firstPendingAt) firstPendingAt = now
  if (timer) clearTimeout(timer)
  const wait = Math.max(0, Math.min(delay, MAX_WAIT_MS - (now - firstPendingAt)))
  timer = setTimeout(() => {
    timer = null
    if (useProjectStore.getState().inGesture) { schedule(DEBOUNCE_MS); return } // don't save mid-drag
    firstPendingAt = 0
    runSave().catch(() => { /* status already set */ })
  }, wait)
}

/** Save immediately (Ctrl+S, leaving the editor, before export). Rejects when the save fails. */
export async function saveNow(): Promise<boolean> {
  if (timer) { clearTimeout(timer); timer = null }
  firstPendingAt = 0
  if (!useProjectStore.getState().project) return false
  if (inFlight) await inFlight.catch(() => false)
  return runSave()
}
export const flushSave = saveNow

let unsub: (() => void) | null = null
/** Start watching the project store (idempotent). Returns a stop function. */
export function startAutosave(): () => void {
  if (unsub) return stopAutosave
  let lastId = useProjectStore.getState().project?.id ?? null
  unsub = useProjectStore.subscribe((s, prev) => {
    const p = s.project
    const id = p?.id ?? null
    if (id !== lastId) {
      // Project opened/closed: reset status, no save for the load itself.
      lastId = id
      if (timer) { clearTimeout(timer); timer = null }
      firstPendingAt = 0
      lastSnapshotAt = Date.now()
      saveStatusStore.setState({ state: id ? 'saved' : 'idle', at: id ? (p?.modifiedAt ?? null) : null, error: null })
      return
    }
    if (!p || !s.dirty) return
    // New document state, or a gesture commit that just made it dirty.
    if (p !== prev.project || !prev.dirty || s.revision !== prev.revision) schedule()
  })
  return stopAutosave
}

export function stopAutosave(): void {
  if (unsub) { unsub(); unsub = null }
  if (timer) { clearTimeout(timer); timer = null }
}
