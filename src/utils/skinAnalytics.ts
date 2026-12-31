import { track, trackOnce } from './analytics'

export function queueBucket(count?: number) {
    if (count === undefined || !Number.isSafeInteger(count) || count < 0) return 'unknown'
    return count === 0 ? 'none' : count <= 5 ? 'short' : 'long'
}

type Mode = 'aigc_image_to_skin' | 'aigc_text_to_skin' | 'aigc_image_edit_to_skin'

// Snapshot the controls at submit time. A different model may be selected by the
// time the task finishes. Keep the clock and job key out of Umami payloads.
export function skinSubmission(mode: Mode, model: string, isPrivate: boolean, queued: number | undefined, repeat: boolean) {
    return {
        startedAt: Date.now(),
        props: {
            mode: mode === 'aigc_text_to_skin' ? 'text' : mode === 'aigc_image_to_skin' ? 'image' : 'edit',
            model: /^(?:SKING_DDJ_)?(v\d{2,4}[a-z]?)$/.exec(model)?.[1] ?? 'unknown',
            visibility: isPrivate ? 'private' : 'public',
            queue: queueBucket(queued),
            repeat: repeat ? 'yes' : 'no',
        },
    }
}

export type SkinSubmission = ReturnType<typeof skinSubmission>

export function elapsedSubmission({ startedAt, props }: SkinSubmission) {
    const seconds = (Date.now() - startedAt) / 1000
    const wait = seconds < 15 ? 'lt15' : seconds < 30 ? '15to30' : seconds < 60 ? '30to60'
        : seconds < 120 ? '60to120' : 'gte120'
    return { ...props, wait }
}

export function submissionFailure(status: number, detail: unknown) {
    if (status === 403 && detail === 'Insufficient credits') {
        track('credits_insufficient', { product: 'skin' })
        return 'credits'
    }
    if (status === 401 || status === 403) return 'access'
    if (status === 429) return 'rate_limit'
    return 'request'
}

export function skinProGate(reason: 'private' | 'commercial' | 'model' | 'priority') {
    trackOnce('pro_gate_view', 'skin-' + reason, { product: 'skin', reason })
}
