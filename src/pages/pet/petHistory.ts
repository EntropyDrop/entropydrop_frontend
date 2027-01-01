import type { SkinLicense } from '../../types/log'

// Spreading an edited model keeps its provenance. A new preset or random model
// starts clean. Symbols don't leak into the API config or exported model JSON.
const PHOTO_JOB = Symbol('photoJob')
type PhotoJob = { id: string, code: SkinLicense['code'], isPublic?: boolean, mode?: 'text' }

export function withPhotoJob<T extends object>(pet: T, id: string, licenseCode: string, isPublic?: boolean | null, mode?: 'photo' | 'text'): T {
    const code = ['original-work', 'source-license', 'entropydrop-commercial-1.0', 'cc-by-nc-4.0'].includes(licenseCode)
        ? licenseCode as SkinLicense['code'] : 'unknown'
    const job: PhotoJob = { id, code }
    if (mode === 'text') job.mode = 'text'
    if (typeof isPublic === 'boolean') job.isPublic = isPublic
    return { ...pet, [PHOTO_JOB]: job }
}

export function photoJob(pet: object): PhotoJob | undefined {
    return (pet as { [PHOTO_JOB]?: PhotoJob })[PHOTO_JOB]
}

export interface PetDraft<T> {
    key: string
    before: T
}

export interface PetHistoryState<T> {
    current: T
    past: T[]
    future: T[]
    draft: PetDraft<T> | null
}

const DEFAULT_MAX_HISTORY = 60

export function samePetConfig(first: unknown, second: unknown): boolean {
    if (Object.is(first, second)) return true
    if (
        typeof first !== 'object' || first === null ||
        typeof second !== 'object' || second === null
    ) {
        return false
    }
    if (Array.isArray(first) !== Array.isArray(second)) return false
    if (photoJob(first)?.id !== photoJob(second)?.id) return false
    if (Array.isArray(first) && Array.isArray(second)) {
        if (first.length !== second.length) return false
        for (let i = 0; i < first.length; i += 1) {
            if (!samePetConfig(first[i], second[i])) return false
        }
        return true
    }
    const a = first as Record<string, unknown>
    const b = second as Record<string, unknown>
    const keysA = Object.keys(a).filter(k => a[k] !== undefined)
    const keysB = Object.keys(b).filter(k => b[k] !== undefined)
    if (keysA.length !== keysB.length) return false
    for (const key of keysA) {
        if (!Object.prototype.hasOwnProperty.call(b, key)) return false
        if (!samePetConfig(a[key], b[key])) return false
    }
    return true
}

function pushPast<T>(past: T[], snapshot: T, maxEntries: number): T[] {
    const nextPast = [...past, snapshot]
    if (nextPast.length > maxEntries) {
        return nextPast.slice(nextPast.length - maxEntries)
    }
    return nextPast
}

export function createHistoryState<T>(initial: T): PetHistoryState<T> {
    return {
        current: initial,
        past: [],
        future: [],
        draft: null,
    }
}

export function commitHistoryDraft<T>(
    state: PetHistoryState<T>,
    maxEntries = DEFAULT_MAX_HISTORY,
): PetHistoryState<T> {
    if (!state.draft) return state
    if (samePetConfig(state.draft.before, state.current)) {
        return { ...state, draft: null }
    }
    return {
        current: state.current,
        past: pushPast(state.past, state.draft.before, maxEntries),
        future: [],
        draft: null,
    }
}

export function applyHistoryEdit<T>(
    state: PetHistoryState<T>,
    next: T,
    maxEntries = DEFAULT_MAX_HISTORY,
): PetHistoryState<T> {
    const committed = commitHistoryDraft(state, maxEntries)
    if (samePetConfig(committed.current, next)) return committed
    return {
        current: next,
        past: pushPast(committed.past, committed.current, maxEntries),
        future: [],
        draft: null,
    }
}

export function previewHistoryDraft<T extends object>(
    state: PetHistoryState<T>,
    key: string,
    value: unknown,
    maxEntries = DEFAULT_MAX_HISTORY,
): PetHistoryState<T> {
    const currentRecord = state.current as Record<string, unknown>
    if (samePetConfig(currentRecord[key], value)) return state
    const base = state.draft && state.draft.key !== key
        ? commitHistoryDraft(state, maxEntries)
        : state
    const draft: PetDraft<T> = base.draft ?? { key, before: base.current }
    return {
        ...base,
        current: { ...base.current, [key]: value },
        draft,
    }
}

export function undoHistory<T>(
    state: PetHistoryState<T>,
    maxEntries = DEFAULT_MAX_HISTORY,
): PetHistoryState<T> {
    const committed = commitHistoryDraft(state, maxEntries)
    if (committed.past.length === 0) return committed
    const previous = committed.past[committed.past.length - 1]
    return {
        current: previous,
        past: committed.past.slice(0, -1),
        future: [...committed.future, committed.current],
        draft: null,
    }
}

export function redoHistory<T>(
    state: PetHistoryState<T>,
    maxEntries = DEFAULT_MAX_HISTORY,
): PetHistoryState<T> {
    const committed = commitHistoryDraft(state, maxEntries)
    if (committed.future.length === 0) return committed
    const next = committed.future[committed.future.length - 1]
    return {
        current: next,
        past: pushPast(committed.past, committed.current, maxEntries),
        future: committed.future.slice(0, -1),
        draft: null,
    }
}

export function canUndo<T>(state: PetHistoryState<T>): boolean {
    if (state.past.length > 0) return true
    return Boolean(state.draft && !samePetConfig(state.draft.before, state.current))
}

export function canRedo<T>(state: PetHistoryState<T>): boolean {
    return state.future.length > 0 && !state.draft
}
