import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { Clip, EffectInstance, EffectParamValue, Project, Ticks } from '../../../../shared/model/types'
import { addEffectToClip, applyFilterToClip, removeEffectFromClip, reorderEffect } from '../../../../shared/commands/index'
import { FILTERS, FILTER_CATEGORIES, getFilter } from '../../../../shared/catalog/filters'
import { EFFECTS, EFFECT_CATEGORIES, getEffect } from '../../../../shared/catalog/effects'
import type { ParamDef } from '../../../../shared/catalog/types'
import { ColorInput, Empty, Field, Section, SelectInput, Switch, TileGrid, type TileItem } from '../controls'
import { KeyRow, patchClips } from '../rows'
import { change, run } from '../gesture'
import { applyFilterToAll, patchMany, type ClipPatch } from '../cmds'

type MediaVisual = Extract<Clip, { type: 'video' | 'image' }>
type FilterClipT = Extract<Clip, { type: 'filter' }>
type EffectClipT = Extract<Clip, { type: 'effect' }>

interface Base {
  t: Ticks
  frame: Ticks
  project: Project
}

const filterTiles = (cat: string): TileItem[] =>
  FILTERS.filter((f) => f.category === cat).map((f) => ({
    id: f.id,
    label: f.name,
    swatch: `linear-gradient(135deg, ${f.swatch[0]}, ${f.swatch[1]})`,
  }))

function FilterGrid({ value, onPick, withNone }: { value: string | null; onPick: (id: string | null) => void; withNone: boolean }) {
  return (
    <div data-testid="inspector-filter-grid">
      {withNone && (
        <TileGrid small items={[{ id: 'none', label: 'None', swatch: 'var(--lc-bg-elevated)' }]} value={value ?? 'none'} onPick={() => onPick(null)} />
      )}
      {FILTER_CATEGORIES.map((cat) => (
        <div key={cat}>
          <div className="lci-cat">{cat}</div>
          <TileGrid small items={filterTiles(cat)} value={value} onPick={(id) => onPick(id)} />
        </div>
      ))}
    </div>
  )
}

/** Filter tab of a video/image clip. */
export function ClipFilterTab({ clip, t, frame }: Base & { clip: MediaVisual }) {
  const f = clip.filter
  return (
    <>
      {f && (
        <Section title={getFilter(f.presetId)?.name ?? 'Filter'} onReset={() => run(applyFilterToClip, { clipId: clip.id, presetId: null }, 'Remove filter')}>
          <KeyRow clips={[clip]} t={t} frame={frame} prop="filter.intensity" label="Intensity" min={0} max={100} unit="%" scale={100} def={0.8} />
        </Section>
      )}
      <FilterGrid
        withNone
        value={f?.presetId ?? null}
        onPick={(id) => run(applyFilterToClip, { clipId: clip.id, presetId: id }, id ? 'Apply filter' : 'Remove filter')}
      />
      {f && (
        <div className="lci-btnrow" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="lci-tbtn lci-tbtn--primary"
            onClick={() => run(applyFilterToAll, { presetId: f.presetId, intensity: f.intensity }, 'Apply filter to all')}
          >
            Apply to all
          </button>
        </div>
      )}
    </>
  )
}

/** Inspector of a filter clip (adjustment-layer scope). */
export function FilterClipTab({ clip, t, frame }: Base & { clip: FilterClipT }) {
  return (
    <>
      <Section title={getFilter(clip.filter.presetId)?.name ?? clip.filter.presetId}>
        <KeyRow clips={[clip]} t={t} frame={frame} prop="filter.intensity" label="Intensity" min={0} max={100} unit="%" scale={100} def={0.8} />
      </Section>
      <FilterGrid
        withNone={false}
        value={clip.filter.presetId}
        onPick={(id) => {
          if (id) patchClips([clip], () => ({ filter: { presetId: id }, name: getFilter(id)?.name ?? id }), 'Change filter')
        }}
      />
    </>
  )
}

function paramPatch(clip: Clip, instId: string, key: string, value: EffectParamValue): ClipPatch {
  if (clip.type === 'effect') return { effect: { params: { ...clip.effect.params, [key]: value } } }
  if (clip.type === 'video' || clip.type === 'image') {
    return { effects: clip.effects.map((e) => (e.id === instId ? { ...e, params: { ...e.params, [key]: value } } : e)) }
  }
  return {}
}

/** Parameter rows of one effect instance, from the catalog schema. */
export function EffectParams({ clip, inst, t, frame }: { clip: Clip; inst: EffectInstance; t: Ticks; frame: Ticks }) {
  const def = getEffect(inst.type)
  if (!def) return <Empty>Unknown effect “{inst.type}”</Empty>
  if (def.params.length === 0) return <div className="lci-subtle">No parameters</div>
  return (
    <>
      {def.params.map((p: ParamDef) => {
        if (p.kind === 'number') {
          return (
            <KeyRow
              key={p.key}
              clips={[clip]}
              t={t}
              frame={frame}
              prop={`effect.${inst.id}.${p.key}`}
              label={p.label}
              min={p.min}
              max={p.max}
              step={p.step ?? 1}
              unit={p.unit && p.unit.length <= 3 ? p.unit : ''}
              def={p.default}
            />
          )
        }
        const cur = inst.params[p.key] ?? p.default
        if (p.kind === 'bool') {
          return (
            <Field key={p.key} label={p.label}>
              <Switch
                checked={cur === true}
                label={p.label}
                onChange={(on) => run(patchMany, { patches: [{ clipId: clip.id, patch: paramPatch(clip, inst.id, p.key, on) }] }, p.label)}
              />
            </Field>
          )
        }
        if (p.kind === 'color') {
          return (
            <Field key={p.key} label={p.label}>
              <ColorInput
                value={typeof cur === 'string' ? cur : p.default}
                onChange={(c) =>
                  change(`${clip.id}|${inst.id}|${p.key}`, p.label, patchMany, { patches: [{ clipId: clip.id, patch: paramPatch(clip, inst.id, p.key, c) }] })
                }
              />
            </Field>
          )
        }
        return (
          <Field key={p.key} label={p.label}>
            <SelectInput<number>
              value={typeof cur === 'number' ? cur : p.default}
              options={p.options}
              onChange={(v) => run(patchMany, { patches: [{ clipId: clip.id, patch: paramPatch(clip, inst.id, p.key, v) }] }, p.label)}
            />
          </Field>
        )
      })}
    </>
  )
}

function AddEffect({ onAdd }: { onAdd: (type: string) => void }) {
  return (
    <select
      className="lci-select"
      value=""
      aria-label="Add effect"
      data-testid="inspector-add-effect"
      onChange={(e) => {
        if (e.target.value) onAdd(e.target.value)
      }}
    >
      <option value="">+ Add effect…</option>
      {EFFECT_CATEGORIES.map((cat) => (
        <optgroup key={cat} label={cat}>
          {EFFECTS.filter((fx) => fx.category === cat).map((fx) => (
            <option key={fx.id} value={fx.id}>
              {fx.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

/** Effects stack of a video/image clip. */
export function ClipEffectsTab({ clip, t, frame }: Base & { clip: MediaVisual }) {
  const [open, setOpen] = useState<string | null>(null)
  const list = clip.effects
  const setEnabled = (inst: EffectInstance, on: boolean) =>
    patchClips([clip], () => ({ effects: list.map((e) => (e.id === inst.id ? { ...e, enabled: on } : e)) }), on ? 'Enable effect' : 'Disable effect')
  return (
    <>
      <div className="lci-field">
        <Plus size={14} strokeWidth={1.75} />
        <AddEffect onAdd={(type) => run(addEffectToClip, { clipId: clip.id, effectType: type }, 'Add effect')} />
      </div>
      {list.length === 0 && <Empty>No effects on this clip. Add one above, or drop an effect from the Effects panel onto the clip.</Empty>}
      {list.map((inst, i) => {
        const def = getEffect(inst.type)
        const expanded = open === null ? i === list.length - 1 : open === inst.id
        return (
          <div key={inst.id} className={'lci-fx' + (inst.enabled ? '' : ' is-off')} data-testid="inspector-effect">
            <div className="lci-fx__head">
              <Switch checked={inst.enabled} label="Enable effect" onChange={(on) => setEnabled(inst, on)} />
              <button type="button" className="lci-section__title lci-fx__name" onClick={() => setOpen(expanded ? '' : inst.id)}>
                {def?.name ?? inst.type}
              </button>
              <button
                type="button"
                className="lci-icon-btn"
                title="Move up"
                disabled={i === 0}
                onClick={() => run(reorderEffect, { clipId: clip.id, effectId: inst.id, toIndex: i - 1 }, 'Reorder effects')}
              >
                <ArrowUp size={13} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="lci-icon-btn"
                title="Move down"
                disabled={i === list.length - 1}
                onClick={() => run(reorderEffect, { clipId: clip.id, effectId: inst.id, toIndex: i + 1 }, 'Reorder effects')}
              >
                <ArrowDown size={13} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="lci-icon-btn is-danger"
                title="Remove effect"
                onClick={() => run(removeEffectFromClip, { clipId: clip.id, effectId: inst.id }, 'Remove effect')}
              >
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </div>
            {expanded && <EffectParams clip={clip} inst={inst} t={t} frame={frame} />}
          </div>
        )
      })}
    </>
  )
}

/** Inspector of an effect clip (scope: everything below). */
export function EffectClipTab({ clip, t, frame }: Base & { clip: EffectClipT }) {
  const def = getEffect(clip.effect.type)
  return (
    <Section
      title={def?.name ?? clip.effect.type}
      testId="inspector-effect-clip"
      onReset={
        def
          ? () => {
              const params: Record<string, EffectParamValue> = {}
              for (const p of def.params) params[p.key] = p.default
              patchClips([clip], () => ({ effect: { params } }), 'Reset effect')
            }
          : undefined
      }
    >
      <EffectParams clip={clip} inst={clip.effect} t={t} frame={frame} />
    </Section>
  )
}
