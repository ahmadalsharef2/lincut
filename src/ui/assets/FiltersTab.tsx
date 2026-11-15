import { useMemo, type CSSProperties } from 'react'
import { FILTER_CATEGORIES, FILTERS, type FilterDef } from '../../../shared/catalog'
import { useProjectStore } from '../../store/project'
import { applyFilter, DND } from './actions'
import { matchesQuery } from './format'
import { Card, EmptyHint, SearchField, Section, SubNav, TabLayout } from './parts'
import { useAssetPanelStore } from './panelState'
import { filterCss, filterOverlay } from './previews'
import { useSampleStill, useSelectedClipIds } from './useSample'

export function FiltersTab() {
  const active = useAssetPanelStore((s) => s.subNav.filters ?? 'all')
  const setSubNav = useAssetPanelStore((s) => s.setSubNav)
  const query = useAssetPanelStore((s) => s.query.filters ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)
  const sample = useSampleStill()
  const selectedIds = useSelectedClipIds()
  const appliedId = useProjectStore((s) => {
    const p = s.project
    if (!p) return null
    for (const id of selectedIds) {
      const c = p.clips[id]
      if (c && (c.type === 'video' || c.type === 'image')) return c.filter?.presetId ?? null
      if (c && c.type === 'filter') return c.filter.presetId
    }
    return null
  })

  const groups = useMemo(() => {
    const cats = active === 'all' || query ? FILTER_CATEGORIES : FILTER_CATEGORIES.filter((c) => c === active)
    return cats
      .map((cat) => ({ cat, items: FILTERS.filter((f) => f.category === cat && matchesQuery(query, f.name, f.id, f.category)) }))
      .filter((g) => g.items.length > 0)
  }, [active, query])

  const subNav = [{ id: 'all', label: 'All' }, ...FILTER_CATEGORIES.map((c) => ({ id: c, label: c }))]

  return (
    <TabLayout
      testId="asset-tab-filters"
      subNav={<SubNav items={subNav} active={active} onSelect={(id) => setSubNav('filters', id)} />}
      toolbar={
        <div className="lc-assets__toolbar-row">
          <SearchField value={query} onChange={(v) => setQuery('filters', v)} placeholder="Search filters" />
        </div>
      }
    >
      {groups.length === 0 && <EmptyHint>No filters match.</EmptyHint>}
      {groups.map((g) => (
        <Section key={g.cat} title={g.cat}>
          <div className="lc-ap-grid">
            {g.items.map((f) => (
              <FilterCard key={f.id} def={f} sample={sample} applied={appliedId === f.id} />
            ))}
          </div>
        </Section>
      ))}
    </TabLayout>
  )
}

function FilterCard({ def, sample, applied }: { def: FilterDef; sample: CSSProperties | null; applied: boolean }) {
  const overlay = filterOverlay(def.params)
  return (
    <Card
      label={def.name}
      title={`${def.name} · click to apply to the selected clip, or add a filter clip at the playhead`}
      thumb={
        <>
          <span className="lc-ap-preview-sample lc-ap-scene" style={{ filter: filterCss(def.params) }} aria-hidden>
            {sample && <span className="lc-ap-preview-image" style={sample} />}
          </span>
          {overlay && <span className="lc-ap-preview-overlay" style={overlay} aria-hidden />}
          <span className="lc-ap-filter-swatch" style={{ background: `linear-gradient(90deg, ${def.swatch[0]}, ${def.swatch[1]})` }} aria-hidden />
        </>
      }
      onAdd={() => applyFilter(def.id, def.name)}
      drag={{ type: DND.filter, payload: { presetId: def.id } }}
      selected={applied}
      testId={`filter-card-${def.id}`}
    />
  )
}
