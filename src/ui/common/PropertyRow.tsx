import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { cx } from './icon'
import { Slider } from './Slider'
import { NumberField } from './NumberField'
import { KeyframeButton, type KeyframeState } from './KeyframeButton'

export interface PropertyRowKeyframe {
  state: KeyframeState
  onToggle: () => void
  onPrev?: () => void
  onNext?: () => void
}

export interface PropertyRowProps {
  label: ReactNode
  /** Model path (e.g. 'transform.scale'); informational, used as data-prop for tests. */
  prop?: string
  value?: number
  min?: number
  max?: number
  step?: number
  unit?: string
  /** Decimals for the value field (defaults from step). */
  precision?: number
  /** Fires during drags (wrap in begin/update) and for typed values right before onCommit. */
  onChange?: (v: number) => void
  /** Fires on release / Enter / arrow step. */
  onCommit?: (v: number) => void
  /** Fires when a drag gesture begins. */
  onStart?: () => void
  keyframe?: PropertyRowKeyframe
  onReset?: () => void
  /** Fill origin for bipolar ranges (e.g. 0 for −100..100). */
  origin?: number
  disabled?: boolean
  /** Hide the slider and show only the value field. */
  noSlider?: boolean
  format?: (v: number) => string
  /** Custom control instead of slider + field (label/keyframe/reset still render). */
  children?: ReactNode
  className?: string
}

/** label 84 px · slider · 56 px value field · ◇ · ↺ (SPEC §13.2/§13.4). */
export function PropertyRow({
  label, prop, value = 0, min = 0, max = 100, step = 1, unit, precision, onChange, onCommit, onStart, keyframe, onReset,
  origin, disabled, noSlider, format, children, className,
}: PropertyRowProps) {
  const change = onChange ?? (() => {})
  // Typed values: emit change then commit so gesture-style callers (begin/update/commit) work too.
  const commitTyped = (v: number) => {
    onCommit?.(v)
  }
  return (
    <div className={cx('lc-prop', disabled && 'lc-prop--disabled', className)} data-prop={prop}>
      <div className="lc-prop__label" title={typeof label === 'string' ? label : undefined}>{label}</div>
      <div className="lc-prop__control">
        {children ?? (
          <>
            {!noSlider && (
              <Slider
                value={value}
                min={min}
                max={max}
                step={step}
                origin={origin}
                disabled={disabled}
                onStart={onStart}
                onChange={change}
                onCommit={onCommit}
                aria-label={typeof label === 'string' ? label : prop}
              />
            )}
            <NumberField
              value={value}
              min={min}
              max={max}
              step={step}
              precision={precision}
              unit={unit}
              disabled={disabled}
              format={format}
              onStart={onStart}
              onChange={change}
              onCommit={commitTyped}
              aria-label={typeof label === 'string' ? `${label} value` : prop}
            />
          </>
        )}
      </div>
      <div className="lc-prop__tail">
        {keyframe ? <KeyframeButton {...keyframe} disabled={disabled} /> : <span style={{ width: 20 }} />}
        {onReset ? (
          <button type="button" className="lc-kf__btn lc-reset-btn" aria-label="Reset" title="Reset" disabled={disabled} onClick={onReset}>
            <RotateCcw size={12} />
          </button>
        ) : (
          <span style={{ width: 20 }} />
        )}
      </div>
    </div>
  )
}
