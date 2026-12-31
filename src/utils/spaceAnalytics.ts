import { track } from './analytics'
import { SPACE_ENTRANCE_WORLDS } from './spaceWorlds'

// Offline worlds never make analytics requests. The same tab can return a small,
// short-lived summary to the main site. Read storage as untrusted input.
const summaryKey = 'space.offline.metrics.v1'
const lifetime = 30 * 60_000
const durations = ['lt1m', '1to5m', '5to15m', '15to30m', 'gte30m']

function readOfflineSummary() {
    try {
        const raw = sessionStorage.getItem(summaryKey)
        if (!raw) return
        sessionStorage.removeItem(summaryKey)
        if (raw.length > 300) return
        const value = JSON.parse(raw)
        const age = Date.now() - value.updated
        if (!Number.isSafeInteger(value.updated) || age < 0 || age > lifetime) return
        const world = SPACE_ENTRANCE_WORLDS.find(entry => entry.slug === value.world)?.slug
        if (!world) return
        const props = { world, mode: 'offline', source: 'offline_return' }
        if (value.failure === 'webgpu' || value.failure === 'bootstrap') {
            track('space_load_failed', { ...props, reason: value.failure })
        } else if (value.ready === true) {
            track('space_ready', props)
            if (value.played === true) track('space_play_5m', props)
            if (durations.includes(value.duration)) track('space_play_duration', { ...props, duration: value.duration })
        }
    } catch { /* Unavailable session storage or malformed data. */ }
}

export function installOfflineSpaceAnalytics() {
    readOfflineSummary()
    window.addEventListener('pageshow', readOfflineSummary)
}
