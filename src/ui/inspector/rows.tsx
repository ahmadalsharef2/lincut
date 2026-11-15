// Property rows bound to the store. Numeric rows are the common PropertyRow (SPEC §13.4).
import { PropertyRow } from '../common'
import type { AnimProp, Clip, Ticks } from '../../../shared/model/types'
import { useProjectStore } from '../../store/project'
import { change, commitGesture, isGestureActive, run } from './gesture'
import { adjacentKeyTime, keyStateAt, valueAt } from './model'
import { setValueMany, toggleKeyMany, patchMany, type ClipPatch } from './cmds'
import { seekTo } from './hooks'

const tidy = (v: number) => Math.round(v * 1e4) / 1e4

export interface KeyRowProps {
  clips: Clip[]
  prop: AnimProp
  label: string
  min: number
  max: number
  step?: number
  unit?: string
  /** UI value = model value × scale (e.g. opacity 0..1 → 0..100 %). */
  scale?: number
  /** Model value used by ↺. */
  def: number
  t: Ticks
  frame: Ticks
  keyframes?: boolean
}

/** Animatable numeric row: static value or auto-key at the playhead, ◇ toggles a key. */
export function KeyRow({ clips, prop, label, min, max, step = 1, unit = '', scale = 1, def, t: playhead, frame, keyframes = true }: KeyRowProps) {
  const first = clips[0]
  if (!first) return null
  // Keys live inside the clip: a playhead outside it reads/writes the nearest clip frame.
  const t = Math.min(Math.max(playhead, first.start), first.start + Math.max(0, first.duration - frame))
  const ids = clips.map((c) => c.id)
  const model = valueAt(first, prop, t) ?? def
  const key = `${ids.join(',')}|${prop}`
  const set = (ui: number) => change(key, `Change ${label}`, setValueMany, { clipIds: ids, prop, value: ui / scale, at: t })
  const current = () => {
    const c = useProjectStore.getState().project?.clips[first.id]
    return c ? (valueAt(c, prop, t) ?? def) * scale : null
  }
  return (
    <PropertyRow
      label={label}
      prop={prop}
      value={tidy(model * scale)}
      min={min}
      max={max}
      step={step}
      unit={unit}
      origin={min < 0 && max > 0 ? 0 : undefined}
      onChange={(v: number) => set(v)}
      onCommit={(v?: number) => {
        if (typeof v === 'number' && !isGestureActive()) {
          const cur = current()
          if (cur === null || Math.abs(cur - v) > 1e-9) set(v)
        }
        commitGesture()
      }}
      keyframe={
        keyframes
          ? {
              state: keyStateAt(first, prop, t, frame),
              onToggle: () => {
                run(toggleKeyMany, { clipIds: ids, prop, at: t }, `Keyframe ${label}`)
              },
              onPrev: () => {
                const k = adjacentKeyTime(first, prop, t, -1, frame)
                if (k !== null) seekTo(k)
              },
              onNext: () => {
                const k = adjacentKeyTime(first, prop, t, 1, frame)
                if (k !== null) seekTo(k)
              },
            }
          : undefined
      }
      onReset={() => {
        run(setValueMany, { clipIds: ids, prop, value: def, at: t }, `Reset ${label}`)
      }}
    />
  )
}

export interface NumRowProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  /** Called during a gesture; implement with gesture.change(). */
  onLive: (v: number) => void
  onReset?: () => void
}

/** Non-animatable numeric row (fades, font size, transition duration, …). */
export function NumRow({ label, value, min, max, step = 1, unit = '', onLive, onReset }: NumRowProps) {
  return (
    <PropertyRow
      label={label}
      value={tidy(value)}
      min={min}
      max={max}
      step={step}
      unit={unit}
      onChange={(v: number) => onLive(v)}
      onCommit={(v?: number) => {
        if (typeof v === 'number' && !isGestureActive() && Math.abs(v - value) > 1e-9) onLive(v)
        commitGesture()
      }}
      onReset={() => {
        commitGesture()
        onReset?.()
      }}
    />
  )
}

/** Numeric row editing one clip through updateClip patches. */
export function PatchRow({
  clips,
  label,
  value,
  min,
  max,
  step,
  unit,
  toPatch,
  resetPatch,
}: {
  clips: Clip[]
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  toPatch: (v: number, clip: Clip) => ClipPatch
  resetPatch?: (clip: Clip) => ClipPatch
}) {
  const key = `${clips.map((c) => c.id).join(',')}|patch|${label}`
  return (
    <NumRow
      label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      unit={unit}
      onLive={(v) => change(key, `Change ${label}`, patchMany, { patches: clips.map((c) => ({ clipId: c.id, patch: toPatch(v, c) })) })}
      onReset={
        resetPatch
          ? () => {
              run(patchMany, { patches: clips.map((c) => ({ clipId: c.id, patch: resetPatch(c) })) }, `Reset ${label}`)
            }
          : undefined
      }
    />
  )
}

/** One-shot clip patch as its own undo step. */
export function patchClips(clips: Clip[], patch: (c: Clip) => ClipPatch, label: string): void {
  run(patchMany, { patches: clips.map((c) => ({ clipId: c.id, patch: patch(c) })) }, label)
}
