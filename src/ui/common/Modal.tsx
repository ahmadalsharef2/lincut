import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cx } from './icon'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title?: ReactNode
  /** Right-aligned footer content (buttons). Omit for no footer. */
  footer?: ReactNode
  width?: number | string
  height?: number | string
  /** Close when the backdrop is clicked (default true). */
  closeOnBackdrop?: boolean
  /** Esc closes (default true). */
  closeOnEsc?: boolean
  /** No body padding. */
  flush?: boolean
  className?: string
  bodyStyle?: CSSProperties
  children?: ReactNode
  'data-testid'?: string
}

/** Panel-coloured dialog over a dimmed backdrop: 48 px header, 56 px footer (SPEC §13.4). */
export function Modal({
  open, onClose, title, footer, width = 480, height, closeOnBackdrop = true, closeOnEsc = true, flush, className, bodyStyle, children, ...rest
}: ModalProps) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEsc) {
        // the top-most modal handles Esc
        const all = document.querySelectorAll('.lc-modal')
        if (all[all.length - 1] !== ref.current) return
        e.stopPropagation()
        e.preventDefault()
        closeRef.current()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      prev?.focus?.()
    }
  }, [open, closeOnEsc])

  if (!open) return null
  return createPortal(
    <div
      className="lc-modal-backdrop"
      onPointerDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) closeRef.current()
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cx('lc-modal', className)}
        style={{ width, height }}
        data-testid={rest['data-testid']}
        // shortcuts must not reach the editor while a dialog is open
        onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation() }}
      >
        {title !== undefined && (
          <div className="lc-modal__header">
            <div className="lc-modal__title">{title}</div>
            <button type="button" className="lc-iconbtn" aria-label="Close" onClick={() => closeRef.current()}>
              <X size={16} />
            </button>
          </div>
        )}
        <div className={cx('lc-modal__body', flush && 'lc-modal__body--flush')} style={bodyStyle}>{children}</div>
        {footer && <div className="lc-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
