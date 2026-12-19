import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiFetch, apiResponseJson } from '../utils/api'
import { confirmCheckout, isTrustedStripeUrl, type CheckoutResult, type Confirmation, type Product } from '../utils/checkout'

type Attempt = { key: string; retry: number; outcome: Confirmation }
type ReturnState = Confirmation | { phase: 'idle' | 'login' | 'confirming' | 'cancelled' }

/** Scope a return to the payment and account, independent of tab, language and pagination. */
export function useCheckoutReturn(product: Product, auth: string | null, onSuccess?: (data: CheckoutResult) => void) {
    const [params, setParams] = useSearchParams()
    const id = params.get('session_id')
    const orderId = product === 'order' ? params.get('order_id') : null
    const cancelled = params.get('checkout_cancelled') === '1'
    const key = JSON.stringify([product, auth, orderId, id, cancelled])
    const [retry, setRetry] = useState(0)
    const [attempt, setAttempt] = useState<Attempt | null>(null)
    const [last, setLast] = useState<{ auth: string | null; state: ReturnState } | null>(null)

    const finish = useEffectEvent((state: ReturnState) => {
        if (state.phase === 'success') {
            window.dispatchEvent(new Event('user-updated'))
            onSuccess?.(state.result)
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
                if (active) setAttempt({ key, retry, outcome: { phase: 'pending' } })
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
            if (outcome.phase === 'success') finish(outcome)
            else setAttempt({ key, retry, outcome })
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

type StartError = 'login' | 'failed'

export function useCheckoutStart(product: 'credits' | 'pro', auth: string | null, enabled: boolean) {
    const active = useRef<AbortController | null>(null)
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
            const response = await apiFetch(path, {
                method: 'POST', auth: 'required', skipGlobalError: true, signal: controller.signal,
                body: JSON.stringify({ ...values, return_url: window.location.origin + '/' + product }),
            })
            const data = await apiResponseJson(response)
            if (active.current !== controller) return
            const url = isTrustedStripeUrl(data?.checkout_url)
            if (!response.ok || !data?.session_id || !url) {
                active.current = null
                setState({ auth, busy: false, error: 'failed' })
                return
            }
            window.location.assign(url)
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
