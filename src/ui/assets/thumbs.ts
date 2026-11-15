import type { CSSProperties } from 'react'
import type { ID, MediaAsset } from '../../../shared/model/types'
import type { ThumbSheet } from '../../../shared/ipc'

export const CARD_W = 104
export const CARD_H = 58

/** Prefer exact sheets, finest interval first (best for hover scrubbing). */
export function pickSheet(sheets: ThumbSheet[] | undefined): ThumbSheet | null {
  if (!sheets?.length) return null
  const usable = sheets.filter((s) => s.count > 0 && s.urls.length > 0 && s.tileW > 0 && s.tileH > 0)
  if (!usable.length) return null
  const exact = usable.filter((s) => !s.approx).sort((a, b) => a.every - b.every)
  return exact[0] ?? usable[0]
}

/** CSS background that shows tile `index` of a sprite sheet, cover-fitted into a boxW×boxH box. */
export function tileStyle(sheet: ThumbSheet, index: number, boxW = CARD_W, boxH = CARD_H): CSSProperties {
  const perSheet = Math.max(1, sheet.cols * sheet.rows)
  const i = Math.max(0, Math.min(sheet.count - 1, Math.floor(index)))
  const url = sheet.urls[Math.floor(i / perSheet)] ?? sheet.urls[0]
  const j = i % perSheet
  const col = j % sheet.cols
  const row = Math.floor(j / sheet.cols)
  const s = Math.max(boxW / sheet.tileW, boxH / sheet.tileH)
  const w = sheet.tileW * s
  const h = sheet.tileH * s
  return {
    backgroundImage: `url("${url}")`,
    backgroundSize: `${sheet.cols * w}px ${sheet.rows * h}px`,
    backgroundPosition: `${(boxW - w) / 2 - col * w}px ${(boxH - h) / 2 - row * h}px`,
    backgroundRepeat: 'no-repeat',
  }
}

export const originalUrl = (assetId: ID): string => `media://asset/${assetId}/original`

/** A still for a visual asset: first thumbnail tile, or the original file for images. */
export function assetStillStyle(asset: MediaAsset, sheets: ThumbSheet[] | undefined, boxW = CARD_W, boxH = CARD_H): CSSProperties | null {
  if (asset.kind === 'audio') return null
  const sheet = pickSheet(sheets)
  if (sheet) return tileStyle(sheet, 0, boxW, boxH)
  if (asset.kind === 'image') {
    return {
      backgroundImage: `url("${originalUrl(asset.id)}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    }
  }
  return null
}
