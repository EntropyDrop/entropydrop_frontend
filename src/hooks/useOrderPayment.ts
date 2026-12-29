import { useLayoutEffect, useRef, useState } from 'react'
import type { LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { isStripeId } from '../utils/stripeId'
import { isTrustedStripeUrl } from '../utils/checkout'
import type { usePaymentStatus } from './usePaymentStatus'
import { useNavigate } from 'react-router-dom'

class OrderCheckoutUserError extends Error {}

function isPendingPaymentConflictDetail(detail: unknown): boolean {
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        return (detail as { code?: unknown }).code === 'payment_pending'
    }
    if (typeof detail === 'string') {
        return /payment\s+(confirmation\s+)?is\s+(still\s+)?pending|payment\s+pending/i.test(detail)
    }
    return false
}

export function useOrderPayment({ authSession, current, payment, onError, onCheckoutCreated }: {
    authSession: string | null
    current: LangData
    payment: Pick<ReturnType<typeof usePaymentStatus>, 'isPaymentEnabled' | 'isFigurePaymentEnabled'>
    onError: (message: string) => void
    onCheckoutCreated?: (orderId: string, stripeSessionId: string) => void
}) {
    const navigate = useNavigate()
    const checkout = useRef<AbortController | null>(null)
    const [processing, setProcessing] = useState<{ orderId: string | null; session: string } | null>(null)

    useLayoutEffect(() => {
        const clear = () => {
            checkout.current?.abort()
            checkout.current = null
            setProcessing(null)
        }
        const restore = (event: PageTransitionEvent) => {
            if (!event.persisted) return
            clear()
        }
        window.addEventListener('pageshow', restore)
        return () => {
            clear()
            window.removeEventListener('pageshow', restore)
        }
    }, [authSession, payment.isPaymentEnabled, payment.isFigurePaymentEnabled])

    const pay = async (orderOrCreate: string | ((signal: AbortSignal) => Promise<string>), physical = true) => {
        const allowed = physical ? payment.isFigurePaymentEnabled : payment.isPaymentEnabled
        if (!allowed || !authSession || checkout.current) return

        const active = new AbortController()
        checkout.current = active
        let orderId = typeof orderOrCreate === 'string' ? orderOrCreate : null
        setProcessing({ orderId, session: authSession })
        const isCurrent = () => checkout.current === active && !active.signal.aborted
        const finish = () => {
            if (checkout.current === active) {
                checkout.current = null
                setProcessing(null)
            }
        }

        const timer = window.setTimeout(() => {
            if (!isCurrent()) return
            active.abort()
            finish()
            onError(current.checkout.startFailed)
        }, 25_000)
        try {
            if (typeof orderOrCreate === 'function') {
                orderId = await orderOrCreate(active.signal)
                if (!isCurrent()) return
                setProcessing({ orderId, session: authSession })
            }
            if (!orderId) throw new Error(current.checkout.startFailed)
            const returnUrl = `${window.location.origin}/skin/orders`
            const response = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/create-checkout-session`, {
                method: 'POST',
                signal: active.signal,
                auth: 'required',
                skipGlobalError: true,
                body: JSON.stringify({ return_url: returnUrl }),
            })
            const data = await apiResponseJson(response).catch(() => null)
            if (!isCurrent()) return
            if (!response.ok || !isStripeId(data?.id)) {
                if (response.status === 409) {
                    const detail = data?.detail
                    const message = isPendingPaymentConflictDetail(detail)
                        ? current.checkout.pending
                        : extractApiErrorMessage(detail, current.checkout.startFailed)
                    throw new OrderCheckoutUserError(message)
                }
                throw new Error(current.checkout.startFailed)
            }
            onCheckoutCreated?.(orderId, data.id)
            if (['PAID', 'CAPTURE_PENDING'].includes(data.status)) {
                // Use the same account-bound confirmation and retry path as a return from Stripe.
                const params = new URLSearchParams({ order_id: orderId, session_id: data.id })
                navigate(`/skin/orders?${params}`, { replace: true })
                finish()
                return
            }
            const checkoutUrl = isTrustedStripeUrl(data.checkout_url)
            if (!checkoutUrl) {
                throw new Error(current.checkout.startFailed)
            }
            window.location.assign(checkoutUrl)
        } catch (error) {
            if (isCurrent()) {
                const message = error instanceof OrderCheckoutUserError
                    ? error.message
                    : error instanceof Error && !orderId
                        ? error.message
                        : current.checkout.startFailed
                onError(message)
            }
            finish()
        } finally {
            window.clearTimeout(timer)
        }
    }

    return {
        pay,
        isProcessing: !!processing && processing.session === authSession,
        processingOrderId: processing?.session === authSession ? processing.orderId : null,
    }
}
