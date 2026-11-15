import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { cx } from './icon'

export interface SliderProps {
  value: number
  min: number
  max: number
  step?: number
  /** Fires continuously while dragging (and on keyboard steps). */
  onChange: (v: number) => void
  /** Fires once on release (and after each keyboard step). */
  onCommit?: (v: number) => void
  /** Fires on pointer down, before the first onChange (gesture begin). */
  onStart?: () => void
  disabled?: boolean
  /** Fill from this value instead of `min` (e.g. 0 for a −100..100 range). */
  origin?: number
  width?: number | string
  className?: string
  style?: CSSProperties
  'aria-label'?: string
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function snapToStep(v: number, min: number, step: number | undefined): number {
  if (!step || step <= 0) return v
  const n = Math.round((v - min) / step)
  const out = min + n * step
  // trim float noise (0.1 + 0.2)
  const decimals = Math.min(10, (String(step).split('.')[1] ?? '').length)
  return Number(out.toFixed(decimals))
}

/** 4 px track, accent fill, 12 px white thumb (SPEC §13.2 property row). */
export function Slider({ value, min, max, step, onChange, onCommit, onStart, disabled, origin, width, className, style, ...aria }: SliderProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const last = useRef(value)
  const span = max - min || 1
  const frac = clamp((value - min) / span, 0, 1)
  const o = clamp(((origin ?? min) - min) / span, 0, 1)

  const valueAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    const f = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1)
    return clamp(snapToStep(min + f * span, min, step), min, max)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return
    e.preventDefault()
    ref.current?.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    onStart?.()
    const v = valueAt(e.clientX)
    last.current = v
    if (v !== value) onChange(v)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    const v = valueAt(e.clientX)
    if (v !== last.current) {
      last.current = v
      onChange(v)
    }
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    onCommit?.(last.current)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const base = step && step > 0 ? step : span / 100
    const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
    let next: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + base * mult
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - base * mult
    else if (e.key === 'Home') next = min
    else if (e.key === 'End') next = max
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    const v = clamp(snapToStep(next, min, e.altKey ? undefined : step), min, max)
    onStart?.()
    onChange(v)
    onCommit?.(v)
  }

  const lo = Math.min(o, frac)
  const hi = Math.max(o, frac)
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-disabled={disabled || undefined}
      aria-label={aria['aria-label']}
      className={cx('lc-slider', dragging && 'lc-slider--drag', disabled && 'lc-slider--disabled', className)}
      style={{ width, ...style }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
    >
      <div className="lc-slider__track">
        <div className="lc-slider__fill" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
        <div className="lc-slider__thumb" style={{ left: `${frac * 100}%` }} />
      </div>
    </div>
  )
}
