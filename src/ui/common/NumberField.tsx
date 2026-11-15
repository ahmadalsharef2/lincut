import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { cx } from './icon'
import { snapToStep } from './Slider'

export interface NumberFieldProps {
  value: number
  onChange: (v: number) => void
  /** Fires on release of a scrub, on Enter/blur after typing, and after each arrow/wheel step. */
  onCommit?: (v: number) => void
  /** Fires when a scrub gesture begins. */
  onStart?: () => void
  min?: number
  max?: number
  step?: number
  /** Decimals shown; defaults from `step`. */
  precision?: number
  unit?: string
  /** Alias of `unit`. */
  suffix?: string
  width?: number | string
  disabled?: boolean
  format?: (v: number) => string
  parse?: (s: string) => number
  className?: string
  style?: CSSProperties
  'aria-label'?: string
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Numeric field: drag-scrub horizontally, wheel and ↑/↓ step; Shift ×10, Alt ×0.1 (SPEC §13.4). */
export function NumberField({
  value, onChange, onCommit, onStart, min = -Infinity, max = Infinity, step = 1, precision, unit, suffix, width,
  disabled, format, parse, className, style, ...aria
}: NumberFieldProps) {
  const decimals = precision ?? Math.min(4, (String(step).split('.')[1] ?? '').length)
  const fmt = format ?? ((v: number) => (Number.isFinite(v) ? v.toFixed(decimals) : ''))
  const [text, setText] = useState<string | null>(null) // non-null while typing
  const inputRef = useRef<HTMLInputElement>(null)
  const drag = useRef<{ x: number; start: number; moved: boolean; last: number; id: number } | null>(null)
  const u = unit ?? suffix

  const stepFor = (e: { shiftKey: boolean; altKey: boolean }) => step * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1)
  const fit = (v: number, fine: boolean) => clamp(fine ? Number(v.toFixed(decimals + 1)) : snapToStep(v, 0, step), min, max)

  // Wheel needs a non-passive listener to preventDefault.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (disabled || (document.activeElement !== el && !el.matches(':hover'))) return
      e.preventDefault()
      const dir = e.deltaY < 0 ? 1 : -1
      const v = fit(value + dir * stepFor(e), e.altKey)
      onChange(v)
      onCommit?.(v)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const commitText = () => {
    if (text === null) return
    const raw = parse ? parse(text) : Number(text.replace(',', '.').replace(/[^\d.+-eE]/g, ''))
    setText(null)
    if (!Number.isFinite(raw)) return
    const v = clamp(raw, min, max)
    if (v !== value) {
      onChange(v)
      onCommit?.(v)
    }
  }

  const onPointerDown = (e: PointerEvent<HTMLInputElement>) => {
    if (disabled || e.button !== 0 || document.activeElement === e.currentTarget) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, start: value, moved: false, last: value, id: e.pointerId }
  }
  const onPointerMove = (e: PointerEvent<HTMLInputElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    if (!d.moved && Math.abs(dx) < 3) return
    if (!d.moved) {
      d.moved = true
      onStart?.()
    }
    const v = fit(d.start + Math.round(dx / 2) * stepFor(e), e.altKey)
    if (v !== d.last) {
      d.last = v
      onChange(v)
    }
  }
  const onPointerUp = (e: PointerEvent<HTMLInputElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (d.moved) onCommit?.(d.last)
    else {
      // plain click → text editing
      const el = e.currentTarget
      el.focus()
      el.select()
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation() // keep editor shortcuts out of the field
    if (e.key === 'Enter') {
      commitText()
      e.currentTarget.blur()
    } else if (e.key === 'Escape') {
      setText(null)
      e.currentTarget.blur()
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const base = text !== null ? Number(text) : value
      const v = fit((Number.isFinite(base) ? base : value) + (e.key === 'ArrowUp' ? 1 : -1) * stepFor(e), e.altKey)
      setText(null)
      onChange(v)
      onCommit?.(v)
    }
  }

  return (
    <span className={cx('lc-num-wrap', u && 'lc-num-wrap--unit', className)} style={style}>
      <input
        ref={inputRef}
        className="lc-num"
        style={{ width }}
        type="text"
        inputMode="decimal"
        spellCheck={false}
        disabled={disabled}
        aria-label={aria['aria-label']}
        value={text ?? fmt(value)}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commitText}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {u && <span className="lc-num-unit">{u}</span>}
    </span>
  )
}
