import { useState } from 'react'

type Publication = {
    scope: string
    file?: File | null
    prompt?: string
}

/** A grant is for one submission. Never reuse it after switching inputs or leaving public mode. */
export function usePublicationConsent(publication: Publication | null) {
    const [grant, setGrant] = useState<Publication | null>(null)
    const checked = !!grant && !!publication && grant.scope === publication.scope
        && grant.file === publication.file && grant.prompt === publication.prompt
    // Invalidate during render so even switching back to the original prompt requires a new choice.
    if (grant && !checked) setGrant(null)
    return { checked, onChange: (value: boolean) => setGrant(value ? publication : null) }
}
