import { track, trackOnce, trackCheckout } from '../utils/analytics'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiFetch, apiResponseJson } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { isStripeId } from '../utils/stripeId'
import { beginAttempt, finishAttempt } from '../utils/checkoutAttempts'
import { confirmCheckout, isTrustedStripeUrl, type CheckoutResult, type Confirmation, type Product } from '../utils/checkout'

type Attempt = { key: string; retry: number; outcome: Confirmation }
type ReturnState = Confirmation | { phase: 'idle' | 'login' | 'confirming' | 'cancelled' }

/** Scope a return to the payment and account, independent of tab, language and pagination. */
export function useCheckoutReturn(
    product: Product,
    auth: string | null,
    onSuccess?: (data: CheckoutResult) => void,
    onReview?: () => void,
) {
    const [params, setParams] = useSearchParams()
    const id = params.get('session_id')
    const orderId = product === 'order' ? params.get('order_id') : null
    const cancelled = params.get('checkout_cancelled') === '1'
    const key = JSON.stringify([product, auth, orderId, id, cancelled])
    const [retry, setRetry] = useState(0)
    const [attempt, setAttempt] = useState<Attempt | null>(null)
    const [last, setLast] = useState<{ auth: string | null; state: ReturnState } | null>(null)

    const finish = useEffectEvent((state: ReturnState) => {
        // Leaving Checkout doesn't expire its session. Only retire a confirmed attempt.
        if (auth && id && product !== 'order' && state.phase === 'success') finishAttempt(product, auth, id)
        if (state.phase === 'cancelled') track('checkout_cancel', { product })
        if (state.phase === 'success') {
            if (id) void trackCheckout('checkout_confirmed', id, { product })
            window.dispatchEvent(new Event('user-updated'))
            onSuccess?.(state.result)
        } else if (state.phase === 'review') {
            onReview?.()
        }
        setLast({ auth, state })
        setParams(prev => {
            const next = new URLSearchParams(prev)
            for (const name of ['session_id', 'order_id', 'checkout_cancelled', 'payment_redirect']) next.delete(name)
            return next
        }, { replace: true })
    })

    useEffect(() => {
        let active = true
        let timeout: number | undefined
        const controller = new AbortController()
        // Defer until the effect has survived StrictMode's setup/cleanup cycle.
        void Promise.resolve().then(async () => {
            if (!active) return
            if (cancelled) {
                finish({ phase: 'cancelled' })
                return
            }
            if (!id || !auth || (product === 'order' && !orderId)) return
            timeout = window.setTimeout(() => {
                controller.abort()
                if (active) {
                    trackOnce('checkout_pending', id, { product })
                    setAttempt({ key, retry, outcome: { phase: 'pending' } })
                }
            }, 25_000)
            let outcome: Confirmation
            try {
                outcome = await confirmCheckout(product, id, orderId, controller.signal)
            } catch {
                outcome = { phase: 'pending' }
            } finally {
                window.clearTimeout(timeout)
            }
            if (!active || controller.signal.aborted) return
            if (outcome.phase === 'success' || outcome.phase === 'review') finish(outcome)
            else {
                trackOnce(outcome.phase === 'failed' ? 'checkout_failed' : 'checkout_pending', id, { product })
                setAttempt({ key, retry, outcome })
            }
        })
        return () => {
            active = false
            window.clearTimeout(timeout)
            controller.abort()
        }
    }, [product, id, orderId, auth, cancelled, key, retry])

    const state: ReturnState = cancelled ? { phase: 'cancelled' }
        : !id ? last?.auth === auth ? last.state : { phase: 'idle' }
        : !auth ? { phase: 'login' }
        : product === 'order' && !orderId ? { phase: 'failed' }
        : attempt?.key === key && attempt.retry === retry ? attempt.outcome : { phase: 'confirming' }
    return {
        state,
        blocked: Boolean(id) && !cancelled,
        recheck: () => setRetry(v => v + 1),
        dismiss: () => setLast(null),
    }
}

type StartError = 'login' | 'failed' | 'pending'

export interface CheckoutStartOptions {
    onQuoteChanged?: (message: string) => void
}

export function useCheckoutStart(
    product: 'credits' | 'pro',
    auth: string | null,
    enabled: boolean,
    options?: CheckoutStartOptions,
) {
    const active = useRef<AbortController | null>(null)
    const onQuoteChangedRef = useRef(options?.onQuoteChanged)
    onQuoteChangedRef.current = options?.onQuoteChanged
    const [state, setState] = useState<{ auth: string | null; busy: boolean; error?: StartError } | null>(null)

    useLayoutEffect(() => {
        const reset = () => {
            active.current?.abort()
            active.current = null
            setState(null)
        }
        const onShow = (e: PageTransitionEvent) => {
            if (e.persisted) reset()
        }
        window.addEventListener('pageshow', onShow)
        return () => {
            reset()
            window.removeEventListener('pageshow', onShow)
        }
    }, [auth, enabled])

    useEffect(() => {
        if (state?.error === 'failed' || state?.error === 'pending') {
            track(state.error === 'failed' ? 'checkout_failed' : 'checkout_pending', { product })
        }
    }, [state, product])

    async function begin(values: Record<string, string | number>) {
        if (!enabled || active.current) return
        if (!auth) {
            setState({ auth, busy: false, error: 'login' })
            return
        }
        const controller = new AbortController()
        active.current = controller
        setState({ auth, busy: true })
        const timeout = window.setTimeout(() => {
            if (active.current !== controller) return
            controller.abort()
            active.current = null
            setState({ auth, busy: false, error: 'failed' })
        }, 20_000)
        try {
            const path = product === 'credits' ? '/api/credits/purchase' : '/api/orders/subscription/create'
            const attempt = beginAttempt(product, auth, values)
            const response = await apiFetch(path, {
                method: 'POST', auth: 'required', skipGlobalError: true, signal: controller.signal,
                headers: { 'Idempotency-Key': attempt.key },
                body: JSON.stringify({ ...values, return_url: window.location.origin + '/' + product }),
            })
            const data = await apiResponseJson(response).catch(() => null)
            if (active.current !== controller) return
            const detail = data?.detail
            const detailCode = detail && typeof detail === 'object' && !Array.isArray(detail)
                ? (detail as { code?: unknown }).code
                : undefined
            if (response.status === 409 && detailCode === 'checkout_pending') {
                active.current = null
                setState({ auth, busy: false, error: 'pending' })
                return
            }
            if (response.status === 409 && (detailCode === 'checkout_closed' || detailCode === 'checkout_conflict')) {
                attempt.discard()
                active.current = null
                setState({ auth, busy: false, error: 'failed' })
                return
            }
            if (response.status === 409 && (detailCode === 'quote_changed' || values.action === 'upgrade')) {
                attempt.discard()
                active.current = null
                const message = values.action === 'purchase' ? '' : extractApiErrorMessage(detail, '')
                if (onQuoteChangedRef.current) {
                    setState({ auth, busy: false })
                    onQuoteChangedRef.current(message)
                } else {
                    setState({ auth, busy: false, error: 'failed' })
                }
                return
            }
            const url = isTrustedStripeUrl(data?.checkout_url)
            const confirmed = data?.checkout_status === 'complete' || data?.checkout_status === 'fulfilled'
            if (!response.ok || !isStripeId(data?.session_id)
                || (!url && !confirmed)) {
                active.current = null
                setState({ auth, busy: false, error: data?.checkout_status === 'manual_review' ? 'pending' : 'failed' })
                return
            }
            const expectedAmountCents = typeof values.expected_amount_cents === 'number' ? values.expected_amount_cents : null
            const expectedCredits = typeof values.expected_credits === 'number' ? values.expected_credits : null
            const returnedAmountCents = typeof data.amount_cents === 'number'
                ? data.amount_cents
                : typeof data.amount_usd === 'number'
                    ? Math.round(data.amount_usd * 100)
                    : null
            const returnedCredits = typeof data.credits === 'number'
                ? data.credits
                : typeof data.immediate_bonus_credits === 'number'
                    ? data.immediate_bonus_credits
                    : null
            const quoteDrifted =
                (expectedAmountCents !== null && returnedAmountCents !== expectedAmountCents)
                || (expectedCredits !== null && returnedCredits !== expectedCredits)
            if (quoteDrifted) {
                active.current = null
                if (onQuoteChangedRef.current) {
                    setState({ auth, busy: false })
                    onQuoteChangedRef.current('')
                } else {
                    setState({ auth, busy: false, error: 'failed' })
                }
                return
            }
            attempt.remember(data.session_id)
            if (confirmed) {
                window.location.assign(`${window.location.origin}/${product}?session_id=${encodeURIComponent(data.session_id)}`)
            } else if (url) {
                void trackCheckout('checkout_start', data.session_id, { product, pack: values.amount,
                    tier: values.tier, days: values.action === 'upgrade' ? undefined : values.duration_days, action: values.action })
                window.location.assign(url)
            }
        } catch {
            if (active.current !== controller) return
            active.current = null
            setState({ auth, busy: false, error: 'failed' })
        } finally {
            window.clearTimeout(timeout)
        }
    }

    return { begin, busy: state?.auth === auth && state.busy, error: state?.auth === auth ? state.error : undefined }
}
