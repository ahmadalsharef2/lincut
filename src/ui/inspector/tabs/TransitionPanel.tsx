import { Trash2 } from 'lucide-react'
import type { Ease, EffectParamValue, Project, Transition } from '../../../../shared/model/types'
import { applyTransitionToAll, removeTransition, updateTransition } from '../../../../shared/commands/index'
import { TRANSITIONS, TRANSITION_CATEGORIES, defaultTransitionParams, getTransition } from '../../../../shared/catalog/transitions'
import { TPS, frameRound, secToTicks } from '../../../../shared/time'
import { useEditorStore } from '../../../store/editor'
import { ColorInput, Field, Section, SelectInput, Switch, TileGrid, type SelectOption } from '../controls'
import { NumRow } from '../rows'
import { change, run } from '../gesture'

type SimpleEase = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'
const EASES: SelectOption<SimpleEase>[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeIn', label: 'Ease in' },
  { value: 'easeOut', label: 'Ease out' },
  { value: 'easeInOut', label: 'Ease in-out' },
]
const easeId = (e: Ease): SimpleEase => (typeof e === 'string' && e !== 'hold' ? e : 'linear')

export function TransitionPanel({ tr, project }: { tr: Transition; project: Project }) {
  const from = project.clips[tr.fromClipId]
  const to = project.clips[tr.toClipId]
  const def = getTransition(tr.type)
  const fps = project.canvas.fps
  const maxSec = Math.max(0.1, Math.min(5, (from?.duration ?? 5 * TPS) / TPS, (to?.duration ?? 5 * TPS) / TPS))
  const durSec = tr.duration / TPS
  const setParam = (key: string, v: EffectParamValue, live: boolean) => {
    const args = { transitionId: tr.id, patch: { params: { ...tr.params, [key]: v } } }
    if (live) change(`${tr.id}|${key}`, 'Transition setting', updateTransition, args)
    else run(updateTransition, args, 'Transition setting')
  }
  return (
    <>
      <div className="lci-title">
        {def?.name ?? tr.type}
        <span className="lci-grow" />
        <button
          type="button"
          className="lci-icon-btn is-danger"
          title="Remove transition"
          onClick={() => {
            if (run(removeTransition, { transitionId: tr.id }, 'Remove transition')) {
              useEditorStore.getState().selectTransition(null)
            }
          }}
        >
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
      </div>
      <Section title="Settings" testId="inspector-transition">
        <NumRow
          label="Duration"
          value={durSec}
          min={0.1}
          max={maxSec}
          step={0.1}
          unit="s"
          onLive={(v) =>
            change(`${tr.id}|duration`, 'Transition duration', updateTransition, {
              transitionId: tr.id,
              patch: { duration: Math.max(frameRound(secToTicks(0.1), fps), frameRound(secToTicks(Math.min(v, maxSec)), fps)) },
            })
          }
          onReset={() => run(updateTransition, { transitionId: tr.id, patch: { duration: frameRound(secToTicks(Math.min(0.5, maxSec)), fps) } }, 'Reset duration')}
        />
        <Field label="Easing">
          <SelectInput<SimpleEase>
            value={easeId(tr.ease)}
            options={EASES}
            onChange={(v) => run(updateTransition, { transitionId: tr.id, patch: { ease: v } }, 'Transition easing')}
          />
        </Field>
        {def?.params.map((p) => {
          const cur = tr.params[p.key] ?? p.default
          if (p.kind === 'number')
            return (
              <NumRow
                key={p.key}
                label={p.label}
                value={typeof cur === 'number' ? cur : p.default}
                min={p.min}
                max={p.max}
                step={p.step ?? 1}
                onLive={(v) => setParam(p.key, v, true)}
                onReset={() => setParam(p.key, p.default, false)}
              />
            )
          if (p.kind === 'bool')
            return (
              <Field key={p.key} label={p.label}>
                <Switch checked={cur === true} label={p.label} onChange={(on) => setParam(p.key, on, false)} />
              </Field>
            )
          if (p.kind === 'color')
            return (
              <Field key={p.key} label={p.label}>
                <ColorInput value={typeof cur === 'string' ? cur : p.default} onChange={(c) => setParam(p.key, c, true)} />
              </Field>
            )
          return (
            <Field key={p.key} label={p.label}>
              <SelectInput<number> value={typeof cur === 'number' ? cur : p.default} options={p.options} onChange={(v) => setParam(p.key, v, false)} />
            </Field>
          )
        })}
        <div className="lci-btnrow" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="lci-tbtn lci-tbtn--primary"
            data-testid="inspector-transition-apply-all"
            onClick={() => run(applyTransitionToAll, { trackId: tr.trackId, type: tr.type, duration: tr.duration }, 'Apply transition to all')}
          >
            Apply to all
          </button>
        </div>
      </Section>
      <Section title="Type">
        {TRANSITION_CATEGORIES.map((cat) => (
          <div key={cat}>
            <div className="lci-cat">{cat}</div>
            <TileGrid
              small
              items={TRANSITIONS.filter((x) => x.category === cat).map((x) => ({ id: x.id, label: x.name }))}
              value={tr.type}
              onPick={(id) => {
                if (id !== tr.type) {
                  run(
                    updateTransition,
                    { transitionId: tr.id, patch: { type: id, params: defaultTransitionParams(id), ease: getTransition(id)?.defaultEase ?? 'linear' } },
                    'Change transition',
                  )
                }
              }}
            />
          </div>
        ))}
      </Section>
    </>
  )
}
