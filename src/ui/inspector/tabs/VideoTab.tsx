import { useState } from 'react'
import { Ban, Circle, Columns2, Heart, Minus, Pipette, Square, Star } from 'lucide-react'
import type { ChromaKey, Mask, MaskShape, Project, Ticks, VisualClip } from '../../../../shared/model/types'
import { addTransition, setChroma, setMask } from '../../../../shared/commands/index'
import { getTransition } from '../../../../shared/catalog/transitions'
import { useEditorStore } from '../../../store/editor'
import { ColorInput, Field, Pills, Section, Switch, TileGrid, type TileItem } from '../controls'
import { KeyRow } from '../rows'
import { change, run } from '../gesture'
import { BlendSection, CropSection, TransformSection } from './TransformSection'
import { BackgroundSection } from '../ProjectDetails'

type MediaVisualClip = Extract<VisualClip, { type: 'video' | 'image' }>

export interface MediaTabProps {
  clip: MediaVisualClip
  project: Project
  t: Ticks
  frame: Ticks
}

export function VideoTab({ clip, project, t, frame }: MediaTabProps) {
  const [sub, setSub] = useState('basic')
  return (
    <>
      <Pills
        tabs={[
          { id: 'basic', label: 'Basic' },
          { id: 'mask', label: 'Mask' },
          { id: 'chroma', label: 'Chroma key' },
          { id: 'canvas', label: 'Canvas' },
        ]}
        active={sub}
        onChange={setSub}
      />
      {sub === 'basic' && (
        <>
          <TransformSection key={clip.id} clips={[clip]} project={project} t={t} frame={frame} />
          <BlendSection clips={[clip]} project={project} t={t} frame={frame} />
          <CropSection clips={[clip]} />
          <NextCutSection clip={clip} project={project} />
        </>
      )}
      {sub === 'mask' && <MaskPanel clip={clip} t={t} frame={frame} />}
      {sub === 'chroma' && <ChromaPanel clip={clip} t={t} frame={frame} />}
      {sub === 'canvas' && <BackgroundSection project={project} />}
    </>
  )
}

const MASK_TILES: TileItem[] = [
  { id: 'none', label: 'None', glyph: <Ban size={18} strokeWidth={1.5} /> },
  { id: 'linear', label: 'Linear', glyph: <Minus size={18} strokeWidth={1.5} /> },
  { id: 'mirror', label: 'Mirror', glyph: <Columns2 size={18} strokeWidth={1.5} style={{ transform: 'rotate(90deg)' }} /> },
  { id: 'circle', label: 'Circle', glyph: <Circle size={18} strokeWidth={1.5} /> },
  { id: 'rectangle', label: 'Rectangle', glyph: <Square size={18} strokeWidth={1.5} /> },
  { id: 'heart', label: 'Heart', glyph: <Heart size={18} strokeWidth={1.5} /> },
  { id: 'star', label: 'Star', glyph: <Star size={18} strokeWidth={1.5} /> },
]

function defaultMask(shape: MaskShape): Mask {
  return {
    shape,
    cx: 0,
    cy: 0,
    w: 0.5,
    h: shape === 'mirror' ? 0.3 : 0.5,
    rotation: 0,
    feather: 0.05,
    roundness: 0,
    invert: false,
  }
}

function MaskPanel({ clip, t, frame }: { clip: MediaVisualClip; t: Ticks; frame: Ticks }) {
  const m = clip.mask
  const common = { clips: [clip], t, frame }
  return (
    <>
      <Section title="Mask" testId="inspector-mask" onReset={m ? () => run(setMask, { clipId: clip.id, mask: defaultMask(m.shape) }, 'Reset mask') : undefined}>
        <TileGrid
          small
          items={MASK_TILES}
          value={m?.shape ?? 'none'}
          onPick={(id) => {
            if (id === 'none') run(setMask, { clipId: clip.id, mask: null }, 'Remove mask')
            else {
              const shape = id as MaskShape
              run(setMask, { clipId: clip.id, mask: m ? { ...m, shape } : defaultMask(shape) }, 'Set mask')
            }
          }}
        />
      </Section>
      {m && (
        <Section title="Mask settings">
          <KeyRow {...common} prop="mask.cx" label="Position X" min={-100} max={100} unit="%" scale={100} def={0} />
          <KeyRow {...common} prop="mask.cy" label="Position Y" min={-100} max={100} unit="%" scale={100} def={0} />
          {m.shape !== 'linear' && (
            <>
              {m.shape !== 'mirror' && <KeyRow {...common} prop="mask.w" label="Width" min={1} max={300} unit="%" scale={100} def={0.5} />}
              <KeyRow {...common} prop="mask.h" label={m.shape === 'mirror' ? 'Band' : 'Height'} min={1} max={300} unit="%" scale={100} def={m.shape === 'mirror' ? 0.3 : 0.5} />
            </>
          )}
          <KeyRow {...common} prop="mask.rotation" label="Rotation" min={-180} max={180} unit="°" def={0} />
          <KeyRow {...common} prop="mask.feather" label="Feather" min={0} max={100} unit="%" scale={100} def={0.05} />
          {m.shape === 'rectangle' && <KeyRow {...common} prop="mask.roundness" label="Round corners" min={0} max={100} unit="%" scale={100} def={0} />}
          <Field label="Invert">
            <Switch checked={m.invert} label="Invert mask" onChange={(on) => run(setMask, { clipId: clip.id, mask: { ...m, invert: on } }, 'Invert mask')} />
          </Field>
        </Section>
      )}
    </>
  )
}

const DEFAULT_CHROMA: ChromaKey = { color: '#00ff00', similarity: 0.3, smoothness: 0.16, spill: 0.24 }

function ChromaPanel({ clip, t, frame }: { clip: MediaVisualClip; t: Ticks; frame: Ticks }) {
  const ck = clip.chroma
  const common = { clips: [clip], t, frame }
  return (
    <Section
      title="Chroma key"
      testId="inspector-chroma"
      enabled={!!ck}
      onEnabledChange={(on) => run(setChroma, { clipId: clip.id, chroma: on ? { ...DEFAULT_CHROMA } : null }, on ? 'Enable chroma key' : 'Disable chroma key')}
      onReset={ck ? () => run(setChroma, { clipId: clip.id, chroma: { ...DEFAULT_CHROMA, color: ck.color } }, 'Reset chroma key') : undefined}
    >
      {ck && (
        <>
          <Field label="Colour">
            <ColorInput value={ck.color} onChange={(color) => change(`${clip.id}|chroma.color`, 'Key colour', setChroma, { clipId: clip.id, chroma: { ...ck, color } })} />
            <button
              type="button"
              className="lci-icon-btn"
              title="Pick colour from the player"
              aria-label="Eyedropper"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('lincut:eyedropper', {
                    detail: {
                      clipId: clip.id,
                      onPick: (hex: string) => run(setChroma, { clipId: clip.id, chroma: { ...ck, color: hex } }, 'Key colour'),
                    },
                  }),
                )
              }
            >
              <Pipette size={14} strokeWidth={1.75} />
            </button>
          </Field>
          <KeyRow {...common} prop="chroma.similarity" label="Intensity" min={0} max={100} unit="" scale={100} def={0.3} />
          <KeyRow {...common} prop="chroma.smoothness" label="Shadow" min={0} max={100} unit="" scale={100} def={0.16} />
          <KeyRow {...common} prop="chroma.spill" label="Spill" min={0} max={100} unit="" scale={100} def={0.24} />
        </>
      )}
    </Section>
  )
}

/** Transition on the cut after this clip: add a Dissolve, or jump to the existing one. */
function NextCutSection({ clip, project }: { clip: MediaVisualClip; project: Project }) {
  const track = project.tracks[clip.trackId]
  if (!track || track.kind !== 'video') return null
  const next = project.clips[track.clipIds[track.clipIds.indexOf(clip.id) + 1] ?? '']
  if (!next || clip.start + clip.duration !== next.start) return null
  const existing = Object.values(project.transitions).find((tr) => tr.fromClipId === clip.id && tr.toClipId === next.id)
  return (
    <Section title="Transition to next clip" testId="inspector-next-cut">
      <div className="lci-btnrow">
        {existing ? (
          <button type="button" className="lci-tbtn" onClick={() => useEditorStore.getState().selectTransition(existing.id)}>
            Edit “{getTransition(existing.type)?.name ?? existing.type}”
          </button>
        ) : (
          <button
            type="button"
            className="lci-tbtn"
            onClick={() => {
              run(addTransition, { trackId: track.id, fromClipId: clip.id, toClipId: next.id, type: 'dissolve' }, 'Add transition')
            }}
          >
            + Add Dissolve
          </button>
        )}
      </div>
    </Section>
  )
}
