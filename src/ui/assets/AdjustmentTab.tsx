import { SlidersHorizontal } from 'lucide-react'
import { addAdjustmentAtPlayhead, DND } from './actions'
import { Card, Section, SubNav, TabLayout } from './parts'

export function AdjustmentTab() {
  return (
    <TabLayout testId="asset-tab-adjustment" subNav={<SubNav items={[{ id: 'custom', label: 'Custom' }]} active="custom" onSelect={() => undefined} />}>
      <Section title="Custom">
        <div className="lc-ap-grid">
          <Card
            label="Adjustment layer"
            title="Add an adjustment layer at the playhead (affects every track below it)"
            thumbClassName="lc-ap-adjust-thumb"
            thumb={
              <span className="lc-ap-adjust-thumb__inner">
                <SlidersHorizontal size={18} strokeWidth={1.75} />
                <span>Adjustment</span>
              </span>
            }
            onAdd={addAdjustmentAtPlayhead}
            drag={{ type: DND.adjustment, payload: {} }}
            testId="adjustment-card"
          />
        </div>
        <p className="lc-assets__note">
          An adjustment layer applies colour adjustments (exposure, contrast, saturation, temperature…) to everything below it on the timeline. Edit it in the
          inspector.
        </p>
      </Section>
    </TabLayout>
  )
}
