export type PetSpecies = 'dog' | 'cat'

// The two editors share a session. Only the WebGL stage is keyed by species.
export function petRouteKey(pathname: string): string {
    return /^\/pet\/(dog|cat)\/*$/i.test(pathname) ? '/pet' : pathname
}

export function resolveSpeciesFromLocation(pathname: string, search: string): PetSpecies {
    const normalizedPath = pathname.toLowerCase().replace(/\/+$/, '')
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
