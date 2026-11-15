import { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import './shell.css'

/** Frameless-window controls (46×36 each); close turns red on hover. */
export function WindowControls({ onClose }: { onClose?: () => void }) {
  const [max, setMax] = useState(false)
  useEffect(() => {
    let alive = true
    window.lincut.win.isMaximized().then((m) => alive && setMax(m)).catch(() => {})
    const off = window.lincut.win.onMaximizedChange(setMax)
    return () => {
      alive = false
      off()
    }
  }, [])
  return (
    <div className="lc-winctl">
      <button type="button" className="lc-winctl__btn" aria-label="Minimize" title="Minimize" onClick={() => window.lincut.win.minimize()}>
        <Minus size={14} />
      </button>
      <button type="button" className="lc-winctl__btn" aria-label={max ? 'Restore' : 'Maximize'} title={max ? 'Restore' : 'Maximize'} onClick={() => window.lincut.win.toggleMaximize()}>
        {max ? <Copy size={12} style={{ transform: 'scaleX(-1)' }} /> : <Square size={12} />}
      </button>
      <button
        type="button"
        className="lc-winctl__btn lc-winctl__btn--close"
        aria-label="Close"
        title="Close"
        onClick={() => (onClose ? onClose() : window.lincut.win.close())}
      >
        <X size={15} />
      </button>
    </div>
  )
}

/** LinCut mark: a violet rounded tile with two offset "cut" bars. */
export function LogoGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <defs>
        <linearGradient id="lc-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9a8cff" />
          <stop offset="1" stopColor="#6656f0" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="18" height="18" rx="5" fill="url(#lc-logo-g)" />
      <path d="M6 5.5v9h4.5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.5 5.5l2 2.5-2 2.5" fill="none" stroke="#22d3b8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Brand() {
  return (
    <div className="lc-brand">
      <LogoGlyph />
      <span className="lc-brand__name">LinCut</span>
    </div>
  )
}
