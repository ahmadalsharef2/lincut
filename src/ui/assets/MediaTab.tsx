import { useMemo, useState, type MouseEvent } from 'react'
import { AudioLines, Film, Image as ImageIcon, LayoutGrid, List, Plus, Upload } from 'lucide-react'
import type { Clip, ID, MediaAsset } from '../../../shared/model/types'
import type { MediaDerived, ThumbSheet } from '../../../shared/ipc'
import { useProjectStore } from '../../store/project'
import { useMediaStore } from '../../store/media'
import { addAssetAtPlayhead, appendAssetToMain, DND, importMediaDialog, removeAssetFromProject, setDragPayload } from './actions'
import { openContextMenu } from '../common'
import { formatDuration, matchesQuery } from './format'
import { Card, Chip, EmptyHint, SearchField, SubNav, TabLayout } from './parts'
import { assetStillStyle, pickSheet, tileStyle } from './thumbs'
import { useAssetPanelStore, type MediaKindFilter, type MediaSort } from './panelState'

const EMPTY_ASSETS: Record<ID, MediaAsset> = {}
const EMPTY_CLIPS: Record<ID, Clip> = {}

/** Asset ids referenced by any clip (media clips and image stickers). */
export function useUsedAssetIds(): Set<ID> {
  const clips = useProjectStore((s) => s.project?.clips ?? EMPTY_CLIPS)
  return useMemo(() => {
    const used = new Set<ID>()
    for (const c of Object.values(clips)) {
      if (c.type === 'video' || c.type === 'image' || c.type === 'audio') used.add(c.assetId)
      else if (c.type === 'sticker' && c.source.kind === 'image') used.add(c.source.assetId)
    }
    return used
  }, [clips])
}

export function useAssets(): MediaAsset[] {
  const assets = useProjectStore((s) => s.project?.assets ?? EMPTY_ASSETS)
  return useMemo(() => Object.values(assets), [assets])
}

const KIND_CHIPS: { id: MediaKindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'image', label: 'Image' },
]

function sortAssets(list: MediaAsset[], sort: MediaSort): MediaAsset[] {
  const out = [...list]
  if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  else if (sort === 'duration') out.sort((a, b) => b.duration - a.duration)
  else out.sort((a, b) => a.importedAt.localeCompare(b.importedAt))
  return out
}

export function MediaTab() {
  const assets = useAssets()
  const used = useUsedAssetIds()
  const derived = useMediaStore((s) => s.derived)
  const thumbs = useMediaStore((s) => s.thumbs)
  const query = useAssetPanelStore((s) => s.query.media ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)
  const kind = useAssetPanelStore((s) => s.mediaKind)
  const setKind = useAssetPanelStore((s) => s.setMediaKind)
  const sort = useAssetPanelStore((s) => s.mediaSort)
  const setSort = useAssetPanelStore((s) => s.setMediaSort)
  const view = useAssetPanelStore((s) => s.mediaView)
  const setView = useAssetPanelStore((s) => s.setMediaView)
  const [selectedId, setSelectedId] = useState<ID | null>(null)

  const visible = useMemo(
    () => sortAssets(assets.filter((a) => (kind === 'all' || a.kind === kind) && matchesQuery(query, a.name)), sort),
    [assets, kind, query, sort],
  )

  const toolbar = (
    <>
      <div className="lc-assets__toolbar-row">
        <button type="button" className="lc-ap-btn lc-ap-btn--primary" onClick={() => void importMediaDialog()} data-testid="asset-import">
          <Upload size={14} strokeWidth={1.75} />
          Import
        </button>
        <SearchField value={query} onChange={(v) => setQuery('media', v)} placeholder="Search media" />
        <span className="lc-ap-viewtoggle" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'grid'} aria-label="Grid view" title="Grid view" onClick={() => setView('grid')}>
            <LayoutGrid size={14} strokeWidth={1.75} />
          </button>
          <button type="button" aria-pressed={view === 'list'} aria-label="List view" title="List view" onClick={() => setView('list')}>
            <List size={14} strokeWidth={1.75} />
          </button>
        </span>
      </div>
      {assets.length > 0 && (
        <div className="lc-assets__toolbar-row">
          {KIND_CHIPS.map((c) => (
            <Chip key={c.id} active={kind === c.id} onClick={() => setKind(c.id)}>
              {c.label}
            </Chip>
          ))}
          <select className="lc-assets__sort" value={sort} onChange={(e) => setSort(e.target.value as MediaSort)} aria-label="Sort media">
            <option value="date">Date added</option>
            <option value="name">Name</option>
            <option value="duration">Duration</option>
          </select>
        </div>
      )}
    </>
  )

  return (
    <TabLayout
      testId="asset-tab-media"
      subNav={<SubNav items={[{ id: 'local', label: 'Local' }]} active="local" onSelect={() => undefined} />}
      toolbar={toolbar}
    >
      {assets.length === 0 ? (
        <ImportDropBox />
      ) : visible.length === 0 ? (
        <EmptyHint>No media matches.</EmptyHint>
      ) : view === 'list' ? (
        <div className="lc-ap-audio-list">
          {visible.map((a) => (
            <MediaRow
              key={a.id}
              asset={a}
              used={used.has(a.id)}
              derived={derived[a.id]}
              sheets={thumbs[a.id] ?? derived[a.id]?.thumbs}
            />
          ))}
        </div>
      ) : (
        <div className="lc-ap-grid">
          {visible.map((a) => (
            <MediaCard
              key={a.id}
              asset={a}
              used={used.has(a.id)}
              derived={derived[a.id]}
              sheets={thumbs[a.id] ?? derived[a.id]?.thumbs}
              selected={selectedId === a.id}
              onSelect={() => setSelectedId(a.id)}
            />
          ))}
        </div>
      )}
    </TabLayout>
  )
}

export function ImportDropBox({ kind = 'any', label = 'Import media', hint = 'Videos, audio and images · Drag files here or press Ctrl+I' }: { kind?: 'any' | 'audio'; label?: string; hint?: string }) {
  return (
    <button type="button" className="lc-ap-dropbox" onClick={() => void importMediaDialog(kind)} data-testid="asset-dropbox">
      <span className="lc-ap-dropbox__icon">
        <Plus size={18} strokeWidth={2} />
      </span>
      <span className="lc-ap-dropbox__title">{label}</span>
      <span className="lc-ap-dropbox__hint">{hint}</span>
    </button>
  )
}

function mediaMenu(asset: MediaAsset, used: boolean, add: () => void) {
  return [
    { label: 'Add at playhead', onSelect: add },
    asset.kind !== 'audio' && { label: 'Append to main track', onSelect: () => appendAssetToMain(asset.id) },
    '-' as const,
    {
      label: used ? 'Remove from project (in use)' : 'Remove from project',
      danger: true,
      disabled: used,
      onSelect: () => removeAssetFromProject(asset.id),
    },
  ]
}

function preparingLabel(derived: MediaDerived | undefined): string | null {
  const preview = derived?.preview
  if (derived?.missing) return 'Missing'
  if (preview && preview.source === 'transcode' && (preview.status === 'queued' || preview.status === 'running')) {
    return `Preparing ${Math.round(preview.progress * 100)}%`
  }
  return null
}

function MediaRow({ asset, used, derived, sheets }: { asset: MediaAsset; used: boolean; derived: MediaDerived | undefined; sheets: ThumbSheet[] | undefined }) {
  const still = assetStillStyle(asset, sheets, 64, 36)
  const add = () => addAssetAtPlayhead(asset.id)
  const status = preparingLabel(derived)
  const meta = [
    asset.kind === 'video' ? 'Video' : asset.kind === 'image' ? 'Image' : 'Audio',
    asset.video && asset.kind !== 'audio' ? `${asset.video.width}×${asset.video.height}` : null,
    asset.kind !== 'image' ? formatDuration(asset.duration) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div
      className="lc-ap-audio-row"
      role="button"
      tabIndex={0}
      draggable
      title={asset.name}
      data-testid={`asset-row-${asset.id}`}
      onDragStart={(e) => setDragPayload(e, DND.asset, { assetId: asset.id })}
      onDoubleClick={add}
      onContextMenu={(e) => openContextMenu(e, mediaMenu(asset, used, add))}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          add()
        }
      }}
    >
      <span className="lc-ap-audio-row__art lc-ap-audio-row__art--thumb" style={still ?? undefined}>
        {!still && (asset.kind === 'audio' ? <AudioLines size={16} /> : asset.kind === 'image' ? <ImageIcon size={16} /> : <Film size={16} />)}
      </span>
      <span className="lc-ap-audio-row__text">
        <span className="lc-ap-audio-row__title">{asset.name}</span>
        <span className="lc-ap-audio-row__meta">
          {used && <span className="lc-ap-audio-row__added">Added</span>}
          {status ? <span className={derived?.missing ? 'lc-ap-audio-row__missing' : undefined}>{status}</span> : meta}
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

interface MediaCardProps {
  asset: MediaAsset
  used: boolean
  derived: MediaDerived | undefined
  sheets: ThumbSheet[] | undefined
  selected: boolean
  onSelect: () => void
}

function MediaCard({ asset, used, derived, sheets, selected, onSelect }: MediaCardProps) {
  const [scrub, setScrub] = useState<number | null>(null)
  const sheet = asset.kind === 'video' ? pickSheet(sheets) : null
  const still = scrub !== null && sheet ? tileStyle(sheet, scrub) : assetStillStyle(asset, sheets)

  const preview = derived?.preview
  const preparing = !!preview && preview.source === 'transcode' && (preview.status === 'queued' || preview.status === 'running')
  const failed = !!preview && preview.status === 'error'
  const missing = !!derived?.missing

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!sheet || sheet.count < 2) return
    const r = e.currentTarget.getBoundingClientRect()
    const frac = Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width))
    setScrub(Math.floor(frac * sheet.count))
  }

  const add = () => addAssetAtPlayhead(asset.id)
  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    onSelect()
    openContextMenu(e, mediaMenu(asset, used, add))
  }

  return (
    <Card
      onContextMenu={onContextMenu}
      label={asset.name}
      title={`${asset.name}${asset.video ? ` · ${asset.video.width}×${asset.video.height}` : ''}`}
      thumbStyle={still ?? undefined}
      thumbClassName={still ? undefined : `lc-ap-media-thumb--${asset.kind}`}
      thumb={
        !still ? (
          <span className="lc-ap-card__glyph">
            {asset.kind === 'audio' ? <AudioLines size={22} strokeWidth={1.5} /> : <Film size={20} strokeWidth={1.5} />}
          </span>
        ) : null
      }
      overlays={
        <>
          {used && <span className="lc-ap-badge lc-ap-badge--added">Added</span>}
          {asset.kind !== 'image' && asset.duration > 0 && <span className="lc-ap-badge lc-ap-badge--duration">{formatDuration(asset.duration)}</span>}
          {missing ? (
            <span className="lc-ap-card__overlay lc-ap-card__overlay--missing">Missing</span>
          ) : preparing ? (
            <span className="lc-ap-card__overlay">Preparing {Math.round((preview?.progress ?? 0) * 100)}%</span>
          ) : failed ? (
            <span className="lc-ap-card__overlay lc-ap-card__overlay--missing" title={preview?.error ?? undefined}>
              Preview failed
            </span>
          ) : null}
        </>
      }
      onActivate={onSelect}
      onAdd={add}
      onDoubleClick={add}
      addLabel="Add to timeline at playhead"
      drag={{ type: DND.asset, payload: { assetId: asset.id } }}
      selected={selected}
      testId={`asset-card-${asset.id}`}
      onThumbMouseMove={onMove}
      onThumbMouseLeave={() => setScrub(null)}
    />
  )
}
