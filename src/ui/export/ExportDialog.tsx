// Export dialog (SPEC §9.3, §13.4; docs/UI-REFERENCE.md §9): settings form → progress → done / error.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clapperboard, Folder, ImageOff, X } from 'lucide-react'
import type { Capabilities, ExportProgress as Progress, ExportRequest } from '../../../shared/ipc'
import type { Project, Rational } from '../../../shared/model/types'
import { FPS_PRESETS, TPS } from '../../../shared/time'
import { encoderChain, encoderLabel, estimateBytes, exportSize, recommendedKbps } from '../../../shared/ffmpeg-args/export'
import { useProjectStore } from '../../store/project'
import { previewEngine } from '../../engine'
import { dialogs } from '../../testing/hooks'
import { cancelExport, isTerminal, latestProgress, startExport, subscribeExport } from './export-jobs'
import { ExportDone, ExportFailed, ExportRunning, formatClock } from './ExportProgress'
import './export-dialog.css'

type Resolution = ExportRequest['resolution']
type BitrateMode = 'lower' | 'recommended' | 'higher' | 'custom'

interface Form {
  name: string
  dir: string
  resolution: Resolution
  bitrateMode: BitrateMode
  kbps: number
  rc: 'vbr' | 'cbr'
  codec: ExportRequest['codec']
  container: ExportRequest['container']
  fpsKey: string
  encoder: ExportRequest['encoder']
  audio: boolean
  audioKbps: ExportRequest['audio']['kbps']
}

const RESOLUTIONS: { v: Resolution; label: string }[] = [
  { v: 480, label: '480p' }, { v: 720, label: '720p' }, { v: 1080, label: '1080p' }, { v: 1440, label: '2K' }, { v: 2160, label: '4K' },
]
const fpsKey = (f: Rational) => `${f.num}/${f.den}`
const fpsLabel = (f: Rational) => {
  const v = f.num / f.den
  return `${Number.isInteger(v) ? v : v.toFixed(3).replace(/0+$/, '')} fps`
}
const parseFps = (k: string): Rational => {
  const [num, den] = k.split('/').map(Number)
  return num > 0 && den > 0 ? { num, den } : { num: 30, den: 1 }
}

const sanitizeName = (s: string) => s.replace(/[\/\\:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 120) || 'LinCut export'
const joinPath = (dir: string, file: string) => `${dir.replace(/\/+$/, '')}/${file}`

function projectEnd(p: Project): number {
  let end = 0
  for (const c of Object.values(p.clips)) end = Math.max(end, c.start + c.duration)
  return end
}

function formatMB(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/** Home directory guessed from the app's XDG data path (e.g. /home/u/.local/share/lincut). */
function guessHome(dataPath: string): string | null {
  const m = /^(\/home\/[^/]+|\/root)(\/|$)/.exec(dataPath)
  if (m) return m[1]
  const i = dataPath.indexOf('/.')
  return i > 0 ? dataPath.slice(0, i) : null
}

function CoverPreview({ project }: { project: Project }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    const aspect = project.canvas.width / project.canvas.height
    const size = aspect >= 1 ? { width: 520, height: Math.round(520 / aspect) } : { width: Math.round(520 * aspect), height: 520 }
    const t = project.cover?.kind === 'frame' ? project.cover.time : 0
    previewEngine
      .renderStill(t, size)
      .then((still) => {
        const c = ref.current
        if (!alive || !c) return
        c.width = still.width
        c.height = still.height
        const ctx = c.getContext('2d')
        if (!ctx) return
        const img = new ImageData(still.width, still.height)
        img.data.set(still.rgba.subarray(0, img.data.length))
        ctx.putImageData(img, 0, 0)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [project])
  return (
    <div className="lc-exp-cover">
      {failed ? <ImageOff size={28} /> : <canvas ref={ref} />}
    </div>
  )
}

export function ExportDialog(props: { open: boolean; onClose: () => void }) {
  if (!props.open) return null
  return createPortal(<ExportDialogBody onClose={props.onClose} />, document.body)
}

function ExportDialogBody({ onClose }: { onClose: () => void }) {
  const project = useProjectStore((s) => s.project)
  const [form, setForm] = useState<Form>(() => ({
    name: project?.name || 'LinCut export',
    dir: '',
    resolution: 1080,
    bitrateMode: 'recommended',
    kbps: 0,
    rc: 'vbr',
    codec: 'h264',
    container: 'mp4',
    fpsKey: fpsKey(project?.canvas.fps ?? { num: 30, den: 1 }),
    encoder: 'auto',
    audio: true,
    audioKbps: 192,
  }))
  const [caps, setCaps] = useState<Capabilities | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const startingRef = useRef(false)
  const [starting, setStarting] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    let alive = true
    window.lincut.app.capabilities().then((c) => alive && setCaps(c)).catch(() => {})
    Promise.all([window.lincut.app.getSettings().catch(() => null), window.lincut.app.info().catch(() => null)]).then(([s, info]) => {
      if (!alive) return
      const home = info ? guessHome(info.paths.data) : null
      const dir = s?.lastExportDir || (home ? `${home}/Videos` : info?.paths.projects || '')
      const pref = s?.encoderPreference
      setForm((f) => ({ ...f, dir: f.dir || dir, encoder: pref ?? f.encoder }))
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!jobId) return
    const initial = latestProgress(jobId)
    if (initial) setProgress(initial)
    return subscribeExport((p) => {
      if (p.jobId !== jobId) return
      setProgress(p)
      if (isTerminal(p)) setCancelling(false)
    })
  }, [jobId])

  const fps = parseFps(form.fpsKey)
  const size = project ? exportSize(project.canvas, form.resolution) : { width: 0, height: 0 }
  const durationSec = project ? projectEnd(project) / TPS : 0
  const kbps = form.kbps || recommendedKbps(form.codec, size.width, size.height, fps)
  const bitrate: ExportRequest['bitrate'] = form.bitrateMode === 'custom' ? { mode: 'custom', kbps, rc: form.rc } : { mode: form.bitrateMode }
  const bytes = estimateBytes({ codec: form.codec, bitrate, width: size.width, height: size.height, fps, durationSec, audioKbps: form.audio ? form.audioKbps : null })
  const detected = useMemo(() => encoderLabel(encoderChain(form.codec, form.encoder, caps?.encoders)[0] ?? null), [form.codec, form.encoder, caps])
  const fpsOptions = useMemo(() => {
    const list = [...FPS_PRESETS]
    if (project && !list.some((f) => fpsKey(f) === fpsKey(project.canvas.fps))) list.push(project.canvas.fps)
    return list
  }, [project])

  const running = !!jobId && (!progress || !isTerminal(progress))
  const phase: 'form' | 'running' | 'done' | 'error' =
    !jobId ? 'form' : running ? 'running' : progress?.phase === 'done' ? 'done' : progress?.phase === 'error' ? 'error' : 'form'
  const outputPath = form.dir ? joinPath(form.dir, `${sanitizeName(form.name)}.${form.container}`) : ''
  const empty = durationSec <= 0

  const start = async (override?: Partial<ExportRequest>) => {
    if (!project || !outputPath || startingRef.current) return
    startingRef.current = true
    setStarting(true)
    setStartError(null)
    setProgress(null)
    const req: ExportRequest = {
      project, outputPath, container: form.container, codec: form.codec, encoder: form.encoder,
      resolution: form.resolution, fps, bitrate, audio: { enabled: form.audio, kbps: form.audioKbps }, range: null, ...override,
    }
    try {
      const { jobId: id } = await startExport(req)
      setJobId(id)
      void window.lincut.app.setSettings({ lastExportDir: form.dir }).catch(() => {})
    } catch (e) {
      setJobId(null)
      setStartError(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      startingRef.current = false
      setStarting(false)
    }
  }

  const cancel = () => {
    if (!jobId) return
    setCancelling(true)
    void cancelExport(jobId).catch(() => setCancelling(false))
  }

  const chooseDir = async () => {
    const dir = await dialogs.chooseDirectory(form.dir || undefined).catch(() => null)
    if (dir) set('dir', dir)
  }

  const close = () => {
    if (running) return
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  return (
    <div className="lc-exp-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="lc-exp" role="dialog" aria-modal="true" aria-label="Export" data-testid="export-dialog" onKeyDown={(e) => e.stopPropagation()}>
        <div className="lc-exp-head">
          <div className="lc-exp-title">Export</div>
          <button className="lc-exp-x" aria-label="Close" onClick={close} disabled={running}><X size={16} /></button>
        </div>
        <div className="lc-exp-body">
          <div className="lc-exp-left">
            {project ? <CoverPreview project={project} /> : <div className="lc-exp-cover" />}
            <div className="lc-exp-summary">
              <Clapperboard size={14} />
              Duration {formatClock(durationSec)} · ≈ {formatMB(bytes)}
            </div>
            <div className="lc-exp-hint">{size.width}×{size.height} · {fpsLabel(fps)} · Rec. 709 SDR</div>
          </div>
          <div className="lc-exp-right">
            {phase === 'running' && <ExportRunning progress={progress} onCancel={cancel} cancelling={cancelling} />}
            {phase === 'done' && progress && <ExportDone progress={progress} onClose={onClose} />}
            {phase === 'error' && progress && (
              <ExportFailed
                progress={progress}
                onRetrySoftware={() => {
                  set('encoder', 'software')
                  void start({ encoder: 'software' })
                }}
                onBack={() => {
                  setJobId(null)
                  setProgress(null)
                }}
              />
            )}
            {phase === 'form' && (
              <>
                <div className="lc-exp-row">
                  <div className="lc-exp-label">Name</div>
                  <div className="lc-exp-field">
                    <input className="lc-exp-input" value={form.name} onChange={(e) => set('name', e.target.value)} data-testid="export-name" />
                  </div>
                </div>
                <div className="lc-exp-row">
                  <div className="lc-exp-label">Export to</div>
                  <div className="lc-exp-field">
                    <input className="lc-exp-input" value={form.dir} onChange={(e) => set('dir', e.target.value)} placeholder="Choose a folder" data-testid="export-dir" />
                    <button className="lc-exp-btn icon" aria-label="Choose folder" onClick={chooseDir}><Folder size={14} /></button>
                  </div>
                </div>
                {outputPath && (
                  <div className="lc-exp-row" style={{ minHeight: 18 }}>
                    <div className="lc-exp-label" />
                    <div className="lc-exp-field"><span className="lc-exp-hint" title={outputPath} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{outputPath}</span></div>
                  </div>
                )}

                <div className="lc-exp-section">
                  <div className="lc-exp-section-title">Video</div>
                  <div className="lc-exp-row">
                    <div className="lc-exp-label">Resolution</div>
                    <div className="lc-exp-field">
                      <select className="lc-exp-select" value={form.resolution} onChange={(e) => set('resolution', Number(e.target.value) as Resolution)}>
                        {RESOLUTIONS.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="lc-exp-row">
                    <div className="lc-exp-label">Bit rate</div>
                    <div className="lc-exp-field">
                      <select className="lc-exp-select" value={form.bitrateMode} onChange={(e) => set('bitrateMode', e.target.value as BitrateMode)}>
                        <option value="lower">Lower</option>
                        <option value="recommended">Recommended</option>
                        <option value="higher">Higher</option>
                        <option value="custom">Custom</option>
                      </select>
                    </div>
                  </div>
                  {form.bitrateMode === 'custom' && (
                    <div className="lc-exp-row">
                      <div className="lc-exp-label" />
                      <div className="lc-exp-field">
                        <input
                          className="lc-exp-input small" type="number" min={500} max={200000} step={500} value={kbps}
                          onChange={(e) => set('kbps', Math.max(0, Math.round(Number(e.target.value) || 0)))}
                        />
                        <span className="lc-exp-hint">kbps</span>
                        <label className="lc-exp-radio"><input type="radio" checked={form.rc === 'vbr'} onChange={() => set('rc', 'vbr')} />VBR</label>
                        <label className="lc-exp-radio"><input type="radio" checked={form.rc === 'cbr'} onChange={() => set('rc', 'cbr')} />CBR</label>
                      </div>
                    </div>
                  )}
                  <div className="lc-exp-row">
                    <div className="lc-exp-label">Codec</div>
                    <div className="lc-exp-field">
                      <select className="lc-exp-select" value={form.codec} onChange={(e) => set('codec', e.target.value as Form['codec'])}>
                        <option value="h264">H.264</option>
                        <option value="hevc">HEVC</option>
                      </select>
                    </div>
                  </div>
                  <div className="lc-exp-row">
                    <div className="lc-exp-label">Format</div>
                    <div className="lc-exp-field">
                      <select className="lc-exp-select" value={form.container} onChange={(e) => set('container', e.target.value as Form['container'])}>
                        <option value="mp4">MP4</option>
                        <option value="mov">MOV</option>
                      </select>
                    </div>
                  </div>
                  <div className="lc-exp-row">
                    <div className="lc-exp-label">Frame rate</div>
                    <div className="lc-exp-field">
                      <select className="lc-exp-select" value={form.fpsKey} onChange={(e) => set('fpsKey', e.target.value)}>
                        {fpsOptions.map((f) => <option key={fpsKey(f)} value={fpsKey(f)}>{fpsLabel(f)}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="lc-exp-row">
                    <div className="lc-exp-label">Encoder</div>
                    <div className="lc-exp-field">
                      <select className="lc-exp-select" value={form.encoder} onChange={(e) => set('encoder', e.target.value as Form['encoder'])}>
                        <option value="auto">Auto</option>
                        <option value="hardware">Hardware</option>
                        <option value="software">Software</option>
                      </select>
                      <span className="lc-exp-hint" data-testid="export-encoder-detected">{detected}</span>
                    </div>
                  </div>
                </div>

                <div className="lc-exp-section">
                  <div className="lc-exp-section-title">
                    <button className={`lc-exp-toggle${form.audio ? ' on' : ''}`} role="switch" aria-checked={form.audio} aria-label="Export audio" onClick={() => set('audio', !form.audio)} />
                    Audio
                  </div>
                  {form.audio && (
                    <div className="lc-exp-row">
                      <div className="lc-exp-label">Bit rate</div>
                      <div className="lc-exp-field">
                        <select className="lc-exp-select" value={form.audioKbps} onChange={(e) => set('audioKbps', Number(e.target.value) as Form['audioKbps'])}>
                          {[128, 192, 256, 320].map((k) => <option key={k} value={k}>{k} kbps AAC</option>)}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
                {startError && <div className="lc-exp-error" style={{ marginTop: 12 }}>{startError}</div>}
                {empty && <div className="lc-exp-hint" style={{ marginTop: 12 }}>Add something to the timeline to export.</div>}
              </>
            )}
          </div>
        </div>
        <div className="lc-exp-foot">
          <div className="grow" data-testid="export-summary">
            <Clapperboard size={14} />
            Duration: {formatClock(durationSec)} | Size: about {formatMB(bytes)}
          </div>
          {phase === 'form' && (
            <>
              <button className="lc-exp-btn" onClick={close}>Cancel</button>
              <button className="lc-exp-btn primary" onClick={() => void start()} disabled={!project || !outputPath || empty || starting} data-testid="export-start">{starting ? 'Starting…' : 'Export'}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
