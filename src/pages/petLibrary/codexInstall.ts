import { PET_BRAND } from '../../constants/petBrand'
import { API_BASE_URL, apiFetch, apiResponseJson } from '../../utils/api'
import type { CloudPet } from './api'

type Source = Pick<CloudPet, 'name' | 'id' | 'creator' | 'is_public' | 'license'>

export function codexEndpoint(id: string, base = API_BASE_URL) {
    if (!/^[A-Za-z0-9]{16}$/.test(id)) return null
    const endpoint = new URL(base + '/api/pets/' + id + '/codex', window.location.origin)
    const host = endpoint.hostname.replace(/\.$/, '')
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
        || host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host.startsWith('127.')) return null
    return endpoint.href
}

export function codexManifest(pet: Source) {
    // Never use a display name, even the owner's, as a filesystem path.
    if (!/^[A-Za-z0-9]{16}$/.test(pet.id)) throw Error('invalid_codex_id')
    const description = pet.is_public && pet.license.public_license === 'cc-by-nc-4.0'
        ? [PET_BRAND, pet.creator && '@' + pet.creator, 'CC BY-NC 4.0',
            new URL('/pet/discover?view=' + pet.id, window.location.origin).href].filter(Boolean).join(' · ')
        : PET_BRAND
    return {
        id: 'pets-' + pet.id.toLowerCase(), displayName: pet.name, description,
        spriteVersionNumber: 3, spritesheetPath: 'spritesheet.webp',
    }
}

// Only the temporary image key is supplied by the API. Never forward credentials,
// source photos or a server-provided redirect to the desktop protocol handler.
export function codexLinks(pet: Source, endpoint: string, token: string, chatPrompt: string) {
    if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) throw Error('invalid_codex_link')
    const imageUrl = endpoint + '/' + token + '.webp'
    const manifest = codexManifest(pet)

    // Encode the small, bounded manifest as data. Keep creator-controlled text
    // out of the instructions, and the temporary URL out of the installed files.
    const data = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(manifest))))
    const request = chatPrompt.replace('{size}', '1536×3536')
    const prompt = [request, imageUrl, data].join('\n\n')
    return { prompt, chatHref: 'codex://new?' + new URLSearchParams({ prompt }).toString() }
}

export async function uploadCodexAtlas(
    pet: CloudPet, endpoint: string, png: Blob, signal: AbortSignal, chatPrompt: string,
) {
    const started = Date.now()
    const response = await apiFetch(endpoint + '?revision=' + pet.revision, {
        method: 'POST', body: png, headers: { 'Content-Type': 'image/png' }, auth: 'optional',
        cache: 'no-store', redirect: 'error', skipGlobalError: true,
        signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    })
    if (response.status === 409) throw Error('pet_changed')
    if (response.status === 403 || response.status === 404) throw Error('pet_unavailable')
    if (response.status === 429) throw Error('codex_busy')
    if (!response.ok) throw Error('codex_upload_failed')
    const { token, expires_in: ttl } = await apiResponseJson(response)
    if (!Number.isInteger(ttl) || ttl <= 0 || ttl > 600) throw Error('invalid_codex_link')
    return { ...codexLinks(pet, endpoint, token, chatPrompt), expires: started + ttl * 1000 }
}

export function codexZip(pet: Source, png: Blob, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted()
    const manifest = codexManifest(pet)
    const worker = new Worker(new URL('./codexZip.worker.ts', import.meta.url), { type: 'module' })
    const lifetime = new AbortController()
    return new Promise<Blob>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { signal: lifetime.signal })
        worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : reject(Error('codex_zip_failed'))
        worker.onerror = worker.onmessageerror = () => reject(Error('codex_zip_failed'))
        worker.postMessage({ png, manifest })
    }).finally(() => {
        lifetime.abort()
        worker.terminate()
    })
}
