// Use build settings only. Keep the development gateways isolated from production.
function multiplayerEnabled(): boolean {
    if (import.meta.env.DEV) {
        const targets = [import.meta.env.VITE_SPACE_URL, import.meta.env.VITE_SPACE_API_BASE_URL, import.meta.env.VITE_API_BASE_URL]
        return targets.every(target => {
            if (!target) return true
            try {
                const url = new URL(target, window.location.href)
                return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
            } catch { return false }
        })
    }
    if (import.meta.env.MODE === 'production') {
        const publicOrigin = 'https://space.entropydrop.com'
        const app = import.meta.env.VITE_SPACE_URL
        const api = import.meta.env.VITE_SPACE_API_BASE_URL
        return [app, api].every(target => !target || target === publicOrigin || target === publicOrigin + '/')
    }
    return import.meta.env.MODE === 'space-lan' && typeof window !== 'undefined'
        && import.meta.env.VITE_SPACE_URL === window.location.origin + '/'
        && import.meta.env.VITE_SPACE_API_BASE_URL === window.location.origin
}

export const SPACE_LAUNCH_UNDER_MAINTENANCE = !multiplayerEnabled()
export const SPACE_DEFAULT_ENTRANCE_WORLD = 'aether-archipelago' as const
export const SPACE_OFFLINE_APP_PATH = '/space/offline/'

export const SPACE_ENTRANCE_WORLDS = [
    { slug: 'aether-archipelago', name: 'Aether Archipelago', image: '/images/space_world_aether.webp' },
    { slug: 'nature', name: 'Nature', image: '/images/space_world_nature.webp' },
    { slug: 'copper-metropolis', name: 'Copper Metropolis', image: '/images/space_world_copper.webp' },
] as const

export type SpaceEntranceWorld = typeof SPACE_ENTRANCE_WORLDS[number]['slug']

export function spaceWorldLaunchUrl(spaceAppUrl: string, world: SpaceEntranceWorld, pageUrl: string): string {
    const destination = new URL(spaceAppUrl, pageUrl)
    destination.searchParams.set('world', world)
    destination.searchParams.delete('token')
    const fragment = new URLSearchParams(destination.hash.slice(1))
    fragment.delete('token')
    destination.hash = fragment.toString()
    return `/space/login?destination=${encodeURIComponent(destination.href)}`
}

export function spaceOfflineWorldLaunchUrl(world: SpaceEntranceWorld, basePath = SPACE_OFFLINE_APP_PATH): string {
    const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`
    return `${normalizedBase}?world=${encodeURIComponent(world)}`
}

export function spaceEntranceWorldName(world: string | null): string | null {
    if (!world || world === 'default') world = SPACE_DEFAULT_ENTRANCE_WORLD
    return SPACE_ENTRANCE_WORLDS.find(entry => entry.slug === world)?.name ?? null
}
