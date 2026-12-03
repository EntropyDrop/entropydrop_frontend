import { useEffect, useRef, useState } from 'react'
import type { LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'

interface Checkout {
    popup: Window
    controller: AbortController
    timer?: number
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
            window.clearInterval(active.timer)
            active.controller.abort()
            active.popup.close()
        }
    }, [authSession])

    const pay = async (orderOrCreate: string | ((signal: AbortSignal) => Promise<string>)) => {
        if (!authSession || checkout.current) return
        // Open during the click, before the request, so browsers retain user activation.
        const width = 600, height = 720
        const left = window.screenX + (window.innerWidth - width) / 2
        const top = window.screenY + (window.innerHeight - height) / 2
        const popup = window.open('', '_blank', `width=${width},height=${height},left=${left},top=${top}`)
        if (!popup) {
            onError(current.orders.popupBlocked)
            return
        }

        const active: Checkout = { popup, controller: new AbortController() }
        checkout.current = active
        let orderId = typeof orderOrCreate === 'string' ? orderOrCreate : null
        setProcessing({ orderId, session: authSession })
        const isCurrent = () => checkout.current === active && !active.controller.signal.aborted
        const finish = () => {
            window.clearInterval(active.timer)
            if (checkout.current === active) {
                checkout.current = null
                setProcessing(null)
            }
            popup.close()
        }

        const confirmPayment = async (sessionId: string) => {
            window.clearInterval(active.timer)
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
            popup.document.title = current.modal.payOrder
            popup.document.body.textContent = current.orders.openingPayment
            if (typeof orderOrCreate === 'function') {
                orderId = await orderOrCreate(active.controller.signal)
                if (!isCurrent()) return
                setProcessing({ orderId, session: authSession })
            }
            if (!orderId) throw new Error(current.orders.paymentFailed)
            if (popup.closed) { finish(); return }
            const returnUrl = `${window.location.origin}/credits?payment_redirect=1`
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
            if (popup.closed) { finish(); return }
            const checkoutUrl = isTrustedStripeUrl(data.checkout_url)
            if (!checkoutUrl) {
                throw new Error(current.orders.paymentFailed)
            }
            popup.location.href = checkoutUrl
            active.timer = window.setInterval(() => {
                if (popup.closed) void confirmPayment(data.id)
            }, 500)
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
