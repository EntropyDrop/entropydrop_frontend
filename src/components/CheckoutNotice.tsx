import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { getIntlLocale, type LangData } from '../constants/lang'
import type { useCheckoutReturn, useCheckoutStart } from '../hooks/useCheckout'
import type { usePaymentStatus } from '../hooks/usePaymentStatus'

const notice = 'shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 border p-3 text-sm leading-relaxed [overflow-wrap:anywhere]'
const amber = 'border-amber-400/30 bg-amber-400/10 text-amber-200'
const retryButton = 'min-h-9 px-3 border border-current cursor-pointer font-bold focus-visible:outline-2 focus-visible:outline-offset-2'

export function PaymentNotice({ current, payment, message, maintenanceAction }: {
    current: LangData
    payment: ReturnType<typeof usePaymentStatus>
    message: string
    maintenanceAction?: ReactNode
}) {
    if (payment.status === 'available') return null
    const action = payment.status === 'maintenance' ? maintenanceAction : null
    return (
        <div className={`${notice} ${amber}`} role="status">
            <span className={action ? 'flex-[1_1_24rem]' : undefined}>{payment.status === 'checking' ? current.checkout.checking
                : payment.status === 'unavailable' ? current.checkout.unavailable : message}</span>
            {action}
            {payment.status === 'unavailable' && (
                <button type="button" className={retryButton} onClick={payment.retry}>{current.figurePrint.retry}</button>
            )}
        </div>
    )
}

export function CheckoutNotice({ current, checkout, error, product }: {
    current: LangData
    checkout: ReturnType<typeof useCheckoutReturn>
    error?: ReturnType<typeof useCheckoutStart>['error']
    product: 'pro' | 'credits' | 'order'
}) {
    const { state, recheck } = checkout
    const c = current.checkout
    const phase = state.phase
    const retryable = phase === 'pending' || phase === 'failed'
    const showOrders = product !== 'order' && (retryable || phase === 'success' || Boolean(error && error !== 'login'))
    const messageRef = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (error || retryable) messageRef.current?.scrollIntoView?.({ block: 'nearest' })
    }, [error, retryable])
    if (phase === 'idle' && !error) return null

    function successText() {
        if (state.phase !== 'success') return ''
        if (product === 'order') return current.modal.paySuccess
        const data = state.result
        if (product === 'credits') {
            return (data.duplicate ? c.packConfirmed : current.credits.purchaseSuccessMsg)
                .replace('{credits}', String(data.credits_awarded))
        }
        const parts = [current.pro.successMessage]
        const date = (iso: string) => new Date(iso).toLocaleDateString(getIntlLocale(current.lang))
        if (data.pro_expires_at) parts.push(current.pro.activeUntil.replace('{date}', date(data.pro_expires_at)))
        if (!data.duplicate && data.credits_awarded && data.credits_awarded > 0) {
            parts.push(current.credits.purchaseSuccessMsg.replace('{credits}', String(data.credits_awarded)))
        }
        if (data.pro_credit_next_grant_at && data.pro_credit_grants_remaining) {
            parts.push(current.pro.nextProGrantInfo
                .replace('{date}', date(data.pro_credit_next_grant_at))
                .replace('{remaining}', String(data.pro_credit_grants_remaining)))
        }
        return parts.join(' · ')
    }

    const message = error === 'login' ? current.common.authRequired
        : error === 'pending' ? c.pending
        : error ? c.startFailed
        : phase === 'success' ? successText()
        : state.phase === 'review' ? {
            refunded: current.figureManagement.statuses.refunded,
            partially_refunded: current.orders.partiallyRefunded,
            refund_pending: current.figureManagement.statuses.refund_pending,
            disputed: current.orders.statuses.disputed,
        }[state.status]
        : phase === 'login' ? c.loginToConfirm
        : phase === 'cancelled' ? c.cancelled
        : phase === 'confirming' ? c.confirming
        : phase === 'failed' ? c.unconfirmed
        : c.pending
    return (
        <div className={`${notice} ${phase === 'success' && !error
            ? 'border-[#a6df7a]/40 bg-[#a6df7a]/10 text-[#c9faa8]' : amber}`}
            ref={messageRef} role={error || retryable ? 'alert' : 'status'}>
            <span>{message}</span>
            {retryable && <button type="button" className={retryButton} onClick={recheck}>{c.recheck}</button>}
            {showOrders && <Link to="/skin/orders" className="underline text-current">{current.user.orders}</Link>}
            {(retryable || (error && error !== 'login')) &&
                <a className="text-current underline" href="mailto:support@entropydrop.com">support@entropydrop.com</a>}
        </div>
    )
}
