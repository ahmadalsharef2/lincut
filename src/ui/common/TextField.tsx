import { type CSSProperties, type InputHTMLAttributes, type Ref } from 'react'
import { Search } from 'lucide-react'
import { cx } from './icon'

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string
  onChange: (value: string) => void
  /** Enter / blur. */
  onCommit?: (value: string) => void
  width?: number | string
  ref?: Ref<HTMLInputElement>
}

/** Single-line text input. Keys are stopped so editor shortcuts don't fire while typing. */
export function TextField({ value, onChange, onCommit, width, className, style, onKeyDown, onBlur, ref, ...rest }: TextFieldProps) {
  return (
    <input
      ref={ref}
      type="text"
      spellCheck={false}
      className={cx('lc-input', className)}
      style={{ width, ...style }}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') onCommit?.(e.currentTarget.value)
        onKeyDown?.(e)
      }}
      onBlur={(e) => {
        onCommit?.(e.currentTarget.value)
        onBlur?.(e)
      }}
      {...rest}
    />
  )
}

export interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  width?: number | string
  className?: string
  style?: CSSProperties
  autoFocus?: boolean
}

export function SearchField({ value, onChange, placeholder = 'Search…', width, className, style, autoFocus }: SearchFieldProps) {
  return (
    <span className={cx('lc-search', className)} style={{ width, ...style }}>
      <Search size={14} />
      <input
        type="search"
        className="lc-input"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onChange('')
        }}
      />
    </span>
  )
}
