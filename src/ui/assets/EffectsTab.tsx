import { useMemo, type CSSProperties } from 'react'
import { EFFECT_CATEGORIES, EFFECTS, type EffectDef } from '../../../shared/catalog'
import { useProjectStore } from '../../store/project'
import { applyEffect, DND } from './actions'
import { matchesQuery } from './format'
import { Card, EmptyHint, SearchField, Section, SubNav, TabLayout } from './parts'
import { useAssetPanelStore } from './panelState'
import { EFFECT_ANIM, EFFECT_FILTER_HINT } from './previews'
import { useSampleStill, useSelectedClipIds } from './useSample'

export function EffectsTab() {
  const active = useAssetPanelStore((s) => s.subNav.effects ?? 'all')
  const setSubNav = useAssetPanelStore((s) => s.setSubNav)
  const query = useAssetPanelStore((s) => s.query.effects ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)
  const sample = useSampleStill()
  const selectedIds = useSelectedClipIds()
  // Effect types on the selected clip, joined so the selector returns a primitive.
  const appliedKey = useProjectStore((s) => {
    const p = s.project
    if (!p) return ''
    for (const id of selectedIds) {
      const c = p.clips[id]
      if (c && (c.type === 'video' || c.type === 'image')) return c.effects.map((e) => e.type).join('|')
      if (c && c.type === 'effect') return c.effect.type
    }
    return ''
  })
  const applied = useMemo(() => new Set(appliedKey ? appliedKey.split('|') : []), [appliedKey])

  const groups = useMemo(() => {
    const cats = active === 'all' || query ? EFFECT_CATEGORIES : EFFECT_CATEGORIES.filter((c) => c === active)
    return cats
      .map((cat) => ({ cat, items: EFFECTS.filter((e) => e.category === cat && matchesQuery(query, e.name, e.id, e.category, effectKeywords(e.id))) }))
      .filter((g) => g.items.length > 0)
  }, [active, query])

  const subNav = [{ id: 'all', label: 'All' }, ...EFFECT_CATEGORIES.map((c) => ({ id: c, label: c }))]

  return (
    <TabLayout
      testId="asset-tab-effects"
      subNav={<SubNav items={subNav} active={active} onSelect={(id) => setSubNav('effects', id)} />}
      toolbar={
        <div className="lc-assets__toolbar-row">
          <SearchField value={query} onChange={(v) => setQuery('effects', v)} placeholder="Search effects" />
        </div>
      }
    >
      {groups.length === 0 && <EmptyHint>No effects match.</EmptyHint>}
      {groups.map((g) => (
        <Section key={g.cat} title={g.cat}>
          <div className="lc-ap-grid">
            {g.items.map((e) => (
              <EffectCard key={e.id} def={e} sample={sample} applied={applied.has(e.id)} />
            ))}
          </div>
        </Section>
      ))}
    </TabLayout>
  )
}

/** Extra search words (e.g. "vintage" finds the retro effects, as in the CapCut workflow). */
function effectKeywords(id: string): string {
  switch (id) {
    case 'vhs':
      return 'vintage retro tv vhs old'
    case 'old-film':
      return 'vintage retro film old'
    case 'grain':
      return 'vintage noise film'
    case 'glitch':
    case 'rgb-split':
      return 'glitch digital chromatic'
    case 'flash':
    case 'bw-flash':
      return 'flash strobe light'
    case 'bloom':
      return 'glow bloom light'
    default:
      return ''
  }
}

function EffectCard({ def, sample, applied }: { def: EffectDef; sample: CSSProperties | null; applied: boolean }) {
  const anim = EFFECT_ANIM[def.category] ?? ''
  return (
    <Card
      label={def.name}
      title={`${def.name} · click to apply to the selected clip, or add an effect clip at the playhead`}
      thumbClassName="lc-ap-fx-thumb"
      thumb={
        <span className={`lc-ap-preview-sample lc-ap-scene lc-ap-fx-anim ${anim}`} style={{ filter: EFFECT_FILTER_HINT[def.id] ?? 'none' }} aria-hidden>
          {sample && <span className="lc-ap-preview-image" style={sample} />}
        </span>
      }
      onAdd={() => applyEffect(def.id, def.name)}
      drag={{ type: DND.effect, payload: { effectType: def.id } }}
      selected={applied}
      testId={`effect-card-${def.id}`}
    />
  )
}
