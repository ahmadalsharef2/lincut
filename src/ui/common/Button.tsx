import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { cx, renderIcon, type IconLike } from './icon'
import { Tooltip } from './Tooltip'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Leading icon: an element or a lucide component. */
  icon?: IconLike
  /** Trailing icon. */
  iconRight?: IconLike
  block?: boolean
  tooltip?: ReactNode
  shortcut?: string
  children?: ReactNode
  ref?: Ref<HTMLButtonElement>
}

/** 28 px button (SPEC §13.4): primary = accent, secondary = elevated, danger = red text on elevated. */
export function Button({ variant = 'secondary', size = 'md', icon, iconRight, block, tooltip, shortcut, className, children, type = 'button', ref, ...rest }: ButtonProps) {
  const iconSize = size === 'sm' ? 14 : 16
  const btn = (
    <button
      ref={ref}
      type={type}
      className={cx('lc-btn', `lc-btn--${variant}`, size !== 'md' && `lc-btn--${size}`, block && 'lc-btn--block', className)}
      {...rest}
    >
      {renderIcon(icon, iconSize)}
      {children}
      {renderIcon(iconRight, iconSize)}
    </button>
  )
  return tooltip ? <Tooltip content={tooltip} shortcut={shortcut}>{btn}</Tooltip> : btn
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconLike
  /** Accessible name; also the tooltip text unless `tooltip` is given. */
  label: string
  tooltip?: ReactNode | false
  shortcut?: string
  active?: boolean
  size?: 'xs' | 'sm' | 'md'
  iconSize?: number
  tooltipPlacement?: 'top' | 'bottom' | 'left' | 'right'
  children?: ReactNode
  ref?: Ref<HTMLButtonElement>
}

/** 28×28 icon button with tooltip "Name  Shortcut"; `active` = accent toggle state. */
export function IconButton({
  icon, label, tooltip, shortcut, active, size = 'md', iconSize, tooltipPlacement, className, type = 'button', children, ref, ...rest
}: IconButtonProps) {
  const px = iconSize ?? (size === 'xs' ? 12 : size === 'sm' ? 14 : 16)
  const btn = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      className={cx('lc-iconbtn', size !== 'md' && `lc-iconbtn--${size}`, active && 'lc-iconbtn--active', className)}
      {...rest}
    >
      {renderIcon(icon, px)}
      {children}
    </button>
  )
  if (tooltip === false) return btn
  return (
    <Tooltip content={tooltip ?? label} shortcut={shortcut} placement={tooltipPlacement}>
      {btn}
    </Tooltip>
  )
}
