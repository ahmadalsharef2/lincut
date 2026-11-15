import { createRoot } from 'react-dom/client'
import './ui/theme/tokens.css'
import './ui/theme/global.css'
import { App } from './app/App'

createRoot(document.getElementById('root')!).render(<App />)
