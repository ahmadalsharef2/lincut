import { useLayoutEffect, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from './icon'

export type Anchor = { x: number; y: number } | DOMRect | HTMLElement | null

export interface PopoverProps {
  open: boolean
  anchor: Anchor
  onClose: () => void
  /** Placement relative to an element/rect anchor. Points always open down-right (flipped to fit). */
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start'
  offset?: number
  className?: string
  style?: CSSProperties
  children: ReactNode
  /** Elements whose pointerdown should not close (e.g. the trigger). */
  ignore?: (HTMLElement | null)[]
}

function anchorRect(a: Exclude<Anchor, null>): { left: number; top: number; right: number; bottom: number; point: boolean } {
  if (a instanceof HTMLElement) {
    const r = a.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, point: false }
  }
  if (typeof DOMRect !== 'undefined' && a instanceof DOMRect) return { left: a.left, top: a.top, right: a.right, bottom: a.bottom, point: false }
  const p = a as { x: number; y: number }
  return { left: p.x, top: p.y, right: p.x, bottom: p.y, point: true }
}

/** Floating surface positioned against an anchor, clamped to the viewport; closes on outside click and Esc. */
export function Popover({ open, anchor, onClose, placement = 'bottom-start', offset = 4, className, style, children, ignore }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    if (!open || !anchor || !ref.current) {
      setPos(null)
      return
    }
    const el = ref.current
    const a = anchorRect(anchor)
    const w = el.offsetWidth
    const h = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left: number
    let top: number
    if (a.point) {
      left = a.left
      top = a.top
      if (left + w > vw - 4) left = Math.max(4, a.left - w)
      if (top + h > vh - 4) top = Math.max(4, a.top - h)
    } else if (placement === 'right-start') {
      left = a.right + offset
      top = a.top - 4
      if (left + w > vw - 4) left = Math.max(4, a.left - w - offset)
      if (top + h > vh - 4) top = Math.max(4, vh - 4 - h)
    } else {
      left = placement === 'bottom-end' ? a.right - w : a.left
      top = placement === 'top-start' ? a.top - h - offset : a.bottom + offset
      if (top + h > vh - 4) top = Math.max(4, a.top - h - offset)
      if (top < 4) top = Math.min(vh - h - 4, a.bottom + offset)
      left = Math.min(Math.max(4, left), vw - w - 4)
    }
    setPos((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }))
  }, [open, anchor, placement, offset])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t)) return
      // nested popovers (submenus, colour pickers) render as separate portals
      if ((t as Element).closest?.('.lc-popover')) return
      if (ignore?.some((el) => el?.contains(t))) return
      closeRef.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
      }
    }
    const onBlur = () => closeRef.current()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [open, ignore])

  if (!open || !anchor) return null
  return createPortal(
    <div
      ref={ref}
      className={cx('lc-popover', className)}
      style={{ ...style, left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  )
}
