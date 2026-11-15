// DOM track headers (SPEC §13.2): type glyph, name, lock / hide / mute; main track "Main" + Cover tile.
import { type MouseEvent as ReactMouseEvent } from 'react'
import {
  AudioLines,
  Eye,
  EyeOff,
  Film,
  Lock,
  LockOpen,
  Palette,
  Pencil,
  SlidersHorizontal,
  Sparkles,
  Sticker,
  Type,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react'
import type { Track, TrackKind } from '../../../shared/model/types'
import { setTrackFlags, deleteClips } from '../../../shared/commands/index'
import { openContextMenu } from '../common'
import { useProjectStore } from '../../store/project'
import { useMediaStore } from '../../store/media'
import { RULER_H, type Layout } from './layout'

const GLYPHS: Record<TrackKind, LucideIcon> = {
  video: Film,
  text: Type,
  sticker: Sticker,
  effect: Sparkles,
  filter: Palette,
  adjustment: SlidersHorizontal,
  audio: AudioLines,
}

const VISUAL: ReadonlySet<TrackKind> = new Set(['video', 'text', 'sticker', 'effect', 'filter', 'adjustment'])

function flag(track: Track, patch: { locked?: boolean; hidden?: boolean; muted?: boolean; height?: 'S' | 'M' | 'L' }, label: string): void {
  useProjectStore.getState().apply(setTrackFlags, { trackId: track.id, ...patch }, label)
}

function CoverTile() {
  const firstAsset = useProjectStore((s) => {
    const p = s.project
    if (!p) return null
    const main = p.tracks[p.visualTrackOrder[0]]
    const first = main?.clipIds[0] ? p.clips[main.clipIds[0]] : undefined
    return first && (first.type === 'video' || first.type === 'image') ? first.assetId : null
  })
  const sheet = useMediaStore((s) => (firstAsset ? (s.thumbs?.[firstAsset]?.[0] ?? s.derived?.[firstAsset]?.thumbs?.[0] ?? null) : null))
  const k = sheet ? 40 / Math.max(1, sheet.tileH) : 1
  const style = sheet?.urls[0]
    ? {
        backgroundImage: `url("${sheet.urls[0]}")`,
        backgroundSize: `${sheet.cols * sheet.tileW * k}px ${sheet.rows * sheet.tileH * k}px`,
        backgroundPosition: `${-Math.max(0, sheet.tileW * k - 40) / 2}px 0`,
      }
    : undefined
  return (
    <button type="button" className="lc-tl-cover" style={style} title="Cover" aria-label="Cover">
      <Pencil size={11} strokeWidth={2} />
      <span>Cover</span>
    </button>
  )
}

function Header({ track, h }: { track: Track; h: number }) {
  const Glyph = GLYPHS[track.kind] ?? Film
  const canHide = VISUAL.has(track.kind)
  const canMute = track.kind === 'video' || track.kind === 'audio'
  const compact = h < 30

  const onContext = (e: ReactMouseEvent) => {
    e.preventDefault()
    openContextMenu(e, [
      { type: 'header', label: 'Track height' },
      { label: 'Small', checked: track.height === 'S', onSelect: () => flag(track, { height: 'S' }, 'Track height') },
      { label: 'Medium', checked: track.height === 'M', onSelect: () => flag(track, { height: 'M' }, 'Track height') },
      { label: 'Large', checked: track.height === 'L', onSelect: () => flag(track, { height: 'L' }, 'Track height') },
      'separator',
      {
        label: 'Delete track',
        danger: true,
        disabled: track.isMain,
        onSelect: () => {
          if (track.clipIds.length && !window.confirm(`Delete "${track.name}" and its ${track.clipIds.length} clip(s)?`)) return
          if (track.clipIds.length) useProjectStore.getState().apply(deleteClips, { clipIds: [...track.clipIds] }, 'Delete track')
        },
      },
    ])
  }

  return (
    <div className={`lc-tl-header${track.isMain ? ' lc-tl-header--main' : ''}`} style={{ height: h }} onContextMenu={onContext}>
      {track.isMain && h >= 44 ? <CoverTile /> : <Glyph className="lc-tl-header__glyph" size={14} strokeWidth={1.75} />}
      <div className={h >= 44 ? 'lc-tl-header__col' : 'lc-tl-header__line'}>
      <span className="lc-tl-header__name">{compact && !track.isMain ? '' : track.isMain ? 'Main' : track.name}</span>
      <span className="lc-tl-header__btns">
        <button
          type="button"
          className={`lc-tl-hbtn${track.locked ? ' is-on' : ''}`}
          title={track.locked ? 'Unlock track' : 'Lock track'}
          aria-label={track.locked ? 'Unlock track' : 'Lock track'}
          onClick={() => flag(track, { locked: !track.locked }, track.locked ? 'Unlock track' : 'Lock track')}
        >
          {track.locked ? <Lock size={12} /> : <LockOpen size={12} />}
        </button>
        {canHide && (
          <button
            type="button"
            className={`lc-tl-hbtn${track.hidden ? ' is-on' : ''}`}
            title={track.hidden ? 'Show track' : 'Hide track'}
            aria-label={track.hidden ? 'Show track' : 'Hide track'}
            onClick={() => flag(track, { hidden: !track.hidden }, track.hidden ? 'Show track' : 'Hide track')}
          >
            {track.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
          </button>
        )}
        {canMute && (
          <button
            type="button"
            className={`lc-tl-hbtn${track.muted ? ' is-on' : ''}`}
            title={track.muted ? 'Unmute track' : 'Mute track'}
            aria-label={track.muted ? 'Unmute track' : 'Mute track'}
            onClick={() => flag(track, { muted: !track.muted }, track.muted ? 'Unmute track' : 'Mute track')}
          >
            {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </button>
        )}
      </span>
      </div>
    </div>
  )
}

export function TrackHeaders({ layout, scrollY }: { layout: Layout; scrollY: number }) {
  return (
    <div className="lc-tl-headers">
      <div className="lc-tl-headers__ruler" style={{ height: RULER_H }} />
      <div className="lc-tl-headers__rows">
        {layout.rows.map((row) => (
          <div key={row.track.id} className="lc-tl-headers__slot" style={{ top: row.y - scrollY, height: row.h }}>
            <Header track={row.track} h={row.h} />
          </div>
        ))}
      </div>
    </div>
  )
}
