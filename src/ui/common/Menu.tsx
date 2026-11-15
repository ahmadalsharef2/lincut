import {
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Check, ChevronRight } from 'lucide-react'
import { cx, renderIcon, type IconLike } from './icon'
import { Popover, type Anchor } from './Popover'

export interface MenuItem {
  type?: 'item'
  id?: string
  label: ReactNode
  icon?: IconLike
  /** Right-aligned hint, e.g. "Ctrl+B". */
  shortcut?: string
  disabled?: boolean
  checked?: boolean
  danger?: boolean
  onSelect?: () => void
  /** Alias of onSelect. */
  onClick?: () => void
  submenu?: MenuEntry[]
  /** Alias of submenu. */
  items?: MenuEntry[]
}
export type MenuSeparator = { type: 'separator' } | { separator: true } | 'separator' | '-'
export type MenuHeader = { type: 'header'; label: ReactNode }
export type MenuEntry = MenuItem | MenuSeparator | MenuHeader | null | false | undefined

function isSeparator(e: MenuEntry): e is MenuSeparator {
  return e === 'separator' || e === '-' || (typeof e === 'object' && e !== null && ('separator' in e || e.type === 'separator'))
}
function isHeader(e: MenuEntry): e is MenuHeader {
  return typeof e === 'object' && e !== null && 'type' in e && e.type === 'header'
}
function asItem(e: MenuEntry): MenuItem | null {
  if (!e || isSeparator(e) || isHeader(e)) return null
  return e as MenuItem
}
const subOf = (it: MenuItem) => it.submenu ?? it.items

export interface MenuListProps {
  items: MenuEntry[]
  onClose: () => void
  autoFocus?: boolean
}

/** The item list used by Menu, ContextMenu and submenus. */
export function MenuList({ items, onClose, autoFocus = true }: MenuListProps) {
  const entries = items.filter((e) => e !== null && e !== false && e !== undefined)
  const [focus, setFocus] = useState(-1)
  const [openSub, setOpenSub] = useState<number | null>(null)
  const rowRefs = useRef<(HTMLDivElement | null)[]>([])
  const listRef = useRef<HTMLDivElement>(null)
  const hoverTimer = useRef<number | null>(null)

  useEffect(() => {
    if (autoFocus) listRef.current?.focus()
    return () => { if (hoverTimer.current) window.clearTimeout(hoverTimer.current) }
  }, [autoFocus])

  const selectable = (i: number) => {
    const it = asItem(entries[i])
    return !!it && !it.disabled
  }
  const move = (dir: 1 | -1) => {
    let i = focus
    for (let n = 0; n < entries.length; n++) {
      i = (i + dir + entries.length) % entries.length
      if (selectable(i)) {
        setFocus(i)
        return
      }
    }
  }
  const activate = (i: number) => {
    const it = asItem(entries[i])
    if (!it || it.disabled) return
    if (subOf(it)) {
      setOpenSub(i)
      return
    }
    onClose()
    // run after the menu has closed so actions that open dialogs get focus
    queueMicrotask(() => (it.onSelect ?? it.onClick)?.())
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (focus >= 0) activate(focus) }
    else if (e.key === 'ArrowRight') { const it = asItem(entries[focus]); if (it && subOf(it)) setOpenSub(focus) }
    else if (e.key === 'ArrowLeft' || e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  return (
    <div ref={listRef} className="lc-menu" role="menu" tabIndex={-1} onKeyDown={onKeyDown}>
      {entries.map((e, i) => {
        if (isSeparator(e)) return <div key={i} className="lc-menu__sep" role="separator" />
        if (isHeader(e)) return <div key={i} className="lc-menu__header">{e.label}</div>
        const it = e as MenuItem
        const sub = subOf(it)
        return (
          <div
            key={it.id ?? i}
            ref={(el) => { rowRefs.current[i] = el }}
            role="menuitem"
            aria-disabled={it.disabled || undefined}
            aria-haspopup={sub ? 'menu' : undefined}
            className={cx('lc-menu__item', focus === i && 'lc-menu__item--focus', it.disabled && 'lc-menu__item--disabled', it.danger && 'lc-menu__item--danger')}
            onMouseEnter={() => {
              setFocus(i)
              if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
              hoverTimer.current = window.setTimeout(() => setOpenSub(sub && !it.disabled ? i : null), sub ? 120 : 200)
            }}
            onClick={(ev) => {
              ev.stopPropagation()
              activate(i)
            }}
          >
            <span className="lc-menu__icon">{it.checked ? <Check size={14} /> : renderIcon(it.icon, 14)}</span>
            <span className="lc-menu__label">{it.label}</span>
            {it.shortcut && <span className="lc-menu__kbd">{it.shortcut}</span>}
            {sub && <ChevronRight size={14} style={{ color: 'var(--lc-text-3)' }} />}
            {sub && openSub === i && (
              <Popover open anchor={rowRefs.current[i]} placement="right-start" onClose={() => setOpenSub(null)}>
                <MenuList items={sub} onClose={onClose} />
              </Popover>
            )}
          </div>
        )
      })}
    </div>
  )
}

export interface MenuProps {
  items: MenuEntry[]
  /** The element that toggles the menu on click. `children` is accepted instead. */
  trigger?: ReactElement
  children?: ReactElement
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start'
  open?: boolean
  onOpenChange?: (open: boolean) => void
  minWidth?: number
}

/** Dropdown menu anchored to its trigger (Menu ▾, ⋯ buttons). Items: shortcut hints, separators, submenus. */
export function Menu({ items, trigger, children, placement = 'bottom-start', open: openProp, onOpenChange, minWidth }: MenuProps) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = (v: boolean) => {
    setOpenState(v)
    onOpenChange?.(v)
  }
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  const el = trigger ?? children
  if (!isValidElement(el)) return null
  const props = el.props as { onClick?: (e: ReactMouseEvent<HTMLElement>) => void }
  return (
    <>
      {cloneElement(el as ReactElement<{ onClick?: (e: ReactMouseEvent<HTMLElement>) => void; 'aria-expanded'?: boolean }>, {
        'aria-expanded': open,
        onClick: (e: ReactMouseEvent<HTMLElement>) => {
          props.onClick?.(e)
          setAnchorEl(e.currentTarget)
          setOpen(!open)
        },
      })}
      <Popover open={open} anchor={anchorEl} placement={placement} onClose={() => setOpen(false)} ignore={[anchorEl]} style={{ minWidth }}>
        <MenuList items={items} onClose={() => setOpen(false)} />
      </Popover>
    </>
  )
}

export interface ContextMenuProps {
  items: MenuEntry[] | (() => MenuEntry[])
  /** Controlled mode: show at x/y (or `position`) while `open`. */
  open?: boolean
  x?: number
  y?: number
  position?: { x: number; y: number } | null
  onClose?: () => void
  /** Wrapper mode: right-clicking the child opens the menu at the pointer. */
  children?: ReactElement
}

/** Right-click menu. Controlled (`open x y onClose`) or wrapper (`<ContextMenu items><div/></ContextMenu>`). */
export function ContextMenu({ items, open, x, y, position, onClose, children }: ContextMenuProps) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const list = () => (typeof items === 'function' ? items() : items)

  if (children && isValidElement(children)) {
    const props = children.props as { onContextMenu?: (e: ReactMouseEvent<HTMLElement>) => void }
    return (
      <>
        {cloneElement(children as ReactElement<{ onContextMenu?: (e: ReactMouseEvent<HTMLElement>) => void }>, {
          onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
            props.onContextMenu?.(e)
            if (e.defaultPrevented) return
            e.preventDefault()
            setAt({ x: e.clientX, y: e.clientY })
          },
        })}
        {at && (
          <Popover open anchor={at} onClose={() => { setAt(null); onClose?.() }}>
            <MenuList items={list()} onClose={() => { setAt(null); onClose?.() }} />
          </Popover>
        )}
      </>
    )
  }

  const p = position ?? (x !== undefined && y !== undefined ? { x, y } : null)
  const isOpen = open ?? p !== null
  if (!isOpen || !p) return null
  return (
    <Popover open anchor={p} onClose={() => onClose?.()}>
      <MenuList items={list()} onClose={() => onClose?.()} />
    </Popover>
  )
}

/* ───────── imperative API: openContextMenu(event, items) ───────── */

let ctxRoot: Root | null = null
function ensureRoot(): Root {
  if (!ctxRoot) {
    const host = document.createElement('div')
    host.id = 'lc-context-menu-root'
    document.body.appendChild(host)
    ctxRoot = createRoot(host)
  }
  return ctxRoot
}

/** Open a context menu at the pointer (or a point) without mounting anything. */
export function openContextMenu(at: { clientX: number; clientY: number; preventDefault?: () => void } | { x: number; y: number }, items: MenuEntry[]): void {
  if ('preventDefault' in at && typeof at.preventDefault === 'function') at.preventDefault()
  const p: Anchor = 'clientX' in at ? { x: at.clientX, y: at.clientY } : { x: at.x, y: at.y }
  const root = ensureRoot()
  const close = () => root.render(null)
  root.render(
    <Popover key={Date.now()} open anchor={p} onClose={close}>
      <MenuList items={items} onClose={close} />
    </Popover>,
  )
}
export const showContextMenu = openContextMenu
export function closeContextMenu(): void {
  ctxRoot?.render(null)
}
