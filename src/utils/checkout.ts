import { apiFetch, apiResponseJson } from './api'
import { isStripeId } from './stripeId'

const ALLOWED_STRIPE_HOSTS = new Set([
    'checkout.stripe.com',
    'pay.stripe.com',
    'invoice.stripe.com',
])

export function isTrustedStripeUrl(rawUrl: unknown): string | null {
    if (typeof rawUrl !== 'string' || !rawUrl) return null
    try {
        const parsed = new URL(rawUrl)
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !ALLOWED_STRIPE_HOSTS.has(parsed.hostname)) {
            return null
        }
        return parsed.href
    } catch {
        return null
    }
}

export type Product = 'pro' | 'credits' | 'order'

export interface CheckoutResult {
    status?: string
    duplicate?: boolean
    credits_awarded?: number
    new_balance?: number
    pro_expires_at?: string
    pro_credit_next_grant_at?: string
    pro_credit_grants_remaining?: number
}

export type Confirmation =
    | { phase: 'success'; result: CheckoutResult }
    | { phase: 'review'; status: 'refunded' | 'partially_refunded' | 'refund_pending' | 'disputed' }
    | { phase: 'pending' | 'failed' }

function delay(ms: number, signal: AbortSignal) {
    return new Promise<void>(resolve => {
        const done = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', done)
            resolve()
        }
        const timer = setTimeout(done, ms)
        signal.addEventListener('abort', done, { once: true })
    })
}

/** Only confirmation is retried. Never create a second Checkout Session on return. */
export async function confirmCheckout(
    product: Product,
    sessionId: string,
    orderId: string | null,
    signal: AbortSignal,
): Promise<Confirmation> {
    if (!isStripeId(sessionId)) return { phase: 'failed' }
    const path = product === 'credits' ? '/api/credits/capture'
        : product === 'pro' ? '/api/orders/subscription/activate'
        : `/api/orders/${encodeURIComponent(orderId ?? '')}/pay`
    for (let attempt = 0; attempt < 3; attempt++) {
        signal.throwIfAborted()
        const response = await apiFetch(path, {
            method: 'POST', auth: 'required', signal, skipGlobalError: true,
            body: JSON.stringify({ session_id: sessionId }),
        })
        const data = await apiResponseJson(response)
        signal.throwIfAborted()
        if (response.ok) {
            if (product === 'order' && orderId && data?.id === orderId &&
                ['refunded', 'partially_refunded', 'refund_pending', 'disputed'].includes(data.status)) {
                return { phase: 'review', status: data.status }
            }
            const confirmed = product === 'credits'
                ? Number.isInteger(data?.credits_awarded) && data.credits_awarded > 0 && Number.isFinite(data?.new_balance)
                : product === 'pro' ? data?.status === 'success' && data?.session_id === sessionId
                : data?.id === orderId && ['paid', 'shipping', 'completed'].includes(data.status)
            return confirmed ? { phase: 'success', result: data } : { phase: 'pending' }
        }
        const processing = response.status === 409 ||
            (response.status === 400 && ['Payment not completed', 'Subscription checkout was not completed',
                'Stripe payment is not completed'].includes(data?.detail))
        if (!processing) {
            return { phase: response.status === 408 || response.status === 429 || response.status >= 500
                ? 'pending' : 'failed' }
        }
        if (attempt < 2) await delay(500 * (2 ** attempt), signal)
    }
    return { phase: 'pending' }
}
