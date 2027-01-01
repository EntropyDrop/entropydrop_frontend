import type { PetSpecies } from '../../utils/petRoute'

export const PET_PROMPT_LIMIT = 300

type PetInput = { mode: 'text', species: PetSpecies, prompt: string } | { mode: 'photo', file: File }

// An in-memory draft for the other tab must never cross this boundary.
export function petSubmission(id: string, isPrivate: boolean, action: string, input: PetInput) {
    if (action !== (isPrivate ? 'generate' : 'publish')) return null
    const form = new FormData()
    form.append('request_id', id)
    form.append('is_public', String(!isPrivate))
    form.append('public_license_consent', String(action === 'publish'))
    if (input.mode === 'text') {
        const text = input.prompt.trim()
        if (!text || text.length > PET_PROMPT_LIMIT) return null
        form.append('species', input.species)
        form.append('prompt', text)
        form.append('retain_generation_details', 'true')
    } else {
        form.append('auto_save', 'true')
        form.append('retain_reference', 'true')
        form.append('file', input.file)
    }
    return form
}
