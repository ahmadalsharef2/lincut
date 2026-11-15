import { useEffect } from 'react'
import { HomeScreen } from '../ui/home/HomeScreen'
import { SettingsDialog } from '../ui/settings/SettingsDialog'
import { ShortcutsDialog } from '../ui/shell/ShortcutsDialog'
import { Spinner } from '../ui/common'
import { useEditorStore } from '../store/editor'
import { useShortcuts } from '../shortcuts/useShortcuts'
import { EditorScreen } from './EditorScreen'
import { closeProject, loadSettings, openProject, saveNow, startAutosave } from './session'
import { useUiStore } from './uiStore'
import { registerShellTestHooks } from './testHooks'
import { ErrorBoundary } from './ErrorBoundary'

registerShellTestHooks()

/** Top-level router: Home ↔ Editor (screen lives in the editor store). */
export function App() {
  const screen = useEditorStore((s) => s.screen)
  const busy = useUiStore((s) => s.busy)
  useShortcuts()

  useEffect(() => {
    startAutosave()
    void loadSettings()
    const offs: (() => void)[] = []
    try {
      offs.push(window.lincut.app.onOpenProject((id) => void openProject(id)))
      offs.push(
        window.lincut.win.onCloseRequested(async () => {
          try {
            await saveNow()
          } finally {
            window.lincut.win.close()
          }
        }),
      )
    } catch (e) {
      console.error('[lincut] preload API missing', e)
    }
    return () => offs.forEach((off) => off())
  }, [])

  return (
    <>
      {screen === 'editor' ? (
        <ErrorBoundary name="Editor">
          <EditorScreen onBackHome={() => void closeProject()} />
        </ErrorBoundary>
      ) : (
        <ErrorBoundary name="Home">
          <HomeScreen />
        </ErrorBoundary>
      )}
      <ErrorBoundary name="Dialogs">
        <ShortcutsDialog />
        <SettingsDialog />
      </ErrorBoundary>
      {busy && (
        <div className="lc-busy" role="status">
          <Spinner size={18} />
          <span>{busy}</span>
        </div>
      )}
    </>
  )
}
