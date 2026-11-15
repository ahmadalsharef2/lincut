import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cx } from './icon'

export function ProgressBar({ value, indeterminate, className, style }: { value: number; indeterminate?: boolean; className?: string; style?: CSSProperties }) {
  const pct = Math.max(0, Math.min(1, value)) * 100
  return (
    <div
      className={cx('lc-progress', indeterminate && 'lc-progress--indeterminate', className)}
      style={style}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(pct)}
    >
      <div className="lc-progress__fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={cx('lc-spinner', className)} />
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="lc-kbd">{children}</kbd>
}

export interface SplitterProps {
  direction: 'vertical' | 'horizontal'
  /** Pixel delta since the gesture started. */
  onDrag: (delta: number) => void
  onDragStart?: () => void
  onDragEnd?: () => void
  onReset?: () => void
  className?: string
}

/** 6 px hit area, 1–2 px visible line that turns accent on hover/drag. `vertical` = a column divider. */
export function Splitter({ direction, onDrag, onDragStart, onDragEnd, onReset, className }: SplitterProps) {
  const start = useRef<number | null>(null)
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.classList.add('lc-splitter--drag')
    start.current = direction === 'vertical' ? e.clientX : e.clientY
    onDragStart?.()
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return
    onDrag((direction === 'vertical' ? e.clientX : e.clientY) - start.current)
  }
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return
    start.current = null
    e.currentTarget.classList.remove('lc-splitter--drag')
    onDragEnd?.()
  }
  return (
    <div
      role="separator"
      aria-orientation={direction}
      className={cx(direction === 'vertical' ? 'lc-splitter-x' : 'lc-splitter-y', className)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
    />
  )
}
