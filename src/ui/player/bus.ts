/**
 * Tiny cross-component bus for player tools that other panels can open:
 *  - pickColorFromPreview(): eyedropper (W9 ColorField `eyedropper` prop) → '#RRGGBB' or null (Esc).
 *  - openCropDialog(clipId): crop dialog for a video/image clip (W9 Crop button, W8 toolbar crop).
 */
type Listener = () => void
const listeners = new Set<Listener>()
const notify = () => {
  for (const l of listeners) l()
}
export function subscribePlayerBus(cb: Listener): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

let pick: ((hex: string | null) => void) | null = null
export function pickColorFromPreview(): Promise<string | null> {
  resolvePick(null)
  return new Promise((resolve) => {
    pick = resolve
    notify()
  })
}
export const isPicking = (): boolean => pick !== null
export function resolvePick(hex: string | null): void {
  const p = pick
  pick = null
  if (p) {
    notify()
    p(hex)
  }
}

let cropClipId: string | null = null
export function openCropDialog(clipId: string): void {
  cropClipId = clipId
  notify()
}
export const getCropClipId = (): string | null => cropClipId
export function closeCropDialog(): void {
  cropClipId = null
  notify()
}

/* Window events dispatched by other panels (W8 timeline / W9 inspector). */
if (typeof window !== 'undefined') {
  window.addEventListener('lincut:open-crop', (e) => {
    const id = (e as CustomEvent<{ clipId?: string }>).detail?.clipId
    if (id) openCropDialog(id)
  })
  window.addEventListener('lincut:eyedropper', (e) => {
    const onPick = (e as CustomEvent<{ onPick?: (hex: string) => void }>).detail?.onPick
    void pickColorFromPreview().then((hex) => {
      if (hex && onPick) onPick(hex)
    })
  })
}
