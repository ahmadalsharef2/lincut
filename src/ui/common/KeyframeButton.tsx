import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react'
import { cx } from './icon'

export type KeyframeState = 'none' | 'other' | 'here'

export interface KeyframeButtonProps {
  /** none = no keys (outlined grey) · other = keys elsewhere (outlined white) · here = key at playhead (filled accent). */
  state: KeyframeState
  onToggle: () => void
  onPrev?: () => void
  onNext?: () => void
  disabled?: boolean
  title?: string
}

/** ◇ keyframe toggle with ◀ ▶ jump arrows once keys exist (SPEC §13.2). */
export function KeyframeButton({ state, onToggle, onPrev, onNext, disabled, title }: KeyframeButtonProps) {
  const hasKeys = state !== 'none'
  const label = title ?? (state === 'here' ? 'Remove keyframe' : 'Add keyframe')
  return (
    <span className={cx('lc-kf', `lc-kf--${state}`)} data-kf-state={state}>
      {hasKeys && onPrev && (
        <button type="button" className="lc-kf__btn lc-kf__btn--arrow" aria-label="Previous keyframe" title="Previous keyframe" disabled={disabled} onClick={onPrev}>
          <ChevronLeft size={12} />
        </button>
      )}
      <button
        type="button"
        className="lc-kf__btn"
        aria-label={label}
        aria-pressed={state === 'here'}
        title={label}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        <Diamond className="lc-kf__diamond" size={12} strokeWidth={2} fill={state === 'here' ? 'currentColor' : 'none'} />
      </button>
      {hasKeys && onNext && (
        <button type="button" className="lc-kf__btn lc-kf__btn--arrow" aria-label="Next keyframe" title="Next keyframe" disabled={disabled} onClick={onNext}>
          <ChevronRight size={12} />
        </button>
      )}
    </span>
  )
}
