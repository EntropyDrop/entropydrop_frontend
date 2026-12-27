export type PetSpecies = 'dog' | 'cat'

// The two editors share a session. Only the WebGL stage is keyed by species.
export function petRouteKey(pathname: string): string {
    return /^\/pet\/(dog|cat)\/*$/i.test(pathname) ? '/pet' : pathname
}

// The shared Edit tab must keep the current species and any cloud edit/remix.
export function petNavTarget(path: string, location: Pick<Location, 'pathname' | 'search' | 'hash'>) {
    const { pathname, search, hash } = location
    return path === '/pet/edit' && petRouteKey(pathname) === '/pet'
        ? { pathname, search, hash } : path
}

function normalizePath(pathname: string) {
    return pathname.toLowerCase().replace(/\/+$/, '')
}

export function isPetNavCurrent(target: ReturnType<typeof petNavTarget>, pathname: string): boolean {
    return normalizePath(typeof target === 'string' ? target : target.pathname) === normalizePath(pathname)
}

export function resolveSpeciesFromLocation(pathname: string, search: string): PetSpecies {
    const normalizedPath = normalizePath(pathname)
    if (normalizedPath === '/pet/cat' || normalizedPath.startsWith('/pet/cat/')) {
        return 'cat'
    }
    if (normalizedPath === '/pet/dog' || normalizedPath.startsWith('/pet/dog/')) {
        return 'dog'
    }
    const params = new URLSearchParams(search)
    const species = params.get('species')?.toLowerCase()
    if (species === 'cat') return 'cat'
    return 'dog'
}

export function speciesPath(species: PetSpecies): '/pet/dog' | '/pet/cat' {
    return species === 'cat' ? '/pet/cat' : '/pet/dog'
}
