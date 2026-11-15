import { createRoot } from 'react-dom/client'
import './ui/theme/tokens.css'
import './ui/theme/global.css'
import './ui/common'
import './app/app.css'
import { App } from './app/App'
import { exposeTestHooksIfEnabled } from './testing/hooks'

void exposeTestHooksIfEnabled()

window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

createRoot(document.getElementById('root')!).render(<App />)
