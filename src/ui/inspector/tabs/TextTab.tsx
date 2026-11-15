import { useEffect, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Underline } from 'lucide-react'
import type { Project, TextStyle, Ticks, VisualClip } from '../../../../shared/model/types'
import { ColorInput, Field, Section, Segmented, SelectInput, ToggleButton, joinHex, splitHex, type SelectOption } from '../controls'
import { PatchRow, patchClips } from '../rows'
import { change, commitGesture } from '../gesture'
import { patchMany, type ClipPatch } from '../cmds'
import { BlendSection, TransformSection } from './TransformSection'

type TextClipT = Extract<VisualClip, { type: 'text' }>

const FALLBACK_FONTS = ['Inter', 'Noto Sans', 'DejaVu Sans', 'Liberation Sans', 'Noto Serif', 'DejaVu Serif', 'DejaVu Sans Mono']
let fontsPromise: Promise<string[]> | null = null

function loadFonts(): Promise<string[]> {
  if (!fontsPromise) {
    const api = typeof window !== 'undefined' ? window.lincut : undefined
    fontsPromise = api?.media?.listFonts
      ? api.media
          .listFonts()
          .then((list) => {
            const names = list.map((f) => f.family)
            return names.length > 0 ? Array.from(new Set(names)).sort((a, b) => a.localeCompare(b)) : FALLBACK_FONTS
          })
          .catch(() => FALLBACK_FONTS)
      : Promise.resolve(FALLBACK_FONTS)
  }
  return fontsPromise
}

function useFonts(): string[] {
  const [fonts, setFonts] = useState<string[]>(FALLBACK_FONTS)
  useEffect(() => {
    let alive = true
    loadFonts().then((f) => {
      if (alive) setFonts(f)
    })
    return () => {
      alive = false
    }
  }, [])
  return fonts
}

const WEIGHTS: SelectOption<number>[] = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w) }))

type StylePatch = { [K in keyof TextStyle]?: TextStyle[K] extends object ? Partial<TextStyle[K]> : TextStyle[K] }

export function TextTab({ clip, project, t, frame }: { clip: TextClipT; project: Project; t: Ticks; frame: Ticks }) {
  const fonts = useFonts()
  const s = clip.style
  const clips = [clip]
  const style = (p: StylePatch, label: string) => patchClips(clips, () => ({ style: p }) as ClipPatch, label)
  const liveStyle = (key: string, p: StylePatch, label: string) =>
    change(`${clip.id}|style.${key}`, label, patchMany, { patches: [{ clipId: clip.id, patch: { style: p } as ClipPatch }] })
  const row = (label: string, value: number, min: number, max: number, toStyle: (v: number) => StylePatch, step = 1, unit = '') => (
    <PatchRow clips={clips} label={label} value={value} min={min} max={max} step={step} unit={unit} toPatch={(v) => ({ style: toStyle(v) }) as ClipPatch} />
  )
  const fill = splitHex(s.color)
  const fontOptions = (fonts.includes(s.fontFamily) ? fonts : [s.fontFamily, ...fonts]).map((f) => ({ value: f, label: f }))
  const bold = s.fontWeight >= 600

  return (
    <>
      <Section title="Text" testId="inspector-text">
        <textarea
          className="lci-textarea"
          rows={4}
          value={clip.text}
          data-testid="inspector-text-content"
          spellCheck={false}
          onChange={(e) =>
            change(`${clip.id}|text`, 'Edit text', patchMany, { patches: [{ clipId: clip.id, patch: { text: e.target.value, name: e.target.value.split('\n')[0].slice(0, 40) || 'Text' } }] }, 1500)
          }
          onBlur={() => commitGesture()}
        />
        <Field label="Font">
          <SelectInput<string> value={s.fontFamily} options={fontOptions} testId="inspector-font" onChange={(v) => style({ fontFamily: v }, 'Font')} />
        </Field>
        <Field label="Weight">
          <SelectInput<number> value={s.fontWeight} options={WEIGHTS} onChange={(v) => style({ fontWeight: v }, 'Font weight')} />
        </Field>
        {row('Font size', s.fontSize, 8, 400, (v) => ({ fontSize: Math.max(1, v) }), 1, 'px')}
        <Field label="Pattern">
          <div className="lci-btnrow">
            <ToggleButton title="Bold" active={bold} onClick={() => style({ fontWeight: bold ? 400 : 700 }, 'Bold')}>
              <Bold size={14} strokeWidth={2} />
            </ToggleButton>
            <ToggleButton title="Italic" active={s.italic} onClick={() => style({ italic: !s.italic }, 'Italic')}>
              <Italic size={14} strokeWidth={2} />
            </ToggleButton>
            <ToggleButton title="Underline" active={s.underline} onClick={() => style({ underline: !s.underline }, 'Underline')}>
              <Underline size={14} strokeWidth={2} />
            </ToggleButton>
          </div>
        </Field>
        <Field label="Case">
          <Segmented<TextStyle['textCase']>
            items={[
              { id: 'none', label: 'Aa', title: 'As typed' },
              { id: 'upper', label: 'TT', title: 'UPPERCASE' },
              { id: 'lower', label: 'tt', title: 'lowercase' },
            ]}
            value={s.textCase}
            onChange={(v) => style({ textCase: v }, 'Text case')}
          />
        </Field>
        <Field label="Color">
          <ColorInput value={s.color} onChange={(c) => liveStyle('color', { color: c }, 'Text colour')} />
        </Field>
        {row('Opacity', fill.alpha * 100, 0, 100, (v) => ({ color: joinHex(fill.rgb, v / 100) }), 1, '%')}
        {row('Character', s.letterSpacing * 100, -20, 100, (v) => ({ letterSpacing: v / 100 }))}
        {row('Line spacing', s.lineHeight * 100, 80, 300, (v) => ({ lineHeight: v / 100 }), 1, '%')}
        <Field label="Alignment">
          <Segmented<TextStyle['align']>
            items={[
              { id: 'left', label: <AlignLeft size={14} />, title: 'Left' },
              { id: 'center', label: <AlignCenter size={14} />, title: 'Centre' },
              { id: 'right', label: <AlignRight size={14} />, title: 'Right' },
            ]}
            value={s.align}
            onChange={(v) => style({ align: v }, 'Alignment')}
          />
        </Field>
        {row('Wrap width', s.maxWidth * 100, 0, 100, (v) => ({ maxWidth: v / 100 }), 1, '%')}
      </Section>

      <Section
        title="Stroke"
        enabled={s.stroke.enabled}
        onEnabledChange={(on) => style({ stroke: { enabled: on } }, on ? 'Enable stroke' : 'Disable stroke')}
        onReset={() => style({ stroke: { color: '#000000', width: 6 } }, 'Reset stroke')}
      >
        <Field label="Color">
          <ColorInput value={s.stroke.color} onChange={(c) => liveStyle('stroke.color', { stroke: { color: c } }, 'Stroke colour')} />
        </Field>
        {row('Width', s.stroke.width, 0, 40, (v) => ({ stroke: { width: v } }), 1, 'px')}
      </Section>

      <Section
        title="Background"
        enabled={s.background.enabled}
        onEnabledChange={(on) => style({ background: { enabled: on } }, on ? 'Enable background' : 'Disable background')}
        onReset={() => style({ background: { color: '#000000', opacity: 0.6, radius: 0.2, padX: 24, padY: 12 } }, 'Reset background')}
      >
        <Field label="Color">
          <ColorInput value={s.background.color} onChange={(c) => liveStyle('background.color', { background: { color: c } }, 'Background colour')} />
        </Field>
        {row('Opacity', s.background.opacity * 100, 0, 100, (v) => ({ background: { opacity: v / 100 } }), 1, '%')}
        {row('Roundness', s.background.radius * 100, 0, 100, (v) => ({ background: { radius: v / 100 } }), 1, '%')}
        {row('Padding X', s.background.padX, 0, 200, (v) => ({ background: { padX: v } }), 1, 'px')}
        {row('Padding Y', s.background.padY, 0, 200, (v) => ({ background: { padY: v } }), 1, 'px')}
      </Section>

      <Section
        title="Shadow"
        enabled={s.shadow.enabled}
        onEnabledChange={(on) => style({ shadow: { enabled: on } }, on ? 'Enable shadow' : 'Disable shadow')}
        onReset={() => style({ shadow: { color: '#000000', opacity: 0.5, blur: 8, distance: 4, angle: 90 } }, 'Reset shadow')}
      >
        <Field label="Color">
          <ColorInput value={s.shadow.color} onChange={(c) => liveStyle('shadow.color', { shadow: { color: c } }, 'Shadow colour')} />
        </Field>
        {row('Opacity', s.shadow.opacity * 100, 0, 100, (v) => ({ shadow: { opacity: v / 100 } }), 1, '%')}
        {row('Blur', s.shadow.blur, 0, 100, (v) => ({ shadow: { blur: v } }), 1, 'px')}
        {row('Distance', s.shadow.distance, 0, 100, (v) => ({ shadow: { distance: v } }), 1, 'px')}
        {row('Angle', s.shadow.angle, 0, 360, (v) => ({ shadow: { angle: v } }), 1, '°')}
      </Section>

      <TransformSection key={clip.id} clips={[clip]} project={project} t={t} frame={frame} />
      <BlendSection clips={[clip]} project={project} t={t} frame={frame} />
    </>
  )
}
