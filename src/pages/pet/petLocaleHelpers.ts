import type { LangData } from '../../constants/lang'

// Static groups inherit all keys from the site's locale schema. The shared
// package supplies part, colour and action IDs at runtime.
type PetCopy = LangData['pet']
type Labels = Readonly<Record<string, string>>
type SpeciesCopy = {
    readonly groups: Labels
    readonly options: Readonly<Record<string, Labels>>
    readonly animations: Labels
}
export type PetLocale = Omit<PetCopy, 'dog' | 'cat' | 'expressions'> & {
    readonly dog: SpeciesCopy
    readonly cat: SpeciesCopy
    readonly expressions: Omit<PetCopy['expressions'], 'items'> & { readonly items: Labels }
}

export function formatPetTemplate(
    template: string,
    vars: Record<string, string | number>,
): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) =>
        Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
    )
}
