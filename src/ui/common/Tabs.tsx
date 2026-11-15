import type { CSSProperties, ReactNode } from 'react'
import { cx, renderIcon, type IconLike } from './icon'

export interface TabItem<T extends string = string> {
  id: T
  label: ReactNode
  icon?: IconLike
  disabled?: boolean
  title?: string
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[]
  value: T | null
  onChange: (id: T) => void
  /** underline = inspector tabs (36 px), pill = sub-tabs (30 px), segmented = boxed control, icon = asset tab strip (56 px). */
  variant?: 'underline' | 'pill' | 'segmented' | 'icon'
  className?: string
  style?: CSSProperties
  'aria-label'?: string
}

export function Tabs<T extends string = string>({ items, value, onChange, variant = 'underline', className, style, ...aria }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={aria['aria-label']} className={cx('lc-tabs', `lc-tabs--${variant}`, className)} style={style}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          aria-selected={it.id === value}
          title={it.title}
          disabled={it.disabled}
          className={cx('lc-tab', it.id === value && 'lc-tab--active')}
          onClick={() => onChange(it.id)}
        >
          {renderIcon(it.icon, variant === 'icon' ? 18 : 14)}
          <span>{it.label}</span>
        </button>
      ))}
    </div>
  )
}
