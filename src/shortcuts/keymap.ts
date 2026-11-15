// Keyboard shortcut map (SPEC §14). Keys are written "Mod+Mod+Key"; Key is a KeyboardEvent.code or a short alias.

export type ShortcutScope = 'global' | 'editor' | 'timeline' | 'player' | 'text'
export type ShortcutTier = 'P0' | 'P1' | 'P2'

export interface ShortcutDef {
  actionId: string
  label: string
  keys: string[]
  scope: ShortcutScope
  tier: ShortcutTier
  group: 'File' | 'Edit' | 'Playback' | 'Timeline' | 'Clip' | 'View' | 'Help'
  /** Act on key repeat too (frame stepping). */
  repeat?: boolean
}

export const KEYMAP: ShortcutDef[] = [
  { actionId: 'project.new', label: 'New project', keys: ['Ctrl+N'], scope: 'global', tier: 'P0', group: 'File' },
  { actionId: 'project.close', label: 'Back to Home (close project)', keys: ['Ctrl+W'], scope: 'editor', tier: 'P0', group: 'File' },
  { actionId: 'media.import', label: 'Import media', keys: ['Ctrl+I'], scope: 'editor', tier: 'P0', group: 'File' },
  { actionId: 'project.save', label: 'Save now', keys: ['Ctrl+S'], scope: 'editor', tier: 'P0', group: 'File' },
  { actionId: 'export.open', label: 'Export', keys: ['Ctrl+E'], scope: 'editor', tier: 'P0', group: 'File' },
  { actionId: 'app.quit', label: 'Quit', keys: ['Ctrl+Q'], scope: 'global', tier: 'P0', group: 'File' },

  { actionId: 'edit.undo', label: 'Undo', keys: ['Ctrl+Z'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.redo', label: 'Redo', keys: ['Ctrl+Shift+Z', 'Ctrl+Y'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.cut', label: 'Cut', keys: ['Ctrl+X'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.copy', label: 'Copy', keys: ['Ctrl+C'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.paste', label: 'Paste', keys: ['Ctrl+V'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.duplicate', label: 'Duplicate', keys: ['Ctrl+D'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.delete', label: 'Delete selection', keys: ['Delete', 'Backspace'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.rippleDelete', label: 'Ripple delete selection', keys: ['Shift+Delete', 'Shift+Backspace'], scope: 'editor', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.selectAll', label: 'Select all', keys: ['Ctrl+A'], scope: 'timeline', tier: 'P0', group: 'Edit' },
  { actionId: 'edit.deselect', label: 'Deselect all', keys: ['Alt+X', 'Escape'], scope: 'editor', tier: 'P0', group: 'Edit' },

  { actionId: 'play.toggle', label: 'Play / Pause', keys: ['Space'], scope: 'editor', tier: 'P0', group: 'Playback' },
  { actionId: 'play.prevFrame', label: 'Previous frame', keys: ['ArrowLeft'], scope: 'editor', tier: 'P0', group: 'Playback', repeat: true },
  { actionId: 'play.nextFrame', label: 'Next frame', keys: ['ArrowRight'], scope: 'editor', tier: 'P0', group: 'Playback', repeat: true },
  { actionId: 'play.back5', label: 'Back 5 frames', keys: ['Shift+ArrowLeft'], scope: 'editor', tier: 'P0', group: 'Playback', repeat: true },
  { actionId: 'play.fwd5', label: 'Forward 5 frames', keys: ['Shift+ArrowRight'], scope: 'editor', tier: 'P0', group: 'Playback', repeat: true },
  { actionId: 'play.prevCut', label: 'Previous cut point', keys: ['ArrowUp'], scope: 'editor', tier: 'P0', group: 'Playback', repeat: true },
  { actionId: 'play.nextCut', label: 'Next cut point', keys: ['ArrowDown'], scope: 'editor', tier: 'P0', group: 'Playback', repeat: true },
  { actionId: 'play.start', label: 'Go to start', keys: ['Home'], scope: 'editor', tier: 'P0', group: 'Playback' },
  { actionId: 'play.end', label: 'Go to end', keys: ['End'], scope: 'editor', tier: 'P0', group: 'Playback' },
  { actionId: 'play.shuttleRev', label: 'Shuttle reverse (repeat = faster)', keys: ['J'], scope: 'editor', tier: 'P0', group: 'Playback' },
  { actionId: 'play.shuttleStop', label: 'Shuttle stop', keys: ['K'], scope: 'editor', tier: 'P0', group: 'Playback' },
  { actionId: 'play.shuttleFwd', label: 'Shuttle forward (repeat = faster)', keys: ['L'], scope: 'editor', tier: 'P0', group: 'Playback' },
  { actionId: 'view.fullscreen', label: 'Full-screen preview', keys: ['Ctrl+Shift+F'], scope: 'editor', tier: 'P0', group: 'View' },

  { actionId: 'tool.select', label: 'Select tool', keys: ['A'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'tool.blade', label: 'Blade tool', keys: ['B'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.split', label: 'Split at playhead', keys: ['Ctrl+B'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.splitAll', label: 'Split all tracks at playhead', keys: ['Ctrl+Shift+B'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.deleteLeft', label: 'Delete left of playhead', keys: ['Q'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.deleteRight', label: 'Delete right of playhead', keys: ['W'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.selectLeft', label: 'Select all left of playhead', keys: ['BracketLeft'], scope: 'timeline', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.selectRight', label: 'Select all right of playhead', keys: ['BracketRight'], scope: 'timeline', tier: 'P0', group: 'Timeline' },
  { actionId: 'toggle.magnet', label: 'Main-track magnet', keys: ['P'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'toggle.snapping', label: 'Auto snapping', keys: ['N'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'toggle.linkage', label: 'Linkage', keys: ['Backquote'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'zoom.in', label: 'Timeline zoom in', keys: ['Ctrl+Equal', 'Ctrl+NumpadAdd', 'Ctrl+Shift+Equal'], scope: 'editor', tier: 'P0', group: 'Timeline', repeat: true },
  { actionId: 'zoom.out', label: 'Timeline zoom out', keys: ['Ctrl+Minus', 'Ctrl+NumpadSubtract'], scope: 'editor', tier: 'P0', group: 'Timeline', repeat: true },
  { actionId: 'zoom.fit', label: 'Zoom to fit', keys: ['Shift+Z'], scope: 'editor', tier: 'P0', group: 'Timeline' },
  { actionId: 'edit.nudgeLeft', label: 'Nudge selection 1 frame left', keys: ['Alt+ArrowLeft'], scope: 'timeline', tier: 'P0', group: 'Timeline', repeat: true },
  { actionId: 'edit.nudgeRight', label: 'Nudge selection 1 frame right', keys: ['Alt+ArrowRight'], scope: 'timeline', tier: 'P0', group: 'Timeline', repeat: true },
  { actionId: 'edit.nudgeLeft10', label: 'Nudge selection 10 frames left', keys: ['Alt+Shift+ArrowLeft'], scope: 'timeline', tier: 'P0', group: 'Timeline', repeat: true },
  { actionId: 'edit.nudgeRight10', label: 'Nudge selection 10 frames right', keys: ['Alt+Shift+ArrowRight'], scope: 'timeline', tier: 'P0', group: 'Timeline', repeat: true },

  { actionId: 'add.text', label: 'Add text at playhead', keys: ['T'], scope: 'editor', tier: 'P0', group: 'Clip' },
  { actionId: 'clip.crop', label: 'Crop', keys: ['C'], scope: 'editor', tier: 'P0', group: 'Clip' },
  { actionId: 'clip.mirror', label: 'Mirror (flip horizontal)', keys: ['Shift+H'], scope: 'editor', tier: 'P0', group: 'Clip' },
  { actionId: 'clip.rotate90', label: 'Rotate 90° clockwise', keys: ['Ctrl+Shift+R'], scope: 'editor', tier: 'P0', group: 'Clip' },
  { actionId: 'inspector.speed', label: 'Speed tab', keys: ['Ctrl+R'], scope: 'editor', tier: 'P0', group: 'Clip' },
  { actionId: 'audio.volUp', label: 'Volume +0.1 dB (selected clips)', keys: ['Ctrl+Period'], scope: 'editor', tier: 'P0', group: 'Clip', repeat: true },
  { actionId: 'audio.volDown', label: 'Volume −0.1 dB (selected clips)', keys: ['Ctrl+Comma'], scope: 'editor', tier: 'P0', group: 'Clip', repeat: true },

  { actionId: 'help.shortcuts', label: 'Shortcut cheat sheet', keys: ['Ctrl+Slash'], scope: 'global', tier: 'P0', group: 'Help' },

  { actionId: 'clip.freeze', label: 'Freeze frame', keys: ['Shift+F'], scope: 'editor', tier: 'P1', group: 'Clip' },
  { actionId: 'clip.reverse', label: 'Reverse', keys: ['Shift+R'], scope: 'editor', tier: 'P1', group: 'Clip' },
  { actionId: 'clip.toggleEnabled', label: 'Enable / disable clip', keys: ['V'], scope: 'editor', tier: 'P1', group: 'Clip' },
  { actionId: 'marker.add', label: 'Add marker', keys: ['M'], scope: 'editor', tier: 'P1', group: 'Timeline' },
]

/* ───────── parsing & matching ───────── */

const ALIAS: Record<string, string> = {
  Esc: 'Escape', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', '←': 'ArrowLeft', '→': 'ArrowRight',
  '↑': 'ArrowUp', '↓': 'ArrowDown', '=': 'Equal', '-': 'Minus', '[': 'BracketLeft', ']': 'BracketRight', '`': 'Backquote',
  '/': 'Slash', '.': 'Period', ',': 'Comma', Del: 'Delete', Return: 'Enter',
}

export interface ParsedKey { ctrl: boolean; shift: boolean; alt: boolean; meta: boolean; code: string }

export function parseKey(spec: string): ParsedKey {
  const parts = spec.split('+')
  // "Ctrl++" style is not used; the last token is the key
  const key = parts.pop() ?? ''
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  let code = ALIAS[key] ?? key
  if (/^[A-Z]$/i.test(code)) code = `Key${code.toUpperCase()}`
  else if (/^[0-9]$/.test(code)) code = `Digit${code}`
  return { ctrl: mods.has('ctrl') || mods.has('mod'), shift: mods.has('shift'), alt: mods.has('alt'), meta: mods.has('meta') || mods.has('super'), code }
}

export function matches(e: KeyboardEvent, spec: string): boolean {
  const k = parseKey(spec)
  return e.code === k.code && e.ctrlKey === k.ctrl && e.shiftKey === k.shift && e.altKey === k.alt && e.metaKey === k.meta
}

const NICE: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Equal: '=', Minus: '−', BracketLeft: '[', BracketRight: ']',
  Backquote: '`', Slash: '/', Period: '.', Comma: ',', Escape: 'Esc', NumpadAdd: 'Num+', NumpadSubtract: 'Num−',
}

/** Human label, e.g. "Ctrl+Shift+Z", "Shift+←". */
export function formatKey(spec: string): string {
  const k = parseKey(spec)
  const key = NICE[k.code] ?? k.code.replace(/^Key/, '').replace(/^Digit/, '')
  return [k.ctrl && 'Ctrl', k.alt && 'Alt', k.shift && 'Shift', k.meta && 'Super', key].filter(Boolean).join('+')
}

/** First key of an action, formatted — for tooltips and menu hints. */
export function shortcutFor(actionId: string): string | undefined {
  const d = KEYMAP.find((s) => s.actionId === actionId)
  return d?.keys[0] ? formatKey(d.keys[0]) : undefined
}
