import { useMemo } from 'react'
import { TRANSITION_CATEGORIES, TRANSITIONS, type TransitionDef } from '../../../shared/catalog'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { applyTransition, DND } from './actions'
import { matchesQuery } from './format'
import { Card, EmptyHint, SearchField, Section, SubNav, TabLayout } from './parts'
import { useAssetPanelStore } from './panelState'
import { transitionAnim } from './previews'

export function TransitionsTab() {
  const active = useAssetPanelStore((s) => s.subNav.transitions ?? 'all')
  const setSubNav = useAssetPanelStore((s) => s.setSubNav)
  const query = useAssetPanelStore((s) => s.query.transitions ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)
  const selectedTransitionId = useEditorStore((s) => s.selection?.transitionId ?? null)
  const selectedType = useProjectStore((s) => (selectedTransitionId ? (s.project?.transitions[selectedTransitionId]?.type ?? null) : null))

  const groups = useMemo(() => {
    const cats = active === 'all' || query ? TRANSITION_CATEGORIES : TRANSITION_CATEGORIES.filter((c) => c === active)
    return cats
      .map((cat) => ({ cat, items: TRANSITIONS.filter((t) => t.category === cat && matchesQuery(query, t.name, t.id, t.category)) }))
      .filter((g) => g.items.length > 0)
  }, [active, query])

  const subNav = [{ id: 'all', label: 'All' }, ...TRANSITION_CATEGORIES.map((c) => ({ id: c, label: c }))]

  return (
    <TabLayout
      testId="asset-tab-transitions"
      subNav={<SubNav items={subNav} active={active} onSelect={(id) => setSubNav('transitions', id)} />}
      toolbar={
        <div className="lc-assets__toolbar-row">
          <SearchField value={query} onChange={(v) => setQuery('transitions', v)} placeholder="Search transitions" />
        </div>
      }
    >
      <p className="lc-assets__note lc-assets__note--top">Click to add at the cut nearest the playhead, or drag onto a cut between two clips.</p>
      {groups.length === 0 && <EmptyHint>No transitions match.</EmptyHint>}
      {groups.map((g) => (
        <Section key={g.cat} title={g.cat}>
          <div className="lc-ap-grid">
            {g.items.map((t) => (
              <TransitionCard key={t.id} def={t} applied={selectedType === t.id} />
            ))}
          </div>
        </Section>
      ))}
    </TabLayout>
  )
}

function TransitionCard({ def, applied }: { def: TransitionDef; applied: boolean }) {
  return (
    <Card
      label={def.name}
      title={`${def.name} · click to add at the cut nearest the playhead`}
      thumbClassName="lc-ap-tr-thumb"
      thumb={
        <span className={`lc-ap-tr lc-ap-tr--${transitionAnim(def.id)}`} aria-hidden>
          <span className="lc-ap-tr__a">A</span>
          <span className="lc-ap-tr__b">B</span>
        </span>
      }
      onAdd={() => applyTransition(def.id, def.name)}
      drag={{ type: DND.transition, payload: { type: def.id } }}
      selected={applied}
      testId={`transition-card-${def.id}`}
    />
  )
}
