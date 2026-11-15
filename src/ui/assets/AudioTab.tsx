import { useMemo } from 'react'
import { Music, Plus, Upload } from 'lucide-react'
import type { MediaAsset } from '../../../shared/model/types'
import { addAssetAtPlayhead, DND, importMediaDialog, removeAssetFromProject, setDragPayload } from './actions'
import { openContextMenu } from '../common'
import { formatDuration, matchesQuery } from './format'
import { EmptyHint, SearchField, SubNav, TabLayout } from './parts'
import { ImportDropBox, useAssets, useUsedAssetIds } from './MediaTab'
import { useAssetPanelStore } from './panelState'

export function AudioTab() {
  const assets = useAssets()
  const used = useUsedAssetIds()
  const query = useAssetPanelStore((s) => s.query.audio ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)
  const audio = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'audio' && matchesQuery(query, a.name))
        .sort((a, b) => a.importedAt.localeCompare(b.importedAt)),
    [assets, query],
  )
  const hasAny = assets.some((a) => a.kind === 'audio')

  return (
    <TabLayout
      testId="asset-tab-audio"
      subNav={<SubNav items={[{ id: 'music', label: 'Music' }]} active="music" onSelect={() => undefined} />}
      toolbar={
        <div className="lc-assets__toolbar-row">
          <button type="button" className="lc-ap-btn lc-ap-btn--primary" onClick={() => void importMediaDialog('audio')}>
            <Upload size={14} strokeWidth={1.75} />
            Import
          </button>
          <SearchField value={query} onChange={(v) => setQuery('audio', v)} placeholder="Search songs" />
        </div>
      }
    >
      {!hasAny ? (
        <ImportDropBox kind="audio" label="Import audio" hint="MP3, WAV, FLAC, M4A, OGG · Drag files here" />
      ) : audio.length === 0 ? (
        <EmptyHint>No audio matches.</EmptyHint>
      ) : (
        <div className="lc-ap-audio-list">
          {audio.map((a) => (
            <AudioRow key={a.id} asset={a} used={used.has(a.id)} />
          ))}
        </div>
      )}
    </TabLayout>
  )
}

function AudioRow({ asset, used }: { asset: MediaAsset; used: boolean }) {
  const add = () => addAssetAtPlayhead(asset.id)
  const meta = [asset.audio ? `${Math.round(asset.audio.sampleRate / 100) / 10} kHz` : null, formatDuration(asset.duration)]
    .filter(Boolean)
    .join(' · ')
  return (
    <div
      className="lc-ap-audio-row"
      role="button"
      tabIndex={0}
      draggable
      title={asset.name}
      data-testid={`audio-row-${asset.id}`}
      onDragStart={(e) => setDragPayload(e, DND.asset, { assetId: asset.id })}
      onDoubleClick={add}
      onContextMenu={(e) =>
        openContextMenu(e, [
          { label: 'Add at playhead', onSelect: add },
          '-',
          { label: used ? 'Remove from project (in use)' : 'Remove from project', danger: true, disabled: used, onSelect: () => removeAssetFromProject(asset.id) },
        ])
      }
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          add()
        }
      }}
    >
      <span className="lc-ap-audio-row__art">
        <Music size={16} strokeWidth={1.75} />
      </span>
      <span className="lc-ap-audio-row__text">
        <span className="lc-ap-audio-row__title">{asset.name}</span>
        <span className="lc-ap-audio-row__meta">
          {used && <span className="lc-ap-audio-row__added">Added</span>}
          {meta}
        </span>
      </span>
      <button
        type="button"
        className="lc-ap-audio-row__add"
        aria-label={`Add ${asset.name} at playhead`}
        title="Add at playhead"
        onClick={(e) => {
          e.stopPropagation()
          if (e.detail <= 1) add()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Plus size={14} strokeWidth={2.25} />
      </button>
    </div>
  )
}
