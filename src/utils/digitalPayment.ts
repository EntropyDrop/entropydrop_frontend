import { apiFetch, apiResponseJson } from './api'

export interface DigitalPayment {
    status: 'paid' | 'refund_pending' | 'partially_refunded' | 'refunded'
    dispute: 'open' | 'lost' | null
    total_cents: number
    refunded_cents: number
    pending_cents: number
    checked_at: string
    stripe_payment_intent_id: string
}

/** Only a verified snapshot of this purchase can change the visible amount or receipt. */
export async function checkDigitalPayment(
    order: { id: string; total_price: number | null; stripe_payment_intent_id?: string | null },
    signal: AbortSignal,
): Promise<DigitalPayment> {
    const result = await apiFetch(`/api/orders/${encodeURIComponent(order.id)}/payment-status`, {
        signal, auth: 'required', skipGlobalError: true, cache: 'no-store',
    })
    if (!result.ok) throw new Error('No verified payment data')
    const data = await apiResponseJson(result)
    if (data?.order_id !== order.id || typeof data.stripe_payment_intent_id !== 'string'
        || (order.stripe_payment_intent_id && order.stripe_payment_intent_id !== data.stripe_payment_intent_id)
        || typeof data.checked_at !== 'string' || !Number.isFinite(Date.parse(data.checked_at))
        || ![null, 'open', 'lost'].includes(data.dispute)) {
        throw new Error('Payment verification failed')
    }
    const { total_cents: total, refunded_cents: refunded, pending_cents: pending } = data
    if (![total, refunded, pending].every(Number.isSafeInteger) || total <= 0 || refunded < 0 || pending < 0
        || refunded + pending > total || (order.total_price != null && Math.round(order.total_price * 100) !== total)) {
        throw new Error('Payment amount mismatch')
    }
    const expected = pending ? 'refund_pending' : refunded === total ? 'refunded' : refunded ? 'partially_refunded' : 'paid'
    if (data.status !== expected) throw new Error('Inconsistent refund state')
    return data
}
