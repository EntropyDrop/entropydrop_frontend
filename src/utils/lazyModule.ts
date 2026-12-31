import { lazy } from 'react'
import { trackOnce } from './analytics'
import { chunkReason } from './chunkFailure'

// Retry the original, statically compiled import exactly once. Never construct
// an import URL from an exception. Vite marks failed CSS preloads as seen, so
// blindly invoking that loader again could silently render an unstyled page.
export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
    try {
        return await load()
    } catch (error) {
        const failure = chunkReason(error)
        if (failure !== 'module') throw error
        const route = window.location.pathname
        await new Promise(resolve => window.setTimeout(resolve, 600))
        if (route !== window.location.pathname || window.navigator.onLine === false) throw error
        const result = await load()
        if (route === window.location.pathname) {
            trackOnce('resource_recovered', route + ':chunk:' + failure, { reason: 'chunk', failure })
        }
        return result
    }
}

export const lazyModule: typeof lazy = load => lazy(() => loadChunk(load))
