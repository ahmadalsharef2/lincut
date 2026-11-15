import { useEffect, useState, type ReactNode } from 'react'
import { Check, ClipboardCopy, FolderOpen, RefreshCw, X } from 'lucide-react'
import type { AppInfo, Capabilities, EncoderId, Settings } from '../../../shared/ipc'
import { FPS_PRESETS } from '../../../shared/time'
import { Button, NumberField, Select, Slider, Spinner, Toggle, toast } from '../common'
import { ShortcutsList } from '../shell/ShortcutsDialog'
import { useUiStore, type SettingsTab } from '../../app/uiStore'
import { dialogs } from '../../testing/hooks'
import { applySettings } from '../../app/session'
import './settings.css'

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'defaults', label: 'Edit defaults' },
  { id: 'performance', label: 'Performance' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'about', label: 'About & Diagnostics' },
]
const ENCODERS: EncoderId[] = ['h264_nvenc', 'hevc_nvenc', 'h264_vaapi', 'hevc_vaapi', 'libx264', 'libx265']
const fpsLabel = (f: { num: number; den: number }) => (f.den === 1 ? `${f.num}` : (f.num / f.den).toFixed(3).replace(/0+$/, ''))

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="lc-set__row">
      <div className="lc-set__label">
        {label}
        {hint && <div className="lc-set__hint">{hint}</div>}
      </div>
      <div className="lc-set__ctl">{children}</div>
    </div>
  )
}

function glInfo(): { renderer: string; vendor: string; webgl2: boolean } {
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2')
    if (!gl) return { renderer: 'unavailable', vendor: '', webgl2: false }
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
    const v = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : String(gl.getParameter(gl.VENDOR))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return { renderer: r, vendor: v, webgl2: true }
  } catch {
    return { renderer: 'error', vendor: '', webgl2: false }
  }
}

async function webCodecsProbe(): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {}
  const VD = (globalThis as { VideoDecoder?: { isConfigSupported(c: { codec: string }): Promise<{ supported?: boolean }> } }).VideoDecoder
  for (const [name, codec] of [['H.264', 'avc1.640028'], ['HEVC', 'hvc1.1.6.L120.90'], ['VP9', 'vp09.00.10.08'], ['AV1', 'av01.0.08M.08']] as const) {
    try {
      out[name] = VD ? !!(await VD.isConfigSupported({ codec })).supported : false
    } catch {
      out[name] = false
    }
  }
  return out
}

function Diagnostics() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [caps, setCaps] = useState<Capabilities | null>(null)
  const [wc, setWc] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(false)
  const gl = useState(glInfo)[0]

  const load = async (refresh = false) => {
    setLoading(true)
    try {
      const [i, c, w] = await Promise.all([window.lincut.app.info(), window.lincut.app.capabilities(refresh), webCodecsProbe()])
      setInfo(i)
      setCaps(c)
      setWc(w)
    } catch (e) {
      toast(`Diagnostics failed: ${String((e as Error)?.message ?? e)}`, 'error')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])

  const report = () =>
    JSON.stringify({ app: info, capabilities: caps, webgl: gl, webcodecs: wc, userAgent: navigator.userAgent }, null, 2)

  const yes = (v: boolean) => (v ? <Check size={14} className="lc-set__ok" /> : <X size={14} className="lc-set__bad" />)
  return (
    <div className="lc-set__diag">
      <div className="lc-set__diag-actions">
        <Button size="sm" icon={RefreshCw} onClick={() => void load(true)} disabled={loading}>
          Re-test
        </Button>
        <Button
          size="sm"
          icon={ClipboardCopy}
          onClick={() => {
            void navigator.clipboard.writeText(report()).then(() => toast('Report copied', { kind: 'success', duration: 1500 }))
          }}
        >
          Copy report
        </Button>
        {loading && <Spinner size={14} />}
      </div>
      <table className="lc-set__table">
        <tbody>
          <tr><th>LinCut</th><td>{info?.version ?? '…'}</td></tr>
          <tr><th>Electron / Chrome / Node</th><td>{info ? `${info.electron} / ${info.chrome} / ${info.node}` : '…'}</td></tr>
          <tr><th>Platform</th><td>{info ? `${info.platform} · ${info.ozone}` : '…'}</td></tr>
          <tr><th>WebGL2 renderer</th><td>{gl.renderer}</td></tr>
          <tr><th>ffmpeg</th><td>{caps ? <>{yes(caps.ffmpeg.ok)} {caps.ffmpeg.version} <span className="lc-set__dim">{caps.ffmpeg.path}</span></> : '…'}</td></tr>
          <tr><th>ffprobe</th><td>{caps ? <>{yes(caps.ffprobe.ok)} <span className="lc-set__dim">{caps.ffprobe.path}</span></> : '…'}</td></tr>
          <tr><th>HW accels</th><td>{caps?.ffmpeg.hwaccels.join(', ') || '—'}</td></tr>
          <tr><th>CUDA decode</th><td>{caps ? yes(caps.cudaDecode) : '…'}</td></tr>
          <tr><th>VAAPI device</th><td>{caps?.vaapiDevice ?? '—'}</td></tr>
          <tr><th>GPU</th><td>{caps?.gpu.nvidiaSmi ?? '—'}</td></tr>
          <tr><th>Emoji font</th><td>{caps ? yes(caps.emojiFont) : '…'}</td></tr>
          <tr><th>WebCodecs decode</th><td>{Object.entries(wc).map(([k, v]) => <span key={k} className="lc-set__chip">{yes(v)} {k}</span>)}</td></tr>
          {ENCODERS.map((id) => (
            <tr key={id}>
              <th>Encoder {id}</th>
              <td>{caps ? <>{yes(!!caps.encoders[id]?.available)} <span className="lc-set__dim">{caps.encoders[id]?.reason ?? ''}</span></> : '…'}</td>
            </tr>
          ))}
          <tr><th>Data / cache</th><td className="lc-set__dim">{info ? `${info.paths.data} · ${info.paths.cache}` : '…'}</td></tr>
        </tbody>
      </table>
    </div>
  )
}

/** Settings (760×560, left tab list): General, Edit defaults, Performance, Shortcuts, About & Diagnostics. */
export function SettingsDialog() {
  const open = useUiStore((s) => s.settingsOpen)
  const tab = useUiStore((s) => s.settingsTab)
  const set = useUiStore((s) => s.set)
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    if (!open) return
    window.lincut.app.getSettings().then(setSettings).catch(() => setSettings(null))
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.lc-popover')) return
      const modals = document.querySelectorAll('.lc-modal')
      if (!modals[modals.length - 1]?.classList.contains('lc-set')) return
      e.stopPropagation()
      set({ settingsOpen: false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, set])

  const patch = async (p: Partial<Settings>) => {
    setSettings((s) => (s ? { ...s, ...p } : s))
    try {
      const next = await window.lincut.app.setSettings(p)
      setSettings(next)
      applySettings(next)
    } catch (e) {
      toast(`Could not save settings: ${String((e as Error)?.message ?? e)}`, 'error')
    }
  }

  if (!open) return null
  const s = settings
  return (
    <div className="lc-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && set({ settingsOpen: false })}>
      <div className="lc-modal lc-set" role="dialog" aria-modal="true" aria-label="Settings" onKeyDown={(e) => e.stopPropagation()} tabIndex={-1} data-testid="settings-dialog">
        <div className="lc-modal__header">
          <div className="lc-modal__title">Settings</div>
          <button type="button" className="lc-iconbtn" aria-label="Close" onClick={() => set({ settingsOpen: false })}>
            <X size={16} />
          </button>
        </div>
        <div className="lc-set__body">
          <nav className="lc-set__tabs">
            {TABS.map((t) => (
              <button key={t.id} type="button" className={`lc-set__tab${t.id === tab ? ' lc-set__tab--active' : ''}`} onClick={() => set({ settingsTab: t.id })}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="lc-set__content">
            {tab === 'about' ? (
              <Diagnostics />
            ) : tab === 'shortcuts' ? (
              <ShortcutsList />
            ) : !s ? (
              <Spinner />
            ) : tab === 'general' ? (
              <>
                <Row label="Projects folder">
                  <span className="lc-set__path" title={s.projectsDir}>{s.projectsDir}</span>
                  <Button size="sm" icon={FolderOpen} onClick={async () => {
                    const d = await dialogs.chooseDirectory(s.projectsDir)
                    if (d) void patch({ projectsDir: d })
                  }}>Change…</Button>
                </Row>
                <Row label="UI scale" hint="0.8 – 1.5">
                  <Slider value={s.uiScale} min={0.8} max={1.5} step={0.05} onChange={(v) => setSettings({ ...s, uiScale: v })} onCommit={(v) => void patch({ uiScale: v })} />
                  <span className="lc-set__val">{Math.round(s.uiScale * 100)}%</span>
                </Row>
                <Row label="ffmpeg path" hint="Empty = system ffmpeg">
                  <span className="lc-set__path">{s.ffmpegPath ?? 'system'}</span>
                </Row>
              </>
            ) : tab === 'defaults' ? (
              <>
                <Row label="Image duration"><NumberField value={s.defaultImageSec} min={0.1} max={600} step={0.1} unit="s" width={72} onChange={(v) => void patch({ defaultImageSec: v })} /></Row>
                <Row label="Text duration"><NumberField value={s.defaultTextSec} min={0.1} max={600} step={0.1} unit="s" width={72} onChange={(v) => void patch({ defaultTextSec: v })} /></Row>
                <Row label="Transition duration"><NumberField value={s.defaultTransitionSec} min={0.1} max={5} step={0.1} unit="s" width={72} onChange={(v) => void patch({ defaultTransitionSec: v })} /></Row>
                <Row label="Freeze frame duration"><NumberField value={s.defaultFreezeSec} min={0.1} max={60} step={0.1} unit="s" width={72} onChange={(v) => void patch({ defaultFreezeSec: v })} /></Row>
                <Row label="Default frame rate">
                  <Select
                    value={`${s.defaultFps.num}/${s.defaultFps.den}`}
                    width={140}
                    options={FPS_PRESETS.map((f) => ({ value: `${f.num}/${f.den}`, label: `${fpsLabel(f)} fps` }))}
                    onChange={(v) => {
                      const [num, den] = v.split('/').map(Number)
                      void patch({ defaultFps: { num, den } })
                    }}
                  />
                </Row>
              </>
            ) : (
              <>
                <Row label="Preview quality">
                  <Select value={s.previewQuality} width={140} options={[{ value: 'full', label: 'Full' }, { value: 'half', label: '½' }, { value: 'quarter', label: '¼' }]} onChange={(v) => void patch({ previewQuality: v })} />
                </Row>
                <Row label="GPU decoding for jobs" hint="-hwaccel cuda for transcode and export decode">
                  <Toggle checked={s.hwDecodeForJobs} onChange={(v) => void patch({ hwDecodeForJobs: v })} />
                </Row>
                <Row label="Encoder preference">
                  <Select value={s.encoderPreference} width={160} options={[{ value: 'auto', label: 'Auto' }, { value: 'hardware', label: 'Hardware' }, { value: 'software', label: 'Software' }]} onChange={(v) => void patch({ encoderPreference: v })} />
                </Row>
                <Row label="Display backend" hint="Restart required">
                  <Select value={s.displayBackend} width={160} options={[{ value: 'auto', label: 'Auto (Wayland)' }, { value: 'x11', label: 'X11' }]} onChange={(v) => void patch({ displayBackend: v })} />
                  <Button size="sm" variant="ghost" onClick={() => void window.lincut.app.relaunch()}>Restart now</Button>
                </Row>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
