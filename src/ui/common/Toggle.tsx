import type { ReactNode } from 'react'
import { Check, Minus } from 'lucide-react'
import { cx } from './icon'

export interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  disabled?: boolean
  className?: string
  'aria-label'?: string
}

/** 28×16 switch. */
export function Toggle({ checked, onChange, label, disabled, className, ...aria }: ToggleProps) {
  const sw = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={aria['aria-label'] ?? (typeof label === 'string' ? label : undefined)}
      disabled={disabled}
      className={cx('lc-toggle', checked && 'lc-toggle--on', !label && className)}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
    />
  )
  if (!label) return sw
  return (
    <label className={cx('lc-toggle-label', className)}>
      {sw}
      <span>{label}</span>
    </label>
  )
}

export interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  disabled?: boolean
  indeterminate?: boolean
  className?: string
  'aria-label'?: string
}

export function Checkbox({ checked, onChange, label, disabled, indeterminate, className, ...aria }: CheckboxProps) {
  return (
    <span
      className={cx('lc-check', disabled && 'lc-check--disabled', className)}
      onClick={() => !disabled && onChange(!checked)}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={indeterminate ? 'mixed' : checked}
        aria-label={aria['aria-label'] ?? (typeof label === 'string' ? label : undefined)}
        disabled={disabled}
        className={cx('lc-check__box', (checked || indeterminate) && 'lc-check__box--on')}
        onClick={(e) => {
          e.stopPropagation()
          onChange(!checked)
        }}
      >
        {indeterminate ? <Minus size={10} strokeWidth={3} /> : checked ? <Check size={10} strokeWidth={3} /> : null}
      </button>
      {label != null && <span>{label}</span>}
    </span>
  )
}
