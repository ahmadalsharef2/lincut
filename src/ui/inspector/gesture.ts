// Inspector edit transactions. One drag / typing burst = one undo step (SPEC §6.3 "Undo").
//
// `change()` opens a store transaction (`begin`) on the first call of a gesture and re-applies the
// latest args with `update()` on every call. The gesture commits on `commit()` (PropertyRow
// onCommit, blur), on the next window pointerup, or after a short idle period when no pointer is
// down (keyboard steps, wheel, typing). A change to a different key commits the previous gesture
// first, because `update()` replays only the latest command from the begin snapshot.
import { useProjectStore } from '../../store/project'

type ApplyFn = ReturnType<typeof useProjectStore.getState>['apply']
type AnyCommand = Parameters<ApplyFn>[0]

interface ActiveGesture {
  key: string
  idleMs: number
}

let active: ActiveGesture | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null
let pointerDown = false
let listening = false

function ensureListeners(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('pointerdown', () => { pointerDown = true }, true)
  const up = () => {
    pointerDown = false
    // Let the control's own onCommit run first; then close anything left open.
    if (active) setTimeout(() => { if (active && !pointerDown) scheduleIdle(active.idleMs) }, 0)
  }
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  // Window (not element) blur: the app lost focus mid-gesture.
  window.addEventListener('blur', () => commitGesture())
}

// Track the pointer from the start so the very first drag is not idle-committed mid-gesture.
ensureListeners()

function clearIdle(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
}

function scheduleIdle(ms: number): void {
  clearIdle()
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (pointerDown) return
    commitGesture()
  }, ms)
}

/** Apply `cmd(args)` inside the gesture identified by `key` (label is the undo label). */
export function change<A>(
  key: string,
  label: string,
  cmd: (draft: never, args: A, ctx: never) => unknown,
  args: NoInfer<A>,
  idleMs = 450,
): void {
  ensureListeners()
  const store = useProjectStore.getState()
  if (!store.project) return
  // The store may have closed the transaction itself (undo, another apply): resync.
  if (active && !store.inGesture) active = null
  if (active && active.key !== key) commitGesture()
  if (!active) {
    store.begin(label)
    active = { key, idleMs }
  }
  ;(store.update as (c: AnyCommand, a: unknown) => unknown)(cmd as unknown as AnyCommand, args)
  if (!pointerDown) scheduleIdle(idleMs)
  else clearIdle()
}

/** Close the open gesture (if any) as one undo step. */
export function commitGesture(): void {
  clearIdle()
  if (!active) return
  active = null
  const store = useProjectStore.getState()
  if (store.inGesture) store.commit()
}

/** Run one command as its own undo step (closes any open gesture first). */
export function run<A>(cmd: (draft: never, args: A, ctx: never) => unknown, args: NoInfer<A>, label?: string): boolean {
  commitGesture()
  const store = useProjectStore.getState()
  if (!store.project) return false
  const res = (store.apply as (c: AnyCommand, a: unknown, l?: string) => { ok: boolean } | undefined)(
    cmd as unknown as AnyCommand,
    args,
    label,
  )
  return !res || res.ok !== false
}

export function isGestureActive(): boolean {
  return active !== null
}
