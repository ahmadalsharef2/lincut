import { useState } from 'react'
import type { AdjustKey, Clip, Project, Ticks } from '../../../../shared/model/types'
import { setSpeed } from '../../../../shared/commands/index'
import { TPS, secToTicks } from '../../../../shared/time'
import { Empty, Field, Section, Switch } from '../controls'
import { KeyRow, PatchRow, patchClips } from '../rows'
import { change, commitGesture, run } from '../gesture'
import { ADJUST_KEYS } from '../model'

type AudioCapable = Extract<Clip, { type: 'video' | 'audio' }>
type Adjustable = Extract<Clip, { type: 'video' | 'image' | 'adjustment' }>

interface P<C> {
  clips: C[]
  project: Project
  t: Ticks
  frame: Ticks
}

export function AudioTab({ clips, project, t, frame }: P<AudioCapable>) {
  const c = clips[0]
  if (!c) return null
  if (clips.length === 1 && c.type === 'video' && project.assets[c.assetId] && !project.assets[c.assetId].audio) {
    return <Empty>This clip has no audio track.</Empty>
  }
  const durSec = c.duration / TPS
  const fadeIn = c.fadeIn / TPS
  const fadeOut = c.fadeOut / TPS
  const maxFade = Math.max(0.1, Math.min(10, durSec))
  const single = clips.length === 1
  return (
    <Section
      title="Basic"
      testId="inspector-audio"
      onReset={() => patchClips(clips, () => ({ volumeDb: 0, fadeIn: 0, fadeOut: 0, muted: false }), 'Reset audio')}
    >
      <KeyRow clips={clips} t={t} frame={frame} prop="volume" label="Volume" min={-60} max={20} step={0.1} unit="dB" def={0} />
      {single && (
        <>
          <PatchRow
            clips={clips}
            label="Fade in"
            value={fadeIn}
            min={0}
            max={maxFade}
            step={0.1}
            unit="s"
            toPatch={(v) => ({ fadeIn: secToTicks(Math.max(0, Math.min(v, durSec - fadeOut))) })}
            resetPatch={() => ({ fadeIn: 0 })}
          />
          <PatchRow
            clips={clips}
            label="Fade out"
            value={fadeOut}
            min={0}
            max={maxFade}
            step={0.1}
            unit="s"
            toPatch={(v) => ({ fadeOut: secToTicks(Math.max(0, Math.min(v, durSec - fadeIn))) })}
            resetPatch={() => ({ fadeOut: 0 })}
          />
        </>
      )}
      <Field label="Mute">
        <Switch checked={c.muted} label="Mute clip" onChange={(on) => patchClips(clips, () => ({ muted: on }), on ? 'Mute clip' : 'Unmute clip')} />
      </Field>
    </Section>
  )
}

type Speedable = Extract<Clip, { type: 'video' | 'audio' }>

const LOG_MIN = Math.log(0.1)
const LOG_MAX = Math.log(100)
const rateToPos = (r: number) => Math.round(((Math.log(Math.min(100, Math.max(0.1, r))) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 1000)
const posToRate = (p: number) => {
  const r = Math.exp(LOG_MIN + (p / 1000) * (LOG_MAX - LOG_MIN))
  return r < 10 ? Math.round(r * 100) / 100 : Math.round(r * 10) / 10
}

export function SpeedTab({ clip }: { clip: Speedable }) {
  const rate = clip.speed.rate
  const srcSec = (clip.duration * rate) / TPS
  const durSec = clip.duration / TPS
  const [rateDraft, setRateDraft] = useState<string | null>(null)
  const [durDraft, setDurDraft] = useState<string | null>(null)
  const apply = (r: number) => {
    const next = Math.min(100, Math.max(0.1, r))
    if (Math.abs(next - rate) > 1e-6) run(setSpeed, { clipId: clip.id, rate: next }, 'Change speed')
  }
  return (
    <Section title="Speed" testId="inspector-speed" onReset={() => apply(1)}>
      <div className="lci-speed">
        <span className="lci-field__label">Speed</span>
        <input
          type="range"
          className="lci-range"
          min={0}
          max={1000}
          value={rateToPos(rate)}
          aria-label="Speed"
          onChange={(e) =>
            change(`${clip.id}|speed`, 'Change speed', setSpeed, { clipId: clip.id, rate: posToRate(Number(e.target.value)) })
          }
          onPointerUp={() => commitGesture()}
          onKeyUp={() => commitGesture()}
        />
        <input
          className="lci-input lci-input--num"
          value={rateDraft ?? `${rate}`}
          aria-label="Speed value"
          onChange={(e) => setRateDraft(e.target.value)}
          onBlur={() => {
            if (rateDraft !== null) {
              const v = parseFloat(rateDraft)
              if (Number.isFinite(v)) apply(v)
              setRateDraft(null)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setRateDraft(null)
          }}
        />
        <span className="lci-subtle">×</span>
      </div>
      <div className="lci-chips">
        {[0.25, 0.5, 1, 1.5, 2, 3, 5, 10].map((r) => (
          <button key={r} type="button" className={'lci-tbtn' + (Math.abs(r - rate) < 1e-6 ? ' is-active' : '')} onClick={() => apply(r)}>
            {r}×
          </button>
        ))}
      </div>
      <Field label="Duration">
        <input
          className="lci-input lci-input--num"
          value={durDraft ?? durSec.toFixed(2)}
          aria-label="Duration (s)"
          onChange={(e) => setDurDraft(e.target.value)}
          onBlur={() => {
            if (durDraft !== null) {
              const d = parseFloat(durDraft)
              if (Number.isFinite(d) && d > 0) apply(srcSec / d)
              setDurDraft(null)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setDurDraft(null)
          }}
        />
        <span className="lci-subtle">s · source {srcSec.toFixed(2)}s</span>
      </Field>
      <Field label="Preserve pitch">
        <Switch
          checked={clip.speed.preservePitch}
          label="Preserve pitch"
          onChange={(on) => run(setSpeed, { clipId: clip.id, rate, preservePitch: on }, 'Preserve pitch')}
        />
      </Field>
    </Section>
  )
}

const ADJUST_LABELS: Record<AdjustKey, string> = {
  exposure: 'Exposure',
  brightness: 'Brightness',
  contrast: 'Contrast',
  saturation: 'Saturation',
  vibrance: 'Vibrance',
  temperature: 'Temperature',
  tint: 'Tint',
  hue: 'Hue',
  highlights: 'Highlights',
  shadows: 'Shadows',
  fade: 'Fade',
  vignette: 'Vignette',
  grain: 'Grain',
  sharpen: 'Sharpen',
}
const UNIPOLAR: ReadonlySet<AdjustKey> = new Set<AdjustKey>(['fade', 'grain', 'sharpen'])

export function AdjustTab({ clips, t, frame }: P<Adjustable>) {
  if (!clips[0]) return null
  return (
    <Section
      title="Basic"
      testId="inspector-adjust"
      onReset={() =>
        patchClips(
          clips,
          () => {
            const zero: Partial<Record<AdjustKey, number>> = {}
            for (const k of ADJUST_KEYS) zero[k] = 0
            return { adjust: zero }
          },
          'Reset adjustments',
        )
      }
    >
      {ADJUST_KEYS.map((k) => (
        <KeyRow
          key={k}
          clips={clips}
          t={t}
          frame={frame}
          prop={`adjust.${k}`}
          label={ADJUST_LABELS[k]}
          min={UNIPOLAR.has(k) ? 0 : -100}
          max={100}
          scale={100}
          def={0}
        />
      ))}
    </Section>
  )
}
