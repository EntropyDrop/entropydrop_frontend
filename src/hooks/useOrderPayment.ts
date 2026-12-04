import { useEffect, useRef, useState } from 'react'
import type { LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'

interface Checkout {
    controller: AbortController
}

const ALLOWED_STRIPE_HOSTS = new Set([
    'checkout.stripe.com',
    'pay.stripe.com',
    'invoice.stripe.com',
])

export function isTrustedStripeUrl(rawUrl: unknown): string | null {
    if (typeof rawUrl !== 'string' || !rawUrl) return null
    try {
        const parsed = new URL(rawUrl)
        if (parsed.protocol !== 'https:' || !ALLOWED_STRIPE_HOSTS.has(parsed.hostname)) {
            return null
        }
        return parsed.href
    } catch {
        return null
    }
}

export function useOrderPayment({ authSession, current, onSuccess, onError, onCheckoutCreated }: {
    authSession: string | null
    current: LangData
    onSuccess: (orderId: string) => void
    onError: (message: string) => void
    onCheckoutCreated?: (orderId: string, stripeSessionId: string) => void
}) {
    const checkout = useRef<Checkout | null>(null)
    const [processing, setProcessing] = useState<{ orderId: string | null; session: string } | null>(null)

    useEffect(() => () => {
        const active = checkout.current
        checkout.current = null
        if (active) {
            active.controller.abort()
        }
    }, [authSession])

    const pay = async (orderOrCreate: string | ((signal: AbortSignal) => Promise<string>)) => {
        if (!authSession || checkout.current) return

        const active: Checkout = { controller: new AbortController() }
        checkout.current = active
        let orderId = typeof orderOrCreate === 'string' ? orderOrCreate : null
        setProcessing({ orderId, session: authSession })
        const isCurrent = () => checkout.current === active && !active.controller.signal.aborted
        const finish = () => {
            if (checkout.current === active) {
                checkout.current = null
                setProcessing(null)
            }
        }

        const confirmPayment = async (sessionId: string) => {
            if (!isCurrent() || !orderId) return
            try {
                const response = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, {
                    method: 'POST',
                    signal: active.controller.signal,
                    auth: 'required',
                    skipGlobalError: true,
                    body: JSON.stringify({ session_id: sessionId }),
                })
                const result = await apiResponseJson(response)
                if (!isCurrent()) return
                if (response.ok) {
                    window.dispatchEvent(new Event('user-updated'))
                    onSuccess(orderId)
                } else if (!(response.status === 400 && result.detail === 'Stripe payment is not completed')) {
                    onError(typeof result.detail === 'string' ? result.detail : current.orders.paymentFailed)
                }
            } catch {
                if (isCurrent()) onError(current.orders.paymentFailed)
            } finally {
                finish()
            }
        }

        try {
            if (typeof orderOrCreate === 'function') {
                orderId = await orderOrCreate(active.controller.signal)
                if (!isCurrent()) return
                setProcessing({ orderId, session: authSession })
            }
            if (!orderId) throw new Error(current.orders.paymentFailed)
            const returnUrl = `${window.location.origin}/skin/orders`
            const response = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/create-checkout-session`, {
                method: 'POST',
                signal: active.controller.signal,
                auth: 'required',
                skipGlobalError: true,
                body: JSON.stringify({ return_url: returnUrl }),
            })
            const data = await apiResponseJson(response)
            if (!isCurrent()) return
            if (!response.ok) throw new Error(data.detail || current.orders.paymentFailed)
            if (!data.id) throw new Error(current.orders.paymentFailed)
            onCheckoutCreated?.(orderId, data.id)
            if (['PAID', 'CAPTURE_PENDING'].includes(data.status)) {
                await confirmPayment(data.id)
                return
            }
            const checkoutUrl = isTrustedStripeUrl(data.checkout_url)
            if (!checkoutUrl) {
                throw new Error(current.orders.paymentFailed)
            }
            window.location.assign(checkoutUrl)
        } catch (error) {
            if (isCurrent()) onError(error instanceof Error ? error.message : current.orders.paymentFailed)
            finish()
        }
    }

    return {
        pay,
        isProcessing: !!processing && processing.session === authSession,
        processingOrderId: processing?.session === authSession ? processing.orderId : null,
    }
}
