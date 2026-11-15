import { addTextAtPlayhead, DND } from './actions'
import { matchesQuery } from './format'
import { Card, EmptyHint, SearchField, Section, SubNav, TabLayout } from './parts'
import { useAssetPanelStore } from './panelState'
import { previewCss, TEXT_PRESETS } from './textPresets'

const SUBNAV = [
  { id: 'all', label: 'Add text' },
  { id: 'default', label: 'Default' },
  { id: 'presets', label: 'Presets' },
]

export function TextTab() {
  const active = useAssetPanelStore((s) => s.subNav.text ?? 'all')
  const setSubNav = useAssetPanelStore((s) => s.setSubNav)
  const query = useAssetPanelStore((s) => s.query.text ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)
  const presets = TEXT_PRESETS.filter((p) => matchesQuery(query, p.name, p.id))
  const showDefault = active !== 'presets' && matchesQuery(query, 'default text')
  const showPresets = active !== 'default'

  return (
    <TabLayout
      testId="asset-tab-text"
      subNav={<SubNav items={SUBNAV} active={active} onSelect={(id) => setSubNav('text', id)} />}
      toolbar={
        <div className="lc-assets__toolbar-row">
          <SearchField value={query} onChange={(v) => setQuery('text', v)} placeholder="Search text styles" />
        </div>
      }
    >
      {showDefault && (
        <Section title="Default">
          <div className="lc-ap-grid">
            <Card
              label="Default text"
              thumbClassName="lc-ap-text-thumb"
              thumb={<span className="lc-ap-text-thumb__sample" style={{ fontWeight: 600 }}>Default text</span>}
              onAdd={() => addTextAtPlayhead()}
              drag={{ type: DND.text, payload: {} }}
              testId="text-card-default"
            />
          </div>
        </Section>
      )}
      {showPresets && presets.length > 0 && (
        <Section title="Presets">
          <div className="lc-ap-grid">
            {presets.map((p) => (
              <Card
                key={p.id}
                label={p.name}
                thumbClassName="lc-ap-text-thumb"
                thumb={
                  <span className="lc-ap-text-thumb__sample" style={previewCss(p.style)}>
                    Text
                  </span>
                }
                onAdd={() => addTextAtPlayhead(p.style)}
                drag={{ type: DND.text, payload: { style: p.style } }}
                testId={`text-card-${p.id}`}
              />
            ))}
          </div>
        </Section>
      )}
      {!showDefault && (!showPresets || presets.length === 0) && <EmptyHint>No text styles match.</EmptyHint>}
    </TabLayout>
  )
}
