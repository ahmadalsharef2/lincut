import { useState, type ReactNode } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { cx } from './icon'
import { Checkbox } from './Toggle'
import { KeyframeButton, type KeyframeState } from './KeyframeButton'

export interface SectionProps {
  title: ReactNode
  children?: ReactNode
  /** Collapsible header (default true). */
  collapsible?: boolean
  defaultOpen?: boolean
  /** Controlled open state. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Shows an enable checkbox left of the title when defined. */
  enabled?: boolean
  onEnabledChange?: (enabled: boolean) => void
  /** Section-wide keyframe toggle (◇) when the whole section keys together. */
  keyframe?: { state: KeyframeState; onToggle: () => void; onPrev?: () => void; onNext?: () => void }
  onReset?: () => void
  /** Extra header controls (right side). */
  actions?: ReactNode
  className?: string
}

/** 32 px section header: [☑] Title ▾ … [actions] [◇] [↺] (SPEC §13.2, UI-REFERENCE §6). */
export function Section({
  title, children, collapsible = true, defaultOpen = true, open: openProp, onOpenChange, enabled, onEnabledChange, keyframe, onReset, actions, className,
}: SectionProps) {
  const [openState, setOpenState] = useState(defaultOpen)
  const open = openProp ?? openState
  const toggle = () => {
    if (!collapsible) return
    setOpenState(!open)
    onOpenChange?.(!open)
  }
  return (
    <section className={cx('lc-section', enabled === false && 'lc-section--disabled', className)}>
      <div className="lc-section__header">
        {enabled !== undefined && <Checkbox checked={enabled} onChange={(v) => onEnabledChange?.(v)} aria-label={typeof title === 'string' ? `Enable ${title}` : 'Enable'} />}
        <button
          type="button"
          className={cx('lc-section__title', !open && 'lc-section__title--closed')}
          onClick={toggle}
          aria-expanded={collapsible ? open : undefined}
          style={collapsible ? undefined : { cursor: 'default' }}
        >
          <span>{title}</span>
          {collapsible && <ChevronDown size={14} />}
        </button>
        {actions}
        {keyframe && <KeyframeButton {...keyframe} />}
        {onReset && (
          <button type="button" className="lc-kf__btn lc-reset-btn" aria-label="Reset section" title="Reset" onClick={onReset}>
            <RotateCcw size={12} />
          </button>
        )}
      </div>
      {open && <div className="lc-section__body">{children}</div>}
    </section>
  )
}
