import { createElement, isValidElement, type ComponentType, type ReactNode } from 'react'

/** An icon given either as an element (`<Plus size={16}/>`) or a component (`Plus`, any lucide icon). */
export type IconLike = ReactNode | ComponentType<{ size?: number; strokeWidth?: number; className?: string }>

function isComponent(v: unknown): v is ComponentType<{ size?: number; strokeWidth?: number }> {
  if (typeof v === 'function') return true
  // forwardRef / memo components are objects carrying a $$typeof marker
  return typeof v === 'object' && v !== null && !isValidElement(v) && '$$typeof' in v
}

export function renderIcon(icon: IconLike | undefined, size = 16, strokeWidth = 1.75): ReactNode {
  if (icon == null || icon === false) return null
  if (isComponent(icon)) return createElement(icon, { size, strokeWidth })
  return icon as ReactNode
}

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}
