// Small inspector-local primitives (layout chrome, tiles, colour/select fields).
// Numeric property rows use the common PropertyRow (see rows.tsx).
import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import type { HexColor } from '../../../shared/model/types'

export interface TabDef {
  id: string
  label: string
}

/** 36 px header tab row with an accent underline. */
export function HeaderTabs({ tabs, active, onChange }: { tabs: TabDef[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="lci-tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === active}
          className={'lci-tab' + (t.id === active ? ' is-active' : '')}
          onClick={() => onChange(t.id)}
          data-testid={`inspector-tab-${t.id}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** 30 px sub-tab pills. */
export function Pills({ tabs, active, onChange }: { tabs: TabDef[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="lci-pills" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === active}
          className={'lci-pill' + (t.id === active ? ' is-active' : '')}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

export interface SectionProps {
  title: string
  /** When defined, an enable checkbox is shown left of the title. */
  enabled?: boolean
  onEnabledChange?: (on: boolean) => void
  onReset?: () => void
  right?: ReactNode
  defaultOpen?: boolean
  children?: ReactNode
  testId?: string
}

/** Section with `☑ Title ▾` on the left and ↺ reset on the right (UI-REFERENCE §6). */
export function Section({ title, enabled, onEnabledChange, onReset, right, defaultOpen = true, children, testId }: SectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  const body = enabled === undefined || enabled
  return (
    <section className="lci-section" data-testid={testId}>
      <header className="lci-section__head">
        {enabled !== undefined && (
          <input
            type="checkbox"
            className="lci-check"
            checked={enabled}
            onChange={(e) => onEnabledChange?.(e.target.checked)}
            aria-label={`Enable ${title}`}
          />
        )}
        <button type="button" className="lci-section__title" onClick={() => setOpen((o) => !o)}>
          {title}
          {open ? <ChevronDown size={14} strokeWidth={1.75} /> : <ChevronRight size={14} strokeWidth={1.75} />}
        </button>
        <span className="lci-grow" />
        {right}
        {onReset && (
          <button type="button" className="lci-icon-btn" title="Reset" onClick={onReset} aria-label={`Reset ${title}`}>
            <RotateCcw size={13} strokeWidth={1.75} />
          </button>
        )}
      </header>
      {open && body && children !== undefined && <div className="lci-section__body">{children}</div>}
    </section>
  )
}

/** A labelled row holding any control (non-numeric properties). */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="lci-field">
      <span className="lci-field__label">{label}</span>
      <div className="lci-field__control">{children}</div>
    </div>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={'lci-switch' + (checked ? ' is-on' : '')}
      onClick={() => onChange(!checked)}
    >
      <span className="lci-switch__knob" />
    </button>
  )
}

export interface SegItem<T extends string> {
  id: T
  label: ReactNode
  title?: string
}

export function Segmented<T extends string>({ items, value, onChange }: { items: SegItem<T>[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="lci-seg">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          title={it.title}
          className={'lci-seg__btn' + (it.id === value ? ' is-active' : '')}
          onClick={() => onChange(it.id)}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function ToggleButton({ active, onClick, title, children }: { active?: boolean; onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} aria-pressed={!!active} className={'lci-tbtn' + (active ? ' is-active' : '')} onClick={onClick}>
      {children}
    </button>
  )
}

export interface TileItem {
  id: string
  label: string
  glyph?: ReactNode
  swatch?: string
}

/** Grid of selectable preset tiles (filters, transitions, animations, mask shapes). */
export function TileGrid({ items, value, onPick, small, testId }: { items: TileItem[]; value: string | null; onPick: (id: string) => void; small?: boolean; testId?: string }) {
  return (
    <div className={'lci-tiles' + (small ? ' lci-tiles--small' : '')} data-testid={testId}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          className={'lci-tile' + (it.id === value ? ' is-active' : '')}
          onClick={() => onPick(it.id)}
          title={it.label}
          data-id={it.id}
        >
          <span className="lci-tile__thumb" style={it.swatch ? { background: it.swatch } : undefined}>
            {it.glyph}
          </span>
          <span className="lci-tile__label">{it.label}</span>
        </button>
      ))}
    </div>
  )
}

const HEX_RE = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i

export function splitHex(c: HexColor): { rgb: string; alpha: number } {
  const m = HEX_RE.exec(c.trim())
  if (!m) return { rgb: '#000000', alpha: 1 }
  return { rgb: `#${m[1].toLowerCase()}`, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 }
}

export function joinHex(rgb: string, alpha: number): HexColor {
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
  return a >= 255 ? rgb : `${rgb}${a.toString(16).padStart(2, '0')}`
}

/** Colour swatch (native picker) + hex input. Alpha (if any) is preserved. */
export function ColorInput({ value, onChange, onCommit }: { value: HexColor; onChange: (c: HexColor) => void; onCommit?: () => void }) {
  const { rgb, alpha } = splitHex(value)
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="lci-color">
      <input
        type="color"
        className="lci-color__swatch"
        value={rgb}
        onChange={(e) => onChange(joinHex(e.target.value, alpha))}
        onBlur={() => onCommit?.()}
      />
      <input
        type="text"
        className="lci-input lci-color__hex"
        value={draft ?? rgb.toUpperCase()}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) {
            const m = HEX_RE.exec(draft.trim())
            if (m) onChange(joinHex(`#${m[1].toLowerCase()}`, alpha))
            setDraft(null)
            onCommit?.()
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
    </div>
  )
}

export interface SelectOption<T extends string | number> {
  value: T
  label: string
}

export function SelectInput<T extends string | number>({ value, options, onChange, testId }: { value: T; options: SelectOption<T>[]; onChange: (v: T) => void; testId?: string }) {
  return (
    <select
      className="lci-select"
      value={String(value)}
      data-testid={testId}
      onChange={(e) => {
        const opt = options.find((o) => String(o.value) === e.target.value)
        if (opt) onChange(opt.value)
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="lci-empty">{children}</div>
}
