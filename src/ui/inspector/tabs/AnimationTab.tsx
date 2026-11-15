import { useState } from 'react'
import { Ban, Sparkles } from 'lucide-react'
import type { AnimRef, Clip, Ticks, VisualClip } from '../../../../shared/model/types'
import { animsFor, DEFAULT_ANIM_SEC } from '../../../../shared/catalog/anims'
import type { AnimPhase } from '../../../../shared/catalog/types'
import { TPS, secToTicks } from '../../../../shared/time'
import { Empty, Pills, Section, TileGrid } from '../controls'
import { PatchRow, patchClips } from '../rows'

const PHASES: { id: AnimPhase; label: string }[] = [
  { id: 'in', label: 'In' },
  { id: 'out', label: 'Out' },
  { id: 'loop', label: 'Loop' },
]

export function AnimationTab({ clip }: { clip: VisualClip; t: Ticks; frame: Ticks }) {
  const [phase, setPhase] = useState<AnimPhase>('in')
  const target = clip.type
  const presets = animsFor(phase, target)
  const ref: AnimRef | null = clip.anim[phase]
  const durSec = clip.duration / TPS
  const maxDur = Math.max(0.1, Math.round((durSec / 2) * 10) / 10)
  const isMedia = clip.type === 'video' || clip.type === 'image'

  const setRef = (next: AnimRef | null, label: string) => {
    const patch = phase === 'in' ? { anim: { in: next } } : phase === 'out' ? { anim: { out: next } } : { anim: { loop: next } }
    patchClips([clip as Clip], () => patch, label)
  }

  const items = [
    { id: 'none', label: 'None', glyph: <Ban size={16} strokeWidth={1.5} /> },
    ...presets.map((a) => ({ id: a.id, label: a.name, glyph: <Sparkles size={16} strokeWidth={1.5} /> })),
  ]

  return (
    <>
      <Pills tabs={PHASES} active={phase} onChange={(id) => setPhase(id as AnimPhase)} />
      {isMedia && presets.length === 0 ? (
        <Empty>Video and image animations arrive in a later version.</Empty>
      ) : (
        <>
          <TileGrid
            small
            testId="inspector-anim-grid"
            items={items}
            value={ref?.presetId ?? 'none'}
            onPick={(id) => {
              if (id === 'none') return setRef(null, 'Remove animation')
              const duration = ref?.duration ?? secToTicks(Math.min(DEFAULT_ANIM_SEC, maxDur))
              setRef({ presetId: id, duration, speed: ref?.speed ?? 1 }, 'Set animation')
            }}
          />
          {ref && (
            <Section title="Settings">
              {phase !== 'loop' ? (
                <PatchRow
                  clips={[clip as Clip]}
                  label="Duration"
                  value={ref.duration / TPS}
                  min={0.1}
                  max={maxDur}
                  step={0.1}
                  unit="s"
                  toPatch={(v) => {
                    const r: AnimRef = { ...ref, duration: secToTicks(Math.max(0.1, Math.min(v, maxDur))) }
                    return phase === 'in' ? { anim: { in: r } } : { anim: { out: r } }
                  }}
                />
              ) : (
                <PatchRow
                  clips={[clip as Clip]}
                  label="Speed"
                  value={ref.speed}
                  min={0.25}
                  max={4}
                  step={0.05}
                  unit="×"
                  toPatch={(v) => ({ anim: { loop: { ...ref, speed: Math.max(0.25, Math.min(4, v)) } } })}
                />
              )}
            </Section>
          )}
        </>
      )}
    </>
  )
}
