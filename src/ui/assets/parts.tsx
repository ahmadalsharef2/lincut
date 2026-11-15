import type { CSSProperties, DragEvent, KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { Plus, Search, X } from 'lucide-react'
import { setDragPayload, type DndType } from './actions'

export interface SubNavItem {
  id: string
  label: string
  count?: number
}

export function SubNav({ items, active, onSelect }: { items: SubNavItem[]; active: string; onSelect: (id: string) => void }) {
  return (
    <nav className="lc-assets__subnav" aria-label="Categories">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          className="lc-ap-subnav__item"
          aria-current={it.id === active ? 'true' : undefined}
          onClick={() => onSelect(it.id)}
          title={it.label}
        >
          {it.label}
        </button>
      ))}
    </nav>
  )
}

export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="lc-ap-search">
      <Search size={13} strokeWidth={1.75} aria-hidden />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation()
            onChange('')
          }
        }}
      />
      {value && (
        <button type="button" className="lc-ap-search__clear" aria-label="Clear search" onClick={() => onChange('')}>
          <X size={12} />
        </button>
      )}
    </label>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="lc-ap-chip" aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  )
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="lc-assets__section">
      {title && <h3 className="lc-assets__section-title">{title}</h3>}
      {children}
    </section>
  )
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return <div className="lc-assets__empty-hint">{children}</div>
}

export interface CardProps {
  label: string
  title?: string
  /** Contents of the 104×58 thumbnail box. */
  thumb?: ReactNode
  thumbClassName?: string
  thumbStyle?: CSSProperties
  /** Card activation (click / Enter). Defaults to onAdd. */
  onActivate?: () => void
  onAdd: () => void
  addLabel?: string
  drag?: { type: DndType; payload: object }
  overlays?: ReactNode
  selected?: boolean
  testId?: string
  onThumbMouseMove?: (e: MouseEvent<HTMLDivElement>) => void
  onThumbMouseLeave?: () => void
  onDoubleClick?: () => void
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void
}

/** A 104 px catalog/media card: thumbnail, hover "+" button, label; draggable onto the timeline. */
export function Card(props: CardProps) {
  const activate = props.onActivate ?? props.onAdd
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      activate()
    }
  }
  const onDragStart = (e: DragEvent<HTMLDivElement>) => {
    if (props.drag) setDragPayload(e, props.drag.type, props.drag.payload)
  }
  return (
    <div
      className={`lc-ap-card${props.selected ? ' lc-ap-card--selected' : ''}`}
      role="button"
      tabIndex={0}
      title={props.title ?? props.label}
      aria-label={props.label}
      data-testid={props.testId}
      draggable={!!props.drag}
      onDragStart={onDragStart}
      onClick={(e) => {
        // The second click of a double-click must not add the item twice.
        if (e.detail <= 1) activate()
      }}
      onDoubleClick={props.onDoubleClick}
      onContextMenu={props.onContextMenu}
      onKeyDown={onKeyDown}
    >
      <div
        className={`lc-ap-card__thumb${props.thumbClassName ? ` ${props.thumbClassName}` : ''}`}
        style={props.thumbStyle}
        onMouseMove={props.onThumbMouseMove}
        onMouseLeave={props.onThumbMouseLeave}
      >
        {props.thumb}
        {props.overlays}
        <button
          type="button"
          className="lc-ap-card__add"
          aria-label={props.addLabel ?? `Add ${props.label}`}
          title={props.addLabel ?? 'Add at playhead'}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation()
            if (e.detail <= 1) props.onAdd()
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Plus size={14} strokeWidth={2.25} />
        </button>
      </div>
      <div className="lc-ap-card__label">{props.label}</div>
    </div>
  )
}

/** Shared tab skeleton: sub-nav column + content column (toolbar + scroll area). */
export function TabLayout({ subNav, toolbar, children, testId }: { subNav?: ReactNode; toolbar?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <div className="lc-assets__tabbody" data-testid={testId}>
      {subNav}
      <div className="lc-assets__content">
        {toolbar && <div className="lc-assets__toolbar">{toolbar}</div>}
        <div className="lc-assets__scroll">{children}</div>
      </div>
    </div>
  )
}
