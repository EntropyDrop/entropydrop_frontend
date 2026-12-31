import { bootstrapAuthSession } from './utils/authClient'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { addCollection } from '@iconify/react'
import './index.css'
import App from './App.tsx'
import pixelarticons from './icons/pixelarticons'

import { chunkFailure } from './utils/chunkFailure'
import { installAnalytics } from './utils/analytics'
import { installOfflineSpaceAnalytics } from './utils/spaceAnalytics'

if (import.meta.env.VITE_UMAMI_WEBSITE_ID) {
    installAnalytics(import.meta.env.VITE_UMAMI_WEBSITE_ID, import.meta.env.VITE_UMAMI_SCRIPT_URL, import.meta.env.DEV)
    installOfflineSpaceAnalytics()
}

addCollection(pixelarticons)

// A lazy import may fail long after window.load. Keep the guard across reloads
// and never replace an interactive editor just because an optional chunk failed.
let interactive = document.readyState === 'complete'
for (const event of ['load', 'pointerdown', 'keydown', 'input']) {
  window.addEventListener(event, () => { interactive = true }, { once: true })
}
function recoverChunk() {
  if (interactive || window.navigator?.onLine === false) return
  try {
    const key = 'chunk_reload:' + window.location.pathname
    const now = Date.now()
    if (now - Number(sessionStorage.getItem(key)) < 60_000) return
    sessionStorage.setItem(key, String(now))
  } catch {
    // Without a persistent guard only a user-initiated retry is safe.
    return
  }
  window.location.reload()
}
window.addEventListener('vite:preloadError', event => {
  // This event can also be a module evaluation error. A reload will not fix it.
  if (!event.payload || chunkFailure(event.payload) !== 'unknown') recoverChunk()
})
window.addEventListener('unhandledrejection', ({ reason }) => {
  if (chunkFailure(reason) !== 'unknown') recoverChunk()
})

const renderApp = () => {
  document.getElementById('initial-title')?.remove()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

renderApp()
void bootstrapAuthSession()
