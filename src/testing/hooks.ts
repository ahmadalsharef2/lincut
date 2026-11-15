// Test hook registry (SPEC §4.2). Exposed as window.__lincutTest only when main reports app.info().test (LINCUT_TEST=1).
type HookFn = (...args: never[]) => unknown

const hooks: Record<string, HookFn> = {}
const fallbacks = new Set<string>()

/** Register a hook. `fallback` hooks never replace a real one and are replaced by a later real registration. */
export function registerTestHook(name: string, fn: HookFn, opts: { fallback?: boolean } = {}): () => void {
  if (opts.fallback) {
    if (hooks[name] && !fallbacks.has(name)) return () => {}
    fallbacks.add(name)
  } else {
    fallbacks.delete(name)
  }
  hooks[name] = fn
  return () => {
    if (hooks[name] === fn) {
      delete hooks[name]
      fallbacks.delete(name)
    }
  }
}

export function getTestHooks(): Readonly<Record<string, HookFn>> {
  return hooks
}

let exposed = false
export function isTestMode(): boolean {
  return exposed
}

/** Called once at startup by src/main.tsx. */
export async function exposeTestHooksIfEnabled(): Promise<boolean> {
  try {
    const info = await window.lincut?.app.info()
    if (!info?.test) return false
  } catch {
    return false
  }
  exposed = true
  ;(window as unknown as { __lincutTest: Record<string, HookFn> }).__lincutTest = new Proxy(hooks, {
    get: (target, prop) => (typeof prop === 'string' ? target[prop] : undefined),
    ownKeys: (target) => Reflect.ownKeys(target),
    getOwnPropertyDescriptor: (target, prop) => Reflect.getOwnPropertyDescriptor(target, prop),
  })
  return true
}

/* ───────── dialog bypass (setNextDialogResult) ───────── */

type DialogKind = 'openMedia' | 'chooseDirectory' | 'chooseExportPath'
const nextDialog: Partial<Record<DialogKind | 'any', unknown[]>> = {}

/** Queue the result the next native dialog of `kind` (or any kind) returns instead of opening. */
export function setNextDialogResult(kind: DialogKind | 'any', result: unknown): void {
  ;(nextDialog[kind] ??= []).push(result)
}
function takeDialog(kind: DialogKind): { hit: boolean; value: unknown } {
  for (const k of [kind, 'any'] as const) {
    const q = nextDialog[k]
    if (q && q.length) return { hit: true, value: q.shift() }
  }
  return { hit: false, value: undefined }
}

/** Dialog wrappers that honour setNextDialogResult. Use these instead of window.lincut.dialog.* directly. */
export const dialogs = {
  async openMedia(opts?: Parameters<typeof window.lincut.dialog.openMedia>[0]): Promise<string[]> {
    const t = takeDialog('openMedia')
    if (t.hit) return Array.isArray(t.value) ? (t.value as string[]) : t.value ? [String(t.value)] : []
    return window.lincut.dialog.openMedia(opts)
  },
  async chooseDirectory(defaultPath?: string): Promise<string | null> {
    const t = takeDialog('chooseDirectory')
    if (t.hit) return (t.value as string | null) ?? null
    return window.lincut.dialog.chooseDirectory(defaultPath)
  },
  async chooseExportPath(defaultName: string, ext: Parameters<typeof window.lincut.dialog.chooseExportPath>[1]): Promise<string | null> {
    const t = takeDialog('chooseExportPath')
    if (t.hit) return (t.value as string | null) ?? null
    return window.lincut.dialog.chooseExportPath(defaultName, ext)
  },
}

registerTestHook('setNextDialogResult', setNextDialogResult as HookFn)
registerTestHook('listHooks', (() => Object.keys(hooks)) as HookFn)
