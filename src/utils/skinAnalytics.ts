import { track, trackOnce } from './analytics'
import { enums } from './analyticsPolicy'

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

export type SkinSubmission = ReturnType<typeof skinSubmission> & {
    timing?: { queue_wait: string; processing: string; poll_delay: string }
}

// Freeze the first successful poll. Later history requests may be minutes
// after delivery and must not be mistaken for the original observation delay.
export function readySubmission(task: SkinSubmission, data: unknown): SkinSubmission {
    if (task.timing || !data || typeof data !== 'object') return task
    const { queue_wait, processing, poll_delay } = data as Record<string, unknown>
    const allowed = (value: unknown): value is string =>
        typeof value === 'string' && enums.queue_wait.split(' ').includes(value)
    if (!allowed(queue_wait) || !allowed(processing) || !allowed(poll_delay)) return task
    return { ...task, timing: { queue_wait, processing, poll_delay } }
}

export function elapsedSubmission({ startedAt, props, timing }: SkinSubmission) {
    const seconds = (Date.now() - startedAt) / 1000
    const wait = seconds < 15 ? 'lt15' : seconds < 30 ? '15to30' : seconds < 60 ? '30to60'
        : seconds < 120 ? '60to120' : 'gte120'
    return { ...props, ...timing, wait }
}

// From opening the modal (including a cold JS chunk) to its first ready
// texture. A hidden tab may only report the exposure when it becomes visible.
export function previewSubmission(task: SkinSubmission, openedAt: number | undefined, readyAt: number) {
    const props = elapsedSubmission(task)
    if (!Number.isFinite(readyAt) || openedAt === undefined || !Number.isFinite(openedAt) || readyAt < openedAt) return props
    const seconds = (readyAt - openedAt) / 1000
    const result_load = seconds < 1 ? 'lt1' : seconds < 3 ? '1to3' : seconds < 5 ? '3to5'
        : seconds < 15 ? '5to15' : seconds < 30 ? '15to30' : seconds < 60 ? '30to60'
        : seconds < 120 ? '60to120' : seconds < 300 ? '120to300' : 'gte300'
    return { ...props, result_load }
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
