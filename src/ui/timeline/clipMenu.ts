// Right-click clip context menu entries (docs/UI-REFERENCE.md §8, P0 subset).
import { ClipboardPaste, Copy, CopyPlus, Power, Scissors, SquareSplitHorizontal, Trash, AudioLines } from 'lucide-react'
import type { MenuEntry } from '../common'
import type { ID } from '../../../shared/model/types'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { playheadStore } from '../../store/playhead'
import { timelineActions } from './actions'

export function clipMenuEntries(clipId: ID | null): MenuEntry[] {
  const p = useProjectStore.getState().project
  const clipboard = useEditorStore.getState().clipboard
  const canPaste = !!clipboard?.length
  if (!p || !clipId) {
    return [{ label: 'Paste', icon: ClipboardPaste, shortcut: 'Ctrl+V', disabled: !canPaste, onSelect: () => timelineActions.paste() }]
  }
  const clip = p.clips[clipId]
  const t = playheadStore.getState().t
  const underPlayhead = !!clip && clip.start < t && clip.start + clip.duration > t
  const asset = clip && 'assetId' in clip ? p.assets[clip.assetId] : undefined
  const canSeparate = clip?.type === 'video' && !!asset?.audio && timelineActions.canSeparateAudio()
  return [
    { label: 'Copy', icon: Copy, shortcut: 'Ctrl+C', onSelect: () => timelineActions.copy() },
    { label: 'Cut', icon: Scissors, shortcut: 'Ctrl+X', onSelect: () => timelineActions.cut() },
    { label: 'Paste', icon: ClipboardPaste, shortcut: 'Ctrl+V', disabled: !canPaste, onSelect: () => timelineActions.paste() },
    'separator',
    { label: 'Delete', icon: Trash, shortcut: 'Delete', danger: true, onSelect: () => timelineActions.deleteSelection() },
    { label: 'Duplicate', icon: CopyPlus, shortcut: 'Ctrl+D', onSelect: () => timelineActions.duplicate() },
    { label: 'Split', icon: SquareSplitHorizontal, shortcut: 'Ctrl+B', disabled: !underPlayhead, onSelect: () => timelineActions.split() },
    canSeparate ? { label: 'Separate audio', icon: AudioLines, onSelect: () => timelineActions.separateAudio() } : null,
    'separator',
    {
      label: clip?.enabled === false ? 'Activate clip' : 'Deactivate clip',
      icon: Power,
      shortcut: 'V',
      onSelect: () => timelineActions.toggleEnabled(),
    },
  ]
}
