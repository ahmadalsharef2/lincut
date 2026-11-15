import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export interface DropItem<T> {
  value: T
  label: string
  hint?: string
  checked?: boolean
  dividerBefore?: boolean
}

/** Small self-contained dropdown used by the player bars (opens upwards from the controls bar). */
export function DropMenu<T>(props: {
  trigger: ReactNode
  title?: string
  items: DropItem<T>[]
  onSelect: (v: T) => void
  direction?: 'up' | 'down'
  align?: 'left' | 'right'
  testId?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  return (
    <div className="lc-pmenu" ref={ref}>
      <button
        type="button"
        className={`lc-pbtn lc-pbtn--text${open ? ' is-open' : ''}`}
        title={props.title}
        data-testid={props.testId}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        {props.trigger}
      </button>
      {open && (
        <div
          className={`lc-pmenu__list lc-pmenu__list--${props.direction ?? 'up'} lc-pmenu__list--${props.align ?? 'right'}`}
          role="menu"
        >
          {props.items.map((it, i) => (
            <div key={i}>
              {it.dividerBefore && <div className="lc-pmenu__sep" />}
              <button
                type="button"
                role="menuitem"
                className="lc-pmenu__item"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpen(false)
                  props.onSelect(it.value)
                }}
              >
                <span className="lc-pmenu__check">{it.checked ? <Check size={14} strokeWidth={2} /> : null}</span>
                <span className="lc-pmenu__label">{it.label}</span>
                {it.hint && <span className="lc-pmenu__hint">{it.hint}</span>}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
