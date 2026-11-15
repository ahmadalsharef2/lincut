import {
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

export interface TooltipProps {
  /** Tooltip text. `label` is accepted as an alias. */
  content?: ReactNode
  label?: ReactNode
  /** Shortcut hint shown dimmed after the text, e.g. "Ctrl+B". */
  shortcut?: string
  placement?: 'top' | 'bottom' | 'left' | 'right'
  /** ms before showing; SPEC §13.4: 600. */
  delay?: number
  disabled?: boolean
  children: ReactElement
}

interface Pos { x: number; y: number; placement: NonNullable<TooltipProps['placement']> }

type HoverHandlers = {
  onMouseEnter?: (e: ReactMouseEvent<HTMLElement>) => void
  onMouseLeave?: (e: ReactMouseEvent<HTMLElement>) => void
  onMouseDown?: (e: ReactMouseEvent<HTMLElement>) => void
}

/** Hover tooltip (600 ms, 11 px, elevated surface). Attaches to its single child without a wrapper. */
export function Tooltip({ content, label, shortcut, placement = 'bottom', delay = 600, disabled, children }: TooltipProps) {
  const text = content ?? label
  const [pos, setPos] = useState<Pos | null>(null)
  const timer = useRef<number | null>(null)
  const bubble = useRef<HTMLDivElement>(null)

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])

  // Keep the bubble inside the viewport once it has a size.
  useEffect(() => {
    const el = bubble.current
    if (!pos || !el) return
    const r = el.getBoundingClientRect()
    let dx = 0
    let dy = 0
    if (r.right > window.innerWidth - 4) dx = window.innerWidth - 4 - r.right
    if (r.left < 4) dx = 4 - r.left
    if (r.bottom > window.innerHeight - 4) dy = -(r.height + 40)
    if (dx || dy) el.style.transform += ` translate(${dx}px, ${dy}px)`
  }, [pos])

  if (!isValidElement(children)) return children
  if (text == null || text === '' || disabled) return children

  const childProps = children.props as HoverHandlers
  const hide = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setPos(null)
  }
  const handlers: HoverHandlers = {
    onMouseEnter: (e) => {
      childProps.onMouseEnter?.(e)
      const el = e.currentTarget
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        if (!el.isConnected) return
        const r = el.getBoundingClientRect()
        const p: Pos =
          placement === 'top' ? { x: r.left + r.width / 2, y: r.top - 6, placement }
          : placement === 'left' ? { x: r.left - 6, y: r.top + r.height / 2, placement }
          : placement === 'right' ? { x: r.right + 6, y: r.top + r.height / 2, placement }
          : { x: r.left + r.width / 2, y: r.bottom + 6, placement }
        setPos(p)
      }, delay)
    },
    onMouseLeave: (e) => {
      childProps.onMouseLeave?.(e)
      hide()
    },
    onMouseDown: (e) => {
      childProps.onMouseDown?.(e)
      hide()
    },
  }

  const transform =
    pos?.placement === 'top' ? 'translate(-50%, -100%)'
    : pos?.placement === 'left' ? 'translate(-100%, -50%)'
    : pos?.placement === 'right' ? 'translate(0, -50%)'
    : 'translate(-50%, 0)'

  return (
    <>
      {cloneElement(children as ReactElement<HoverHandlers>, handlers)}
      {pos &&
        createPortal(
          <div ref={bubble} className="lc-tooltip" role="tooltip" style={{ left: pos.x, top: pos.y, transform }}>
            {text}
            {shortcut && <span className="lc-tooltip__kbd">{shortcut}</span>}
          </div>,
          document.body,
        )}
    </>
  )
}
