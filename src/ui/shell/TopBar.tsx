import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Keyboard, LayoutPanelTop, LoaderCircle, Settings, Upload } from 'lucide-react'
import { renameProject } from '../../../shared/commands'
import { useSaveStatus } from '../../store'
import { useProjectStore } from '../../store/project'
import { Button, IconButton, Menu, type MenuEntry } from '../common'
import { runAction } from '../../shortcuts/actions'
import { shortcutFor } from '../../shortcuts/keymap'
import { LAYOUT_PRESETS, useUiStore, type LayoutPreset } from '../../app/uiStore'
import { Brand, WindowControls } from './WindowControls'
import './shell.css'

function toDate(v: unknown): Date | null {
  if (v instanceof Date) return v
  if (typeof v === 'number' && v > 0) return new Date(v)
  if (typeof v === 'string' && v) {
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}
const hms = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

function SaveStatus() {
  const st = useSaveStatus()
  const modifiedAt = useProjectStore((s) => s.project?.modifiedAt)
  const status = st.state
  const at = toDate(st.at) ?? toDate(modifiedAt)
  if (status === 'saving') {
    return (
      <span className="lc-topbar__status" data-testid="save-status">
        <LoaderCircle size={12} className="lc-spinner" /> Saving…
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span className="lc-topbar__status lc-topbar__status--error" data-testid="save-status" title={st.error ?? ''}>
        Save failed
      </span>
    )
  }
  if (!at) return null
  return (
    <span className="lc-topbar__status" data-testid="save-status">
      <Check size={12} strokeWidth={2.5} /> Auto saved: {hms(at)}
    </span>
  )
}

function ProjectName() {
  const name = useProjectStore((s) => s.project?.name ?? '')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])

  const commit = () => {
    setEditing(false)
    const next = draft.trim()
    if (next && next !== name) {
      useProjectStore.getState().apply(renameProject, { name: next }, 'Rename project')
      window.lincut.win.setTitle(`${next} — LinCut`)
    }
  }
  if (editing) {
    return (
      <input
        ref={input}
        className="lc-input lc-topbar__name-input"
        aria-label="Project name"
        value={draft}
        maxLength={120}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') {
            setDraft(name)
            setEditing(false)
          }
        }}
      />
    )
  }
  return (
    <button
      type="button"
      className="lc-topbar__name"
      title="Rename project"
      data-testid="project-name"
      onClick={() => {
        setDraft(name)
        setEditing(true)
      }}
    >
      {name || 'Untitled project'}
    </button>
  )
}

const item = (label: string, actionId: string, extra: Partial<{ disabled: boolean; danger: boolean }> = {}): MenuEntry => ({
  label,
  shortcut: shortcutFor(actionId),
  onSelect: () => runAction(actionId),
  ...extra,
})

/** Editor title bar: brand, Menu ▾, autosave status, editable name, layout/shortcuts/settings, Export, window controls. */
export function TopBar({ onBackHome }: { onBackHome: () => void }) {
  const canUndo = useProjectStore((s) => s.canUndo)
  const canRedo = useProjectStore((s) => s.canRedo)
  const empty = useProjectStore((s) => !s.project || Object.keys(s.project.clips).length === 0)
  const preset = useUiStore((s) => s.layoutPreset)
  const ui = useUiStore()

  const menu: MenuEntry[] = [
    {
      label: 'File',
      submenu: [
        item('New project', 'project.new'),
        item('Import media…', 'media.import'),
        item('Save', 'project.save'),
        item('Export…', 'export.open', { disabled: empty }),
        'separator',
        item('Project settings', 'project.settings'),
        item('Settings', 'settings.open'),
        'separator',
        { label: 'Back to Home', shortcut: shortcutFor('project.close'), onSelect: onBackHome },
        item('Quit', 'app.quit'),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'edit.undo', { disabled: !canUndo }),
        item('Redo', 'edit.redo', { disabled: !canRedo }),
        'separator',
        item('Cut', 'edit.cut'),
        item('Copy', 'edit.copy'),
        item('Paste', 'edit.paste'),
        item('Duplicate', 'edit.duplicate'),
        item('Delete', 'edit.delete'),
        'separator',
        item('Split', 'edit.split'),
        item('Select all', 'edit.selectAll'),
      ],
    },
    {
      label: 'Help',
      submenu: [item('Keyboard shortcuts', 'help.shortcuts'), item('Diagnostics', 'help.diagnostics'), item('About LinCut', 'help.about')],
    },
  ]

  const layoutItems: MenuEntry[] = (Object.keys(LAYOUT_PRESETS) as LayoutPreset[]).map((p) => ({
    label: LAYOUT_PRESETS[p].label,
    checked: p === preset,
    onSelect: () => ui.applyLayoutPreset(p),
  }))

  return (
    <header className="lc-topbar" onDoubleClick={(e) => e.target === e.currentTarget && window.lincut.win.toggleMaximize()}>
      <Brand />
      <Menu items={menu}>
        <button type="button" className="lc-topbar__menu-btn" data-testid="main-menu">
          Menu <ChevronDown size={12} />
        </button>
      </Menu>
      <SaveStatus />
      <div className="lc-topbar__center">
        <ProjectName />
      </div>
      <div className="lc-topbar__spacer" />
      <div className="lc-topbar__right">
        <Menu items={layoutItems} placement="bottom-end">
          <IconButton icon={LayoutPanelTop} label="Layout" />
        </Menu>
        <IconButton icon={Keyboard} label="Shortcuts" shortcut={shortcutFor('help.shortcuts')} onClick={() => ui.set({ shortcutsOpen: true })} />
        <IconButton icon={Settings} label="Settings" onClick={() => ui.openSettings('general')} />
        <Button
          variant="primary"
          icon={Upload}
          className="lc-topbar__export"
          disabled={empty}
          data-testid="export-button"
          tooltip={empty ? 'Add media to the timeline first' : undefined}
          shortcut={shortcutFor('export.open')}
          onClick={() => runAction('export.open')}
        >
          Export
        </Button>
      </div>
      <WindowControls />
    </header>
  )
}
