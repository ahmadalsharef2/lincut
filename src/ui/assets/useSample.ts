import { useMemo, type CSSProperties } from 'react'
import type { ID } from '../../../shared/model/types'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { useMediaStore } from '../../store/media'
import { assetStillStyle } from './thumbs'

const EMPTY: ID[] = []

/** Ids of the selected clips (stable reference). */
export function useSelectedClipIds(): ID[] {
  return useEditorStore((s) => s.selection?.clipIds ?? EMPTY)
}

/**
 * Background for filter/effect thumbnails: the selected video/image clip's still, else the first
 * visual asset's still, else null (the caller shows the built-in gradient scene).
 */
export function useSampleStill(): CSSProperties | null {
  const selectedIds = useSelectedClipIds()
  const project = useProjectStore((s) => s.project)
  const thumbs = useMediaStore((s) => s.thumbs)
  const derived = useMediaStore((s) => s.derived)
  return useMemo(() => {
    if (!project) return null
    const candidates: ID[] = []
    for (const id of selectedIds) {
      const c = project.clips[id]
      if (c && (c.type === 'video' || c.type === 'image')) candidates.push(c.assetId)
    }
    for (const a of Object.values(project.assets)) if (a.kind !== 'audio') candidates.push(a.id)
    for (const id of candidates) {
      const asset = project.assets[id]
      if (!asset) continue
      const style = assetStillStyle(asset, thumbs[id] ?? derived[id]?.thumbs)
      if (style) return style
    }
    return null
  }, [project, selectedIds, thumbs, derived])
}
