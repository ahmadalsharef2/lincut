import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Pipette } from 'lucide-react'
import { cx } from './icon'
import { Popover } from './Popover'

export interface ColorFieldProps {
  /** '#RRGGBB' or '#RRGGBBAA'. */
  value: string
  /** Fires while dragging inside the picker. */
  onChange: (hex: string) => void
  /** Fires when a pick is finished (pointer up, hex entered, recent chip, popover closed after edits). */
  onCommit?: (hex: string) => void
  onStart?: () => void
  /** Show the alpha bar and emit #RRGGBBAA when alpha < 1 (default true). */
  alpha?: boolean
  /** Eyedropper provided by the player (W5): resolves to a picked colour or null. */
  eyedropper?: () => Promise<string | null> | string | null | void
  disabled?: boolean
  /** Show the hex text next to the swatch. */
  showHex?: boolean
  'aria-label'?: string
}

interface HSVA { h: number; s: number; v: number; a: number }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0')

export function parseHex(hex: string): { r: number; g: number; b: number; a: number } | null {
  let h = hex.trim().replace(/^#/, '')
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('')
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) return null
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max ? d / max : 0, v: max }
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [f(5) * 255, f(3) * 255, f(1) * 255]
}

function toHex(c: HSVA, withAlpha: boolean): string {
  const [r, g, b] = hsvToRgb(c.h, c.s, c.v)
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase()
  return withAlpha && c.a < 0.999 ? `${base}${hex2(c.a * 255).toUpperCase()}` : base
}

function fromHex(hex: string): HSVA {
  const p = parseHex(hex) ?? { r: 255, g: 255, b: 255, a: 1 }
  return { ...rgbToHsv(p.r, p.g, p.b), a: p.a }
}

/* recent colours (last 8), shared by every ColorField */
const RECENT_KEY = 'lincut.recentColors'
function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : []
  } catch {
    return []
  }
}
function pushRecent(hex: string): void {
  const next = [hex.toUpperCase(), ...loadRecent().filter((h) => h.toUpperCase() !== hex.toUpperCase())].slice(0, 8)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // storage unavailable
  }
}

function useDrag(onMove: (fx: number, fy: number) => void, onStart: () => void, onEnd: () => void) {
  const active = useRef(false)
  const at = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onMove(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height))
  }
  return {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      active.current = true
      onStart()
      at(e)
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => { if (active.current) at(e) },
    onPointerUp: () => {
      if (!active.current) return
      active.current = false
      onEnd()
    },
  }
}

/** Swatch + popover: HSV square, hue and alpha bars, hex input, 8 recent colours, optional eyedropper. */
export function ColorField({ value, onChange, onCommit, onStart, alpha = true, eyedropper, disabled, showHex, ...aria }: ColorFieldProps) {
  const [open, setOpen] = useState(false)
  const swatch = useRef<HTMLButtonElement>(null)
  const [hsva, setHsva] = useState<HSVA>(() => fromHex(value))
  const [hexText, setHexText] = useState<string | null>(null)
  const [recent, setRecent] = useState<string[]>([])
  const edited = useRef(false)
  const latest = useRef(value)

  // follow external value unless it is what we just emitted
  useEffect(() => {
    if (value.toUpperCase() !== latest.current.toUpperCase()) {
      setHsva(fromHex(value))
      latest.current = value
    }
  }, [value])

  useEffect(() => {
    if (open) setRecent(loadRecent())
  }, [open])

  const emit = (c: HSVA) => {
    setHsva(c)
    const hex = toHex(c, alpha)
    latest.current = hex
    edited.current = true
    onChange(hex)
  }
  const commit = (hex = latest.current) => {
    if (!edited.current) return
    edited.current = false
    pushRecent(hex)
    onCommit?.(hex)
  }
  const pickHex = (hex: string) => {
    const c = fromHex(hex)
    onStart?.()
    emit(alpha ? c : { ...c, a: 1 })
    commit(toHex(alpha ? c : { ...c, a: 1 }, alpha))
  }

  const sv = useDrag((fx, fy) => emit({ ...hsva, s: fx, v: 1 - fy }), () => onStart?.(), () => commit())
  const hue = useDrag((fx) => emit({ ...hsva, h: Math.min(359.9, fx * 360) }), () => onStart?.(), () => commit())
  const alp = useDrag((fx) => emit({ ...hsva, a: fx }), () => onStart?.(), () => commit())

  const [r, g, b] = hsvToRgb(hsva.h, hsva.s, hsva.v)
  const solid = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
  const shown = parseHex(value)
  const swatchColor = shown ? `rgba(${shown.r}, ${shown.g}, ${shown.b}, ${shown.a})` : value

  const runEyedropper = async () => {
    if (!eyedropper) return
    setOpen(false)
    const res = await eyedropper()
    if (typeof res === 'string' && parseHex(res)) pickHex(res)
  }

  return (
    <span className="lc-color">
      <button
        ref={swatch}
        type="button"
        className="lc-color__swatch"
        disabled={disabled}
        aria-label={aria['aria-label'] ?? 'Colour'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span style={{ background: swatchColor }} />
      </button>
      {showHex && <span className="lc-color__hex">{value.toUpperCase()}</span>}
      <Popover
        open={open}
        anchor={swatch.current}
        ignore={[swatch.current]}
        onClose={() => {
          setOpen(false)
          commit()
        }}
      >
        <div className="lc-colorpop" onKeyDown={(e) => e.stopPropagation()}>
          <div className="lc-colorpop__sv" style={{ background: `hsl(${hsva.h}, 100%, 50%)` }} {...sv}>
            <div className="lc-colorpop__sv-white" />
            <div className="lc-colorpop__sv-black" />
            <div className="lc-colorpop__knob" style={{ left: `${hsva.s * 100}%`, top: `${(1 - hsva.v) * 100}%`, background: solid }} />
          </div>
          <div className="lc-colorpop__bar lc-colorpop__bar--hue" {...hue}>
            <div className="lc-colorpop__knob" style={{ left: `${(hsva.h / 360) * 100}%`, background: `hsl(${hsva.h}, 100%, 50%)` }} />
          </div>
          {alpha && (
            <div className="lc-colorpop__bar lc-colorpop__bar--alpha" {...alp}>
              <div className="lc-colorpop__bar-fill" style={{ background: `linear-gradient(to right, transparent, ${solid})` }} />
              <div className="lc-colorpop__knob" style={{ left: `${hsva.a * 100}%`, background: solid }} />
            </div>
          )}
          <div className="lc-colorpop__row">
            <input
              className="lc-input"
              aria-label="Hex colour"
              spellCheck={false}
              value={hexText ?? toHex(hsva, alpha)}
              onChange={(e) => setHexText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const t = (hexText ?? '').trim()
                  setHexText(null)
                  if (parseHex(t)) pickHex(t.startsWith('#') ? t : `#${t}`)
                }
              }}
              onBlur={() => {
                const t = (hexText ?? '').trim()
                setHexText(null)
                if (t && parseHex(t)) pickHex(t.startsWith('#') ? t : `#${t}`)
              }}
            />
            {alpha && <span style={{ width: 36, textAlign: 'right', color: 'var(--lc-text-2)', fontSize: 11 }}>{Math.round(hsva.a * 100)}%</span>}
            {eyedropper && (
              <button type="button" className={cx('lc-iconbtn', 'lc-iconbtn--sm')} aria-label="Eyedropper" title="Pick from player" onClick={runEyedropper}>
                <Pipette size={14} />
              </button>
            )}
          </div>
          {recent.length > 0 && (
            <div className="lc-colorpop__recent">
              {recent.map((h) => (
                <button key={h} type="button" className="lc-colorpop__chip" style={{ background: h }} aria-label={h} title={h} onClick={() => pickHex(h)} />
              ))}
            </div>
          )}
        </div>
      </Popover>
    </span>
  )
}
