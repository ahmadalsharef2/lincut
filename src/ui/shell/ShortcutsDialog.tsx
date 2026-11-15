import { useMemo, useState } from 'react'
import { Kbd, Modal, SearchField } from '../common'
import { KEYMAP, formatKey, type ShortcutDef } from '../../shortcuts/keymap'
import { useUiStore } from '../../app/uiStore'
import './shell.css'

const GROUPS: ShortcutDef['group'][] = ['File', 'Edit', 'Playback', 'Timeline', 'Clip', 'View', 'Help']

/** Read-only list of shortcuts, grouped (Ctrl+/ and the TopBar ⌨ button). */
export function ShortcutsList({ filter = '' }: { filter?: string }) {
  const q = filter.trim().toLowerCase()
  const rows = KEYMAP.filter((d) => d.tier !== 'P2' && (!q || d.label.toLowerCase().includes(q) || d.keys.some((k) => formatKey(k).toLowerCase().includes(q))))
  return (
    <div className="lc-shortcuts">
      {GROUPS.map((g) => {
        const list = rows.filter((r) => r.group === g)
        if (!list.length) return null
        return (
          <div key={g} className="lc-shortcuts__group">
            <div className="lc-shortcuts__title">{g}</div>
            {list.map((d) => (
              <div key={d.actionId} className="lc-shortcuts__row">
                <span className="lc-shortcuts__label">
                  {d.label}
                  {d.tier !== 'P0' && <span className="lc-shortcuts__tier">soon</span>}
                </span>
                <span className="lc-shortcuts__keys">
                  {d.keys.slice(0, 2).map((k) => (
                    <Kbd key={k}>{formatKey(k)}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

export function ShortcutsDialog() {
  const open = useUiStore((s) => s.shortcutsOpen)
  const set = useUiStore((s) => s.set)
  const [q, setQ] = useState('')
  const title = useMemo(
    () => (
      <span style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        Keyboard shortcuts
        <SearchField value={q} onChange={setQ} placeholder="Search shortcuts" width={220} />
      </span>
    ),
    [q],
  )
  return (
    <Modal open={open} onClose={() => set({ shortcutsOpen: false })} title={title} width={760} height={560} data-testid="shortcuts-dialog">
      <ShortcutsList filter={q} />
    </Modal>
  )
}
