import { useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { CircleCheck, CircleX, Info, Triangle } from 'lucide-react'
import { cx } from './icon'

export type ToastKind = 'info' | 'success' | 'error' | 'warning'
export interface ToastOptions {
  kind?: ToastKind
  /** ms; default 3000 (errors 5000). 0 = sticky until dismissed. */
  duration?: number
  action?: { label: string; onClick: () => void }
}
interface ToastEntry { id: number; message: string; kind: ToastKind; action?: ToastOptions['action'] }

let toasts: ToastEntry[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
let hostMounted = false
let renderedHosts = 0

export function dismissToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

function ensureHost(): void {
  if (hostMounted || renderedHosts > 0 || typeof document === 'undefined') return
  hostMounted = true
  const el = document.createElement('div')
  el.id = 'lc-toast-root'
  document.body.appendChild(el)
  createRoot(el).render(<Toast />)
}

/** Show a bottom-centre toast (3 s). Works without mounting anything; returns the toast id. */
export function toast(message: string, opts: ToastOptions | ToastKind = {}): number {
  const o: ToastOptions = typeof opts === 'string' ? { kind: opts } : opts
  ensureHost()
  const id = nextId++
  const kind = o.kind ?? 'info'
  toasts = [...toasts.slice(-3), { id, message, kind, action: o.action }]
  emit()
  const ms = o.duration ?? (kind === 'error' ? 5000 : 3000)
  if (ms > 0) window.setTimeout(() => dismissToast(id), ms)
  return id
}
toast.success = (m: string, o: Omit<ToastOptions, 'kind'> = {}) => toast(m, { ...o, kind: 'success' })
toast.error = (m: string, o: Omit<ToastOptions, 'kind'> = {}) => toast(m, { ...o, kind: 'error' })
toast.warning = (m: string, o: Omit<ToastOptions, 'kind'> = {}) => toast(m, { ...o, kind: 'warning' })
toast.info = (m: string, o: Omit<ToastOptions, 'kind'> = {}) => toast(m, { ...o, kind: 'info' })

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => toasts

const ICONS = { info: Info, success: CircleCheck, error: CircleX, warning: Triangle } as const

/** Toast host. Mounted automatically by toast(); rendering it yourself is optional (only one is used). */
export function Toast() {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot)
  useEffect(() => {
    renderedHosts++
    return () => { renderedHosts-- }
  }, [])
  return (
    <div className="lc-toasts" aria-live="polite">
      {list.map((t) => {
        const Icon = ICONS[t.kind]
        return (
          <div key={t.id} className={cx('lc-toast', `lc-toast--${t.kind}`)} role={t.kind === 'error' ? 'alert' : 'status'} onClick={() => dismissToast(t.id)}>
            <Icon size={16} />
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="lc-toast__action"
                onClick={(e) => {
                  e.stopPropagation()
                  t.action?.onClick()
                  dismissToast(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
