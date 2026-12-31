// Inspect messages locally only. Browsers include full private asset paths and
// query strings in import errors, so never pass those strings to telemetry.
export function chunkFailure(error: unknown) {
    if (!error || typeof error !== 'object') return 'unknown'
    const message = 'message' in error && typeof error.message === 'string' ? error.message : ''
    if (/Unable to preload CSS|Loading CSS chunk/i.test(message)) return 'css'
    if (('name' in error && error.name === 'ChunkLoadError') ||
        /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i.test(message)) {
        return 'module'
    }
    return 'unknown'
}

export function chunkReason(error: unknown) {
    return globalThis.navigator?.onLine === false ? 'offline' : chunkFailure(error)
}
