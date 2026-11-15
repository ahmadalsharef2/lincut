import { useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Crop as CropIcon,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
} from 'lucide-react'
import type { BlendMode, Clip, Crop, Project, Ticks, VisualClip } from '../../../../shared/model/types'
import { Field, Section, SelectInput, Switch, ToggleButton, type SelectOption } from '../controls'
import { KeyRow, PatchRow, patchClips } from '../rows'
import { layerSizeFrac, valueAt } from '../model'
import { run } from '../gesture'
import { setValueMany } from '../cmds'

export interface VisualSectionProps {
  clips: VisualClip[]
  project: Project
  t: Ticks
  frame: Ticks
}

const DEFAULT_TRANSFORM = { x: 0, y: 0, scale: 1, stretchX: 1, stretchY: 1, rotation: 0, flipH: false, flipV: false }

export function TransformSection({ clips, project, t, frame }: VisualSectionProps) {
  const c = clips[0]
  const [uniform, setUniform] = useState(() => clips.every((k) => k.transform.stretchX === 1 && k.transform.stretchY === 1))
  if (!c) return null
  const W = project.canvas.width
  const H = project.canvas.height
  const common = { clips: clips as Clip[], t, frame }
  const ids = clips.map((k) => k.id)

  const align = (axis: 'x' | 'y', where: -1 | 0 | 1) => {
    // Each clip aligns by its own size; one undo step per clip set is fine for a click.
    for (const k of clips) {
      const size = layerSizeFrac(k, project)
      const half = (axis === 'x' ? size.w : size.h) / 2
      const v = where === 0 ? 0 : where < 0 ? -0.5 + half : 0.5 - half
      run(setValueMany, { clipIds: [k.id], prop: axis === 'x' ? 'transform.x' : 'transform.y', value: v, at: t }, 'Align')
    }
  }

  return (
    <Section
      title="Transform"
      testId="inspector-transform"
      onReset={() => patchClips(clips, () => ({ transform: DEFAULT_TRANSFORM }), 'Reset transform')}
    >
      <KeyRow {...common} prop="transform.scale" label="Scale" min={1} max={1000} unit="%" scale={100} def={1} />
      <Field label="Uniform scale">
        <Switch
          checked={uniform}
          label="Uniform scale"
          onChange={(on) => {
            setUniform(on)
            if (on && clips.some((k) => k.transform.stretchX !== 1 || k.transform.stretchY !== 1)) {
              patchClips(clips, () => ({ transform: { stretchX: 1, stretchY: 1 } }), 'Uniform scale')
            }
          }}
        />
      </Field>
      {!uniform && (
        <>
          <KeyRow {...common} prop="transform.stretchX" label="Scale X" min={1} max={1000} unit="%" scale={100} def={1} />
          <KeyRow {...common} prop="transform.stretchY" label="Scale Y" min={1} max={1000} unit="%" scale={100} def={1} />
        </>
      )}
      <KeyRow {...common} prop="transform.x" label="Position X" min={-2 * W} max={2 * W} unit="px" scale={W} def={0} />
      <KeyRow {...common} prop="transform.y" label="Position Y" min={-2 * H} max={2 * H} unit="px" scale={H} def={0} />
      <KeyRow {...common} prop="transform.rotation" label="Rotate" min={-360} max={360} unit="°" def={0} />
      <Field label="Align">
        <div className="lci-btnrow">
          <ToggleButton title="Align left" onClick={() => align('x', -1)}>
            <AlignStartVertical size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton title="Align horizontal centre" onClick={() => align('x', 0)}>
            <AlignCenterVertical size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton title="Align right" onClick={() => align('x', 1)}>
            <AlignEndVertical size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton title="Align top" onClick={() => align('y', -1)}>
            <AlignStartHorizontal size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton title="Align vertical centre" onClick={() => align('y', 0)}>
            <AlignCenterHorizontal size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton title="Align bottom" onClick={() => align('y', 1)}>
            <AlignEndHorizontal size={14} strokeWidth={1.75} />
          </ToggleButton>
        </div>
      </Field>
      <Field label="Flip / rotate">
        <div className="lci-btnrow">
          <ToggleButton
            title="Flip horizontal"
            active={c.transform.flipH}
            onClick={() => patchClips(clips, (k) => ({ transform: { flipH: !(k as VisualClip).transform.flipH } }), 'Flip horizontal')}
          >
            <FlipHorizontal2 size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton
            title="Flip vertical"
            active={c.transform.flipV}
            onClick={() => patchClips(clips, (k) => ({ transform: { flipV: !(k as VisualClip).transform.flipV } }), 'Flip vertical')}
          >
            <FlipVertical2 size={14} strokeWidth={1.75} />
          </ToggleButton>
          <ToggleButton
            title="Rotate 90°"
            onClick={() => {
              const cur = valueAt(c, 'transform.rotation', t) ?? 0
              run(setValueMany, { clipIds: ids, prop: 'transform.rotation', value: Math.round(cur / 90) * 90 + 90, at: t }, 'Rotate 90°')
            }}
          >
            <RotateCw size={14} strokeWidth={1.75} />
          </ToggleButton>
        </div>
      </Field>
    </Section>
  )
}

const BLEND_OPTIONS: SelectOption<BlendMode>[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'darken', label: 'Darken' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'colorBurn', label: 'Color burn' },
  { value: 'linearBurn', label: 'Linear burn' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'screen', label: 'Screen' },
  { value: 'colorDodge', label: 'Color dodge' },
  { value: 'add', label: 'Add' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'softLight', label: 'Soft light' },
  { value: 'hardLight', label: 'Hard light' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
]

export function BlendSection({ clips, t, frame }: VisualSectionProps) {
  const c = clips[0]
  if (!c) return null
  return (
    <Section
      title="Blend"
      testId="inspector-blend"
      onReset={() => patchClips(clips, () => ({ blend: 'normal', opacity: 1 }), 'Reset blend')}
    >
      <Field label="Mode">
        <SelectInput<BlendMode>
          value={c.blend}
          options={BLEND_OPTIONS}
          testId="inspector-blend-mode"
          onChange={(v) => patchClips(clips, () => ({ blend: v }), 'Blend mode')}
        />
      </Field>
      <KeyRow clips={clips} t={t} frame={frame} prop="opacity" label="Opacity" min={0} max={100} unit="%" scale={100} def={1} />
    </Section>
  )
}

type MediaVisualClip = Extract<VisualClip, { type: 'video' | 'image' }>

/** Crop: opens the player's crop dialog (W5) and offers per-side sliders as a direct fallback. */
export function CropSection({ clips }: { clips: MediaVisualClip[] }) {
  const c = clips[0]
  if (!c) return null
  const cr = c.crop
  const side = (k: 'l' | 't' | 'r' | 'b', label: string) => {
    const other = k === 'l' ? cr.r : k === 'r' ? cr.l : k === 't' ? cr.b : cr.t
    return (
      <PatchRow
        clips={clips}
        label={label}
        value={cr[k] * 100}
        min={0}
        max={95}
        unit="%"
        toPatch={(v) => {
          const next: Crop = { ...cr }
          next[k] = Math.max(0, Math.min(v / 100, 0.949 - other))
          return { crop: next }
        }}
        resetPatch={() => {
          const next: Crop = { ...cr }
          next[k] = 0
          return { crop: next }
        }}
      />
    )
  }
  return (
    <Section
      title="Crop"
      defaultOpen={cr.l + cr.r + cr.t + cr.b > 0}
      testId="inspector-crop"
      onReset={() => patchClips(clips, () => ({ crop: { l: 0, t: 0, r: 0, b: 0 } }), 'Reset crop')}
      right={
        <button
          type="button"
          className="lci-tbtn"
          title="Open crop editor"
          onClick={() => window.dispatchEvent(new CustomEvent('lincut:open-crop', { detail: { clipId: c.id } }))}
        >
          <CropIcon size={13} strokeWidth={1.75} /> Crop
        </button>
      }
    >
      {side('l', 'Left')}
      {side('r', 'Right')}
      {side('t', 'Top')}
      {side('b', 'Bottom')}
    </Section>
  )
}
