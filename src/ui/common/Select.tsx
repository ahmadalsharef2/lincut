import type { CSSProperties } from 'react'
import { ChevronDown } from 'lucide-react'
import { cx } from './icon'

export interface SelectOption<T extends string | number = string> {
  value: T
  label: string
  /** Dim suffix, e.g. "YouTube" for 16:9. */
  hint?: string
  disabled?: boolean
}

export interface SelectProps<T extends string | number = string> {
  value: T
  options: readonly SelectOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  placeholder?: string
  size?: 'sm' | 'md'
  width?: number | string
  className?: string
  style?: CSSProperties
  'aria-label'?: string
}

/** Styled native select (keyboard and screen-reader friendly). Values keep their type (string | number). */
export function Select<T extends string | number = string>({
  value, options, onChange, disabled, placeholder, size = 'md', width, className, style, ...aria
}: SelectProps<T>) {
  const idx = options.findIndex((o) => o.value === value)
  return (
    <span className={cx('lc-select', size === 'sm' && 'lc-select--sm', className)} style={{ width, ...style }}>
      <select
        value={idx >= 0 ? String(idx) : ''}
        disabled={disabled}
        aria-label={aria['aria-label']}
        onChange={(e) => {
          const o = options[Number(e.target.value)]
          if (o) onChange(o.value)
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {idx < 0 && <option value="" disabled>{placeholder ?? ''}</option>}
        {options.map((o, i) => (
          <option key={`${String(o.value)}:${i}`} value={String(i)} disabled={o.disabled}>
            {o.hint ? `${o.label} — ${o.hint}` : o.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </span>
  )
}
