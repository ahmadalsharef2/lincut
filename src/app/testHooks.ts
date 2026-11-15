// Shell-owned test hooks (SPEC §4.2): getProject, apply, importPaths + navigation helpers.
import * as Commands from '../../shared/commands'
import type { Command } from '../store/project'
import type { CreateProjectInit } from '../../shared/ipc'
import type { ID, Ticks } from '../../shared/model/types'
import { useProjectStore } from '../store/project'
import { useEditorStore } from '../store/editor'
import { playheadStore } from '../store/playhead'
import { previewEngine } from '../engine'
import { registerTestHook } from '../testing/hooks'
import { runAction } from '../shortcuts/actions'
import { closeProject, createProject, importMedia, openProject, saveNow } from './session'

const commands = Commands as unknown as Record<string, Command<unknown>>

export function registerShellTestHooks(): void {
  registerTestHook('getProject', () => structuredClone(useProjectStore.getState().project))
  /** apply('splitClips', {clipIds:'auto', at}) — command by export name. */
  registerTestHook('apply', (name: string, args: unknown, label?: string) => {
    const cmd = commands[name]
    if (typeof cmd !== 'function') return { ok: false, error: `unknown command ${name}` }
    return useProjectStore.getState().apply(cmd, args, label)
  })
  // W7b registers the real importPaths (asset panel); this is the fallback.
  registerTestHook('importPaths', async (paths: string[]) => (await importMedia(paths)).map((a) => a.id), { fallback: true })
  /** Import and append video/image assets to the main track; resolves to the new asset ids. */
  registerTestHook('importAndAdd', async (paths: string[]) => (await importMedia(paths, { addToTimeline: true })).map((a) => a.id))
  registerTestHook('createProject', async (init?: CreateProjectInit) => (await createProject(init ?? {}))?.id ?? null)
  registerTestHook('openProject', async (id: ID) => (await openProject(id))?.id ?? null)
  registerTestHook('goHome', () => closeProject())
  registerTestHook('saveNow', () => saveNow())
  registerTestHook('getScreen', () => useEditorStore.getState().screen)
  registerTestHook('getEditorState', () => {
    const s = useEditorStore.getState()
    return { screen: s.screen, selection: s.selection, tool: s.tool, inspectorTab: s.inspectorTab, assetTab: s.assetTab }
  })
  registerTestHook('select', (clipIds: ID[]) => {
    const s = useEditorStore.getState().selection
    useEditorStore.setState({ selection: { ...s, clipIds, transitionId: null, keyframe: null } })
  })
  registerTestHook('runAction', (id: string) => runAction(id))
  // Fallbacks; W5 registers the real playback hooks.
  registerTestHook('seek', (t: Ticks) => previewEngine.seek(t), { fallback: true })
  registerTestHook('play', () => previewEngine.play(), { fallback: true })
  registerTestHook('pause', () => previewEngine.pause(), { fallback: true })
  registerTestHook('getPlayhead', () => playheadStore.getState().t, { fallback: true })
}
