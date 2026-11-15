// Global keydown dispatcher (SPEC §14): event.code matching, scopes, text-input suppression.
import { useEffect } from 'react'
import { useEditorStore } from '../store/editor'
import { useUiStore } from '../app/uiStore'
import { KEYMAP, matches, type ShortcutDef } from './keymap'
import { runAction } from './actions'

function isTextTarget(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'range', 'color', 'submit', 'reset'].includes(el.type)
  }
  return false
}

let pointerInTimeline = false

function inTimeline(): boolean {
  const a = document.activeElement
  return pointerInTimeline || !!a?.closest?.('[data-pane="timeline"]')
}

/** Find the shortcut for this event, or null. Exported for tests. */
export function resolveShortcut(e: KeyboardEvent, ctx: { screen: 'home' | 'editor'; textFocused: boolean; modalOpen: boolean; timeline: boolean }): ShortcutDef | null {
  for (const def of KEYMAP) {
    if (def.tier === 'P2') continue
    if (!def.keys.some((k) => matches(e, k))) continue
    if (e.repeat && !def.repeat) return null
    if (ctx.textFocused) {
      // fields keep native editing keys; only save passes through (SPEC §14)
      if (def.actionId !== 'project.save') return null
    }
    if (def.scope === 'global') return def
    if (ctx.screen !== 'editor') return null
    if (ctx.modalOpen && def.actionId !== 'project.save') return null
    if (def.scope === 'timeline' && !ctx.timeline) continue
    if (def.scope === 'player' || def.scope === 'text') continue
    return def
  }
  return null
}

/** Install the app-wide shortcut handler. Call once (App). */
export function useShortcuts(): void {
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      pointerInTimeline = !!(e.target as Element | null)?.closest?.('[data-pane="timeline"]')
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const ui = useUiStore.getState()
      const modalOpen = !!document.querySelector('.lc-modal') || ui.exportOpen || ui.settingsOpen
      const def = resolveShortcut(e, {
        screen: useEditorStore.getState().screen,
        textFocused: isTextTarget(document.activeElement),
        modalOpen: modalOpen && !(ui.shortcutsOpen && !ui.exportOpen && !ui.settingsOpen && e.code === 'Slash'),
        timeline: inTimeline(),
      })
      if (!def) return
      // Esc first closes overlays (handled by them); only deselect when nothing else is open
      if (def.actionId === 'edit.deselect' && e.code === 'Escape' && (document.querySelector('.lc-popover') || modalOpen)) return
      e.preventDefault()
      e.stopPropagation()
      runAction(def.actionId)
    }
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('pointerdown', onPointer, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}
