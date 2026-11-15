import { useState } from 'react'
import { HomeScreen } from '../ui/home/HomeScreen'
import { EditorScreen } from './EditorScreen'

/** Top-level router: Home ↔ Editor. W7 wires this to the project store (SPEC §13.3). */
export function App() {
  const [screen, setScreen] = useState<'home' | 'editor'>('home')
  if (screen === 'home') return <HomeScreen onCreateProject={() => setScreen('editor')} />
  return <EditorScreen onBackHome={() => setScreen('home')} />
}
