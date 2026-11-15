// Progress / done / error states of the export dialog (SPEC §13.4).
import { useState } from 'react'
import { AlertTriangle, CheckCircle2, FolderOpen, Play } from 'lucide-react'
import type { ExportProgress as Progress } from '../../../shared/ipc'
import { encoderLabel } from '../../../shared/ffmpeg-args/export'

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

const PHASE_LABEL: Record<Progress['phase'], string> = {
  preparing: 'Preparing…', audio: 'Mixing audio…', video: 'Exporting…', finalizing: 'Finalizing…',
  done: 'Exported', error: 'Export failed', cancelled: 'Cancelled',
}

export function ExportRunning({ progress, onCancel, cancelling }: { progress: Progress | null; onCancel: () => void; cancelling: boolean }) {
  const pct = Math.round((progress?.progress ?? 0) * 100)
  const parts = [`${PHASE_LABEL[progress?.phase ?? 'preparing']} ${pct}%`]
  if (progress?.phase === 'video' && progress.fps > 0) parts.push(`${Math.round(progress.fps)} fps`)
  if (progress?.etaSec != null && progress.phase === 'video') parts.push(`${formatClock(progress.etaSec)} left`)
  return (
    <div className="lc-exp-state" data-testid="export-progress">
      <h3>{cancelling ? 'Cancelling…' : 'Exporting'}</h3>
      <div className="lc-exp-bar"><div style={{ width: `${pct}%` }} /></div>
      <div className="lc-exp-stat">{parts.join(' · ')}</div>
      {progress && (
        <div className="lc-exp-hint">
          {progress.width}×{progress.height}
          {progress.encoder ? ` · ${encoderLabel(progress.encoder)} (${progress.encoder})` : ''}
          {progress.fellBackFrom ? ` · fell back from ${progress.fellBackFrom}` : ''}
          {progress.framesTotal ? ` · frame ${progress.framesDone}/${progress.framesTotal}` : ''}
        </div>
      )}
      <div>
        <button className="lc-exp-btn" onClick={onCancel} disabled={cancelling} data-testid="export-cancel">Cancel</button>
      </div>
    </div>
  )
}

export function ExportDone({ progress, onClose }: { progress: Progress; onClose: () => void }) {
  const show = () => void window.lincut.app.showItemInFolder(progress.outputPath).catch(() => {})
  return (
    <div className="lc-exp-state" data-testid="export-done">
      <h3><CheckCircle2 size={20} className="lc-exp-ok" />Exported</h3>
      <div className="lc-exp-path">{progress.outputPath}</div>
      <div className="lc-exp-hint">
        {progress.width}×{progress.height}
        {progress.encoder ? ` · ${encoderLabel(progress.encoder)}` : ''}
        {progress.fellBackFrom ? ` (fell back from ${progress.fellBackFrom})` : ''}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="lc-exp-btn primary" onClick={show}><FolderOpen size={14} />Open folder</button>
        <button className="lc-exp-btn" onClick={show} title="Shows the file in your file manager"><Play size={14} />Play</button>
        <button className="lc-exp-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

export function ExportFailed({ progress, onRetrySoftware, onBack }: { progress: Progress; onRetrySoftware: () => void; onBack: () => void }) {
  const [showLog, setShowLog] = useState(false)
  const err = progress.error
  return (
    <div className="lc-exp-state" data-testid="export-error">
      <h3><AlertTriangle size={20} color="var(--lc-danger)" />Export failed</h3>
      <div className="lc-exp-error">{err ? `${err.message}${err.code ? ` (${err.code})` : ''}` : 'Unknown error'}</div>
      {err?.log ? (
        <>
          <button className="lc-exp-link" onClick={() => setShowLog((v) => !v)}>{showLog ? 'Hide log' : 'Show log'}</button>
          {showLog && <pre className="lc-exp-log">{err.log}</pre>}
        </>
      ) : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="lc-exp-btn primary" onClick={onRetrySoftware}>Retry with software encoding</button>
        <button className="lc-exp-btn" onClick={onBack}>Back to settings</button>
      </div>
    </div>
  )
}
