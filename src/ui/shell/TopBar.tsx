// M0 stub. Owner W7a: replace with the full TopBar (SPEC §13.2, UI-REFERENCE §3).
import { Minus, Square, Upload, X } from 'lucide-react'

export function TopBar({ onBackHome }: { onBackHome: () => void }) {
  return (
    <header style={{ height: 'var(--lc-topbar-h)', display: 'flex', alignItems: 'center', gap: 12, padding: '0 0 0 12px', WebkitAppRegion: 'drag' } as React.CSSProperties}>
      <button onClick={onBackHome} style={{ background: 'none', border: 0, fontWeight: 600, WebkitAppRegion: 'no-drag' } as React.CSSProperties}>LinCut</button>
      <div style={{ flex: 1, textAlign: 'center', color: 'var(--lc-text-2)' }}>Untitled project</div>
      <button style={{ WebkitAppRegion: 'no-drag', background: 'var(--lc-accent)', border: 0, borderRadius: 6, height: 28, padding: '0 14px', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 } as React.CSSProperties}><Upload size={14} />Export</button>
      <div style={{ display: 'flex', WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <button aria-label="Minimize" onClick={() => window.lincut.win.minimize()} style={{ width: 46, height: 36, background: 'none', border: 0 }}><Minus size={14} /></button>
        <button aria-label="Maximize" onClick={() => window.lincut.win.toggleMaximize()} style={{ width: 46, height: 36, background: 'none', border: 0 }}><Square size={12} /></button>
        <button aria-label="Close" onClick={() => window.lincut.win.close()} style={{ width: 46, height: 36, background: 'none', border: 0 }}><X size={14} /></button>
      </div>
    </header>
  )
}
