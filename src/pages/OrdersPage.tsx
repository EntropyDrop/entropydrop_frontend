import { formatCreditAmount } from '../utils/creditAmount'
import { useAuthSession } from '../hooks/useAuthSession'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { useOrderPayment } from '../hooks/useOrderPayment'
import { useCheckoutReturn } from '../hooks/useCheckout'
import { CheckoutNotice, PaymentNotice } from '../components/CheckoutNotice'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { OrderKitDetails } from './figure/print/KitSpecificationsDetails'
import type { OrderStickerRecord } from './figure/print/orderSticker'
import type { KitSpecificationRecord } from './figure/print/kitSpecifications'
import { groupOrderItems } from './figure/print/orderItems'
import { getOrderPrintModel, FIGURE_MODELS, getFigureModelName } from './figure/print/figureModels'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { Icon } from '@iconify/react'
import { useCallback, useState, useEffect } from 'react'
import { FigureOrderStatus } from '../components/FigureOrderStatus'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { type LangData } from '../constants/lang'
import { OrderShippingDetails, type ShippingSnapshot } from '../components/OrderShippingDetails'
import { Skin2DImg } from '../components/Skin2DImg'
import { ConfirmModal } from '../components/ConfirmModal'
import { apiFetch, apiResponseJson } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { lazyPreview } from '../components/lazyPreview'
import { checkDigitalPayment, type DigitalPayment } from '../utils/digitalPayment'
import { formatDate } from '../utils/date'

const Skin3DModal = lazyPreview(() => import('../components/Skin3DModal').then(m => m.Skin3DModal))
const FigureOrderPreviewModal = lazyPreview(() =>
    import('./figure/print/FigureOrderPreviewModal').then(m => m.FigureOrderPreviewModal),
)

interface OrdersPageProps {
    current: LangData
}

interface OrderItem extends KitSpecificationRecord, OrderStickerRecord {
    id: string
    order_id: string
    skin_url?: string
    refer_log_id?: string | null
    model_type: string
    price: number
    created_at: string
}

interface Order {
    verified?: DigitalPayment
    stripe_checkout_session_id?: string | null
    stripe_payment_intent_id?: string | null
    credits?: number
    discount_amount?: number
    global_discount_bps?: number
    global_discount_amount?: number
    id: string
    payment_method?: 'usd' | 'credits' | string
    credits_charged?: number
    credits_refunded?: boolean
    order_type?: string
    status: string
    price: number
    shipping_fee: number
    total_price: number | null
    created_at: string
    paid_at?: string | null
    goods_status?: string
    figure_review_status?: string
    figure_review_reason?: string
    refund_status?: string
    shipping_carrier?: string
    tracking_number?: string
    items?: OrderItem[]
    address?: ShippingSnapshot | null
}

const paidStatuses = new Set([
    'paid',
    'shipping',
    'completed',
    'refund_pending',
    'refunded',
    'partially_refunded',
    'disputed',
])
const refundStatuses = new Set(['refund_pending', 'refunded', 'partially_refunded'])
const hasDigitalPayment = (order: Order) => (order.order_type === 'credits' || order.order_type === 'subscription')
    && Boolean(order.stripe_checkout_session_id)
const orderReference = (id: string) => id.replace(/^credit:/, 'CREDIT-')

function subscriptionName(current: LangData, modelType: string) {
    return current.orders.subscriptions[modelType as keyof typeof current.orders.subscriptions] || modelType
}

export function OrdersPage({ current }: OrdersPageProps) {
    const authSession = useAuthSession()
    const payment = usePaymentStatus()
    const [searchParams] = useSearchParams()
    const linkedOrder = searchParams.get('order')
    const ordersRequests = useLatestRequest()
    const receiptRequests = useLatestRequest()
    const [orders, setOrders] = useState<Order[]>([])
    const [loading, setLoading] = useState(true)
    const [page, setPage] = useState(1)
    const [hasMore, setHasMore] = useState(true)
    const [loadingMore, setLoadingMore] = useState(false)
    const [error, setError] = useState<'operationFailed' | 'networkError' | null>(null)
    const [receiptAction, setReceiptAction] = useState<{ id: string; verifyOnly: boolean } | null>(null)
    const [receiptError, setReceiptError] = useState<{ id: string; verification: boolean } | null>(null)
    const navigate = useNavigate()
    const [modalConfig, setModalConfig] = useState<{
        isOpen: boolean
        title: string
        message: string
        type: 'info' | 'error' | 'warning' | 'success'
        onConfirm?: () => Promise<void>
    }>({
        isOpen: false,
        title: '',
        message: '',
        type: 'info',
    })

    const [skin3DModalConfig, setSkin3DModalConfig] = useState<{
        isOpen: boolean
        textureUrl: string | null
        modelType?: string
        modelName?: string
    }>({
        isOpen: false,
        textureUrl: null,
    })

    const closePreview = useCallback(() => setSkin3DModalConfig({ isOpen: false, textureUrl: null }), [])
    const figurePreview = FIGURE_MODELS.some((model) => Boolean(model.orderModelType) && model.orderModelType === skin3DModalConfig.modelType)

    const fetchOrders = useCallback(
        async (pageNum = 1, append = false) => {
            if (!authSession) return

            const ticket = ordersRequests.begin()
            try {
                setError(null)
                if (append) {
                    setLoadingMore(true)
                } else {
                    setLoading(true)
                }
                const response = await apiFetch(
                    linkedOrder
                        ? `/api/orders/${encodeURIComponent(linkedOrder)}`
                        : `/api/orders?page=${pageNum}&page_size=10&include_credit_purchases=true`,
                    { signal: ticket.signal, auth: 'required', skipGlobalError: true },
                )
                if (response.ok) {
                    const result = await apiResponseJson(response)
                    if (!ticket.isCurrent()) return
                    const data = linkedOrder ? { items: [result], total_pages: 1 } : result
                    if (append) {
                        setOrders((prev) => [...prev, ...data.items])
                    } else {
                        setOrders(data.items)
                    }
                    setHasMore(pageNum < data.total_pages)
                    setPage(pageNum)
                } else {
                    if (ticket.isCurrent()) setError('operationFailed')
                }
            } catch {
                if (ticket.isCurrent()) setError('networkError')
            } finally {
                if (ticket.isCurrent()) {
                    setLoading(false)
                    setLoadingMore(false)
                }
            }
        },
        [authSession, linkedOrder, ordersRequests],
    )

    const { pay, processingOrderId } = useOrderPayment({
        authSession,
        current,
        payment,
        onCheckoutCreated: (id, stripeSessionId) =>
            setOrders((previous) =>
                previous.map((order) =>
                    order.id === id ? { ...order, stripe_checkout_session_id: stripeSessionId } : order,
                ),
            ),
        onError: (message) =>
            setModalConfig({ isOpen: true, title: current.modal.payOrder, message, type: 'error' }),
    })

    useEffect(() => {
        closePreview()
        setOrders([])
        setPage(1)
        if (authSession) void fetchOrders()
        return () => {
            ordersRequests.cancel()
        }
    }, [authSession, linkedOrder, closePreview, fetchOrders, ordersRequests])

    const refreshOrders = () => { void fetchOrders() }
    const checkout = useCheckoutReturn('order', authSession, refreshOrders, refreshOrders)

    useEffect(() => {
        setReceiptAction(null)
        setReceiptError(null)
        return () => receiptRequests.cancel()
    }, [authSession, linkedOrder, receiptRequests])

    function buildRefundMailto(order: Order) {
        const refId = order.order_type === 'credits' ? orderReference(order.id) : order.id
        const itemSummary =
            order.order_type === 'credits'
                ? `${current.orders.creditPurchase} (${current.orders.purchasedCredits.replace('{credits}', String(order.credits ?? 0))})`
                : order.order_type === 'subscription'
                  ? subscriptionName(current, order.items?.[0]?.model_type || 'pro-plus')
                  : (order.items?.map((i) => getFigureModelName(i.model_type)).join(', ') || current.orders.orderItems)
        const amountStr =
            order.payment_method === 'credits' && (order.credits_charged ?? 0) > 0
                ? `${formatCreditAmount(current, order.credits_charged ?? 0)}${order.total_price ? ` + $${Number(order.total_price).toFixed(2)} USD` : ''}`
                : order.total_price != null
                  ? `$${Number(order.total_price).toFixed(2)} USD`
                  : 'N/A'
        const stripeRef = order.stripe_payment_intent_id || order.stripe_checkout_session_id || 'N/A'
        const subject = current.orders.refundEmailSubject.replace('{orderId}', refId)
        const body = current.orders.refundEmailBody
            .replace('{orderId}', refId)
            .replace('{itemSummary}', itemSummary)
            .replace('{amount}', amountStr)
            .replace('{stripeRef}', stripeRef)
        return `mailto:support@entropydrop.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    }

    function paymentStatusLabel(status: string) {
        const labels: Record<string, string> = {
            refund_pending: current.figureManagement.statuses.refund_pending,
            refunded: current.figureManagement.statuses.refunded,
            partially_refunded: current.orders.partiallyRefunded,
        }
        return labels[status] || current.orders.statuses[status as keyof typeof current.orders.statuses] || status
    }

    function checkedStatus(order: Order) {
        const dispute = order.verified?.dispute
        if (dispute === 'lost') return current.checkout.disputeLost
        if (dispute === 'open' || order.status === 'disputed') return current.orders.statuses.disputed
        return paymentStatusLabel(refundStatuses.has(order.status) ? order.status : 'paid')
    }

    async function checkOrDownload(order: Order, verifyOnly: boolean) {
        if (receiptAction || !authSession) return
        const ticket = receiptRequests.begin()
        setReceiptAction({ id: order.id, verifyOnly })
        let verifying = hasDigitalPayment(order)
        // Three provider reads can take up to 15 seconds each. Never leave all receipt controls locked.
        const timeout = window.setTimeout(() => {
            if (!ticket.isCurrent()) return
            receiptRequests.cancel()
            setReceiptError({ id: order.id, verification: verifying })
            setReceiptAction(null)
        }, 50_000)
        setReceiptError(null)
        try {
            const isCredit = order.order_type === 'credits'
            const isSubscription = order.order_type === 'subscription'
            if (verifying) {
                const verified = await checkDigitalPayment(order, ticket.signal)
                if (!ticket.isCurrent()) return
                order = {
                    ...order, verified, status: verified.status,
                    total_price: verified.total_cents / 100,
                    stripe_payment_intent_id: verified.stripe_payment_intent_id,
                }
                const updated = order
                setOrders(previous => previous.map(existing => existing.id === updated.id ? updated : existing))
                if (verifyOnly) return
                verifying = false
            }
            const total = order.total_price
            if (total == null || !Number.isFinite(total) || total <= 0) throw new Error('Invalid receipt amount')
            const { createOrderReceipt } = await import('../utils/orderReceipt')
            if (!ticket.isCurrent()) return
            const verified = order.verified
            const itemPrice = verified?.tax_behavior === 'exclusive'
                ? (verified.total_cents - (verified.tax_cents ?? 0)) / 100 : total
            const items = isCredit
                ? [
                      {
                          name: `${current.orders.creditPurchase} (${current.orders.purchasedCredits.replace('{credits}', String(order.credits))})`,
                          quantity: 1,
                          unitPrice: itemPrice,
                          subtotal: itemPrice,
                      },
                  ]
                : groupOrderItems(order.items ?? []).map(({ item, quantity, subtotal }) => ({
                      name: isSubscription
                          ? subscriptionName(current, item.model_type)
                          : item.kit_specifications_snapshot?.product_name || getFigureModelName(item.model_type),
                      quantity,
                      unitPrice: item.price,
                      subtotal,
                  }))
            const isPhysical = !isCredit && !isSubscription
            const pdf = await createOrderReceipt(
                {
                    orderId: orderReference(order.id),
                    paidAt: order.paid_at,
                    status: checkedStatus(order),
                    checkedAt: order.verified?.checked_at,
                    refunded: order.verified ? order.verified.refunded_cents / 100 : undefined,
                    pending: order.verified ? order.verified.pending_cents / 100 : undefined,
                    showOriginalAmount: refundStatuses.has(order.status) || order.status === 'disputed' || Boolean(order.verified?.dispute),
                    isPhysical,
                    stripeSessionId: order.stripe_checkout_session_id,
                    stripePaymentIntentId: order.stripe_payment_intent_id,
                    stripeInvoiceId: verified?.stripe_invoice_id,
                    tax: verified?.tax_cents ? verified.tax_cents / 100 : undefined,
                    taxIncluded: verified?.tax_behavior === 'inclusive',
                    items,
                    itemsSubtotal: isPhysical ? order.price : undefined,
                    shipping: isPhysical ? order.shipping_fee : undefined,
                    discount: isPhysical ? order.discount_amount : undefined,
                    total,
                },
                current,
                ticket.signal,
            )
            if (ticket.isCurrent()) pdf.save(`EntropyDrop-receipt-${orderReference(order.id)}.pdf`)
        } catch {
            if (ticket.isCurrent()) setReceiptError({ id: order.id, verification: verifying })
        } finally {
            window.clearTimeout(timeout)
            if (ticket.isCurrent()) setReceiptAction(null)
        }
    }

    const handleCancelOrder = (orderId: string) => {
        setModalConfig({
            isOpen: true,
            title: current.orders.cancelOrder,
            message: current.orders.confirmCancel,
            type: 'warning',
            onConfirm: () => executeCancelOrder(orderId),
        })
    }

    const executeCancelOrder = async (orderId: string) => {
        try {
            const response = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
                method: 'PUT',
                auth: 'required',
                skipGlobalError: true,
            })
            if (response.status === 409) {
                void fetchOrders()
                setModalConfig({
                    isOpen: true,
                    title: current.orders.cancelFailed,
                    message: current.checkout.unconfirmed,
                    type: 'warning',
                })
                return
            }
            if (response.ok) {
                window.dispatchEvent(new Event('user-updated'))
                setModalConfig({
                    isOpen: true,
                    title: current.orders.tip,
                    message: current.orders.cancelSuccess,
                    type: 'success',
                })
                void fetchOrders()
            } else {
                setModalConfig({
                    isOpen: true,
                    title: current.orders.cancelFailed,
                    message: current.orders.operationFailed,
                    type: 'error',
                })
            }
        } catch {
            setModalConfig({
                isOpen: true,
                title: current.orders.networkTitle,
                message: current.orders.networkError,
                type: 'error',
            })
        }
    }

    const handleDeleteOrderItem = (itemId: string, quantity: number) => {
        setModalConfig({
            isOpen: true,
            title: quantity > 1 ? current.orders.removeOne : current.orders.deleteItem,
            message: quantity > 1 ? current.orders.confirmRemoveOne : current.orders.confirmDelete,
            type: 'error',
            onConfirm: () => executeDeleteOrderItem(itemId),
        })
    }

    const executeDeleteOrderItem = async (itemId: string) => {
        try {
            const response = await apiFetch(`/api/orders/items/${encodeURIComponent(itemId)}`, {
                method: 'DELETE',
                auth: 'required',
                skipGlobalError: true,
            })
            if (response.ok) {
                window.dispatchEvent(new Event('user-updated'))
                setModalConfig({
                    isOpen: true,
                    title: current.orders.tip,
                    message: current.orders.deleteSuccess,
                    type: 'success',
                })
                void fetchOrders()
            } else {
                setModalConfig({
                    isOpen: true,
                    title: current.orders.deleteFailed,
                    message: current.orders.operationFailed,
                    type: 'error',
                })
            }
        } catch {
            setModalConfig({
                isOpen: true,
                title: current.orders.networkTitle,
                message: current.orders.networkError,
                type: 'error',
            })
        }
    }

    const handleDeleteOrder = (orderId: string) => {
        setModalConfig({
            isOpen: true,
            title: current.orders.deleteOrder,
            message: current.orders.confirmDeleteOrder,
            type: 'error',
            onConfirm: () => executeDeleteOrder(orderId),
        })
    }

    const executeDeleteOrder = async (orderId: string) => {
        try {
            const response = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}`, {
                method: 'DELETE',
                auth: 'required',
                skipGlobalError: true,
            })
            if (response.ok) {
                window.dispatchEvent(new Event('user-updated'))
                setModalConfig({
                    isOpen: true,
                    title: current.orders.tip,
                    message: current.orders.deleteSuccess,
                    type: 'success',
                })
                void fetchOrders()
            } else {
                const data = await response.json().catch(() => ({}))
                setModalConfig({
                    isOpen: true,
                    title: current.orders.deleteFailed,
                    message: extractApiErrorMessage(data?.detail, current.orders.operationFailed),
                    type: 'error',
                })
            }
        } catch {
            setModalConfig({
                isOpen: true,
                title: current.orders.networkTitle,
                message: current.orders.networkError,
                type: 'error',
            })
        }
    }

    const getStatusBadge = (status: string) => {
        const styleMap: { [key: string]: string } = {
            pending_payment: 'bg-yellow-500/20 text-yellow-500 border-yellow-500/30',
            paid: 'bg-green-500/20 text-green-500 border-green-500/30',
            shipping: 'bg-blue-500/20 text-blue-500 border-blue-500/30',
            completed: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
            cancelled: 'bg-red-500/20 text-red-500 border-red-500/30',
        }
        const style = styleMap[status] || 'bg-white/10 text-white border-white/20'

        return <span className={`px-2 py-0.5 text-[10px] border ${style}`}>{paymentStatusLabel(status)}</span>
    }

    return (
        <PageContainer
            gap="gap-4"
            overflow="overflow-hidden"
            animate="animate-in fade-in zoom-in duration-300"
            className={current.fontClass}
        >
            <title>{`${current.user.orders} | EntropyDrop`}</title>
            <ConfirmModal
                isOpen={modalConfig.isOpen}
                title={modalConfig.title}
                message={modalConfig.message}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onClose={() => setModalConfig((prev) => ({ ...prev, isOpen: false, onConfirm: undefined }))}
                current={current}
            />
            {skin3DModalConfig.isOpen && skin3DModalConfig.textureUrl && (
                figurePreview ? (
                    <FigureOrderPreviewModal
                        key={`${skin3DModalConfig.textureUrl}-${skin3DModalConfig.modelName}`}
                        modelType={getOrderPrintModel(skin3DModalConfig.modelName)}
                        textureUrl={skin3DModalConfig.textureUrl}
                        current={current}
                        onClose={closePreview}
                    />
                ) : (
                    <Skin3DModal
                        isOpen
                        onClose={closePreview}
                        textureUrl={skin3DModalConfig.textureUrl}
                        current={current}
                    />
                )
            )}

            {/* Header */}
            <div className="flex flex-wrap gap-2 justify-between items-end border-b border-white/10 pb-4 shrink-0">
                <div className="flex items-center gap-2">
                    <h1 className={`text-white text-xl sm:text-2xl m-0 ${current.fontClass}`}>
                        {current.user.orders}
                    </h1>
                    {linkedOrder && (
                        <Link to="/skin/orders" className="text-xs text-[#a6df7a] underline">
                            {current.figureManagement.filters.all}
                        </Link>
                    )}
                </div>
                <div className="text-[10px] text-white/40 flex items-center gap-1">
                    <Icon icon="pixelarticons:mail" />
                    {current.orders.support}
                    <a
                        href="mailto:support@entropydrop.com"
                        className="text-green-400 hover:text-green-300 transition-colors cursor-pointer select-all"
                    >
                        support@entropydrop.com
                    </a>
                </div>
            </div>

            <CheckoutNotice checkout={checkout} current={current} product="order" />
            {/* Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-4 pr-2">
                {!authSession ? (
                    <p role="status" className="text-white/80 text-sm py-10 text-center">{current.common.authRequired}</p>
                ) : loading ? (
                    <div className="text-white/40 text-sm py-10 text-center flex items-center justify-center gap-2">
                        <Icon icon="pixelarticons:reload" className="animate-spin" />
                        {current.orders.loading}
                    </div>
                ) : error ? (
                    <div role="alert" className="text-red-200 text-sm py-10 text-center">
                        {current.orders[error]}{' '}
                        <button type="button" className="underline cursor-pointer" onClick={() => void fetchOrders()}>{current.figurePrint.retry}</button>
                    </div>
                ) : orders.length === 0 ? (
                    <div className="text-white/40 text-sm py-10 text-center">{current.orders.noOrders}</div>
                ) : (
                    <>
                        {orders.some(o => o.status === 'pending_payment') && (
                            <PaymentNotice current={current} payment={payment} message={current.orders.paymentUnderMaintenance} />
                        )}
                        {orders.map((order) => {
                            const isCredit = order.order_type === 'credits'
                            const isPhysical = !isCredit && order.order_type !== 'subscription'
                            const address = isPhysical && order.status !== 'pending_payment' ? order.address : null
                            const checkoutClosed = checkout.blocked || !payment.isPaymentEnabled || (isPhysical && !payment.isFigurePaymentEnabled)
                            const isCreditRedemption = isPhysical && order.payment_method === 'credits'
                            const receiptAvailable =
                                paidStatuses.has(order.status) && (isCredit || (order.total_price ?? 0) > 0)
                            return (
                                <div
                                    key={order.id}
                                    className="bg-white/5 border border-white/10 p-4 flex flex-col gap-3 hover:bg-white/10 transition-colors"
                                >
                                    <div className="flex justify-between items-start">
                                        <div className="flex flex-col gap-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-white font-bold text-xs">
                                                    {current.orders.orderId}:{' '}
                                                    {isCredit
                                                        ? orderReference(order.id)
                                                        : order.id.split('-')[0].toUpperCase()}
                                                </span>
                                                {(!order.verified?.dispute || refundStatuses.has(order.status)) && getStatusBadge(order.status)}
                                                {order.verified?.dispute && (
                                                    <span className="border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-xs text-amber-200">
                                                        {checkedStatus(order)}
                                                    </span>
                                                )}
                                                {isCreditRedemption && (
                                                    <span className="px-2 py-0.5 text-[10px] border border-[#a6df7a]/35 bg-[#a6df7a]/10 text-[#a6df7a]">
                                                        {current.orders.creditsRedeemedBadge}
                                                    </span>
                                                )}
                                            </div>
                                            <span className="text-white/40 text-[10px]">
                                                {current.orders.orderTime}: {formatDate(order.created_at, current.lang)}
                                            </span>
                                            {order.paid_at && (
                                                <span className="text-white/40 text-[10px]">
                                                    {current.orders.payTime}: {formatDate(order.paid_at, current.lang)}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-col items-end">
                                            {isCreditRedemption ? (
                                                <span className="text-[#a6df7a] font-bold text-sm">
                                                    {current.orders.creditsRedeemedAmount.replace(
                                                        '{credits}',
                                                        String(order.credits_charged ?? 0),
                                                    )}
                                                    {(order.total_price ?? 0) > 0 && (
                                                        <span className="text-green-500">
                                                            {' '}
                                                            + ${Number(order.total_price).toFixed(2)} USD
                                                        </span>
                                                    )}
                                                </span>
                                            ) : (
                                                order.total_price != null && (
                                                    <span className="text-green-500 font-bold text-sm">
                                                        ${Number(order.total_price).toFixed(2)} USD
                                                    </span>
                                                )
                                            )}
                                            {isPhysical && (
                                                <span className="text-white/40 text-[9px]">
                                                    ({current.orders.shippingFee}: ${Number(order.shipping_fee).toFixed(2)} USD · DDP)
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {order.order_type === 'print' && (
                                        <FigureOrderStatus current={current} order={order} />
                                    )}
                                    {!!order.global_discount_amount && (
                                        <p className="m-0 text-xs text-[#a6df7a]">
                                            {current.figureDiscount.discount} ({(order.global_discount_bps ?? 0) / 100}%): −$
                                            {order.global_discount_amount.toFixed(2)} USD
                                        </p>
                                    )}
                                    <div className={`grid grid-cols-1 ${address ? 'sm:grid-cols-2' : ''} gap-4 border-t border-white/5 pt-3`}>
                                        <div className="flex flex-col gap-1.5">
                                            <span className="text-white/60 text-xs flex items-center gap-1">
                                                <Icon icon="pixelarticons:box" className="text-xs" />
                                                {isCredit
                                                    ? current.orders.creditPurchase
                                                    : order.order_type === 'subscription'
                                                      ? current.orders.subscription
                                                      : `${current.orders.orderItems} (${order.items?.length ?? 0})`}
                                            </span>
                                            <div className="flex flex-col gap-1.5 pl-4 mt-1">
                                                {isCredit && (
                                                    <div className="text-xs text-white/80">
                                                        {current.orders.purchasedCredits.replace(
                                                            '{credits}',
                                                            String(order.credits),
                                                        )}
                                                    </div>
                                                )}
                                                {groupOrderItems(order.items ?? []).map(
                                                    ({ item, ids, quantity, subtotal }) => (
                                                        <div
                                                            key={item.id}
                                                            className="text-[10px] text-white/40 bg-white/5 p-2 relative group"
                                                        >
                                                            <div className="flex gap-2 items-center">
                                                                {item.skin_url && (
                                                                    <button
                                                                        type="button"
                                                                        aria-label={current.orders.preview}
                                                                        onClick={() =>
                                                                            setSkin3DModalConfig({
                                                                                isOpen: true,
                                                                                textureUrl: item.skin_url!,
                                                                                modelType: item.model_type,
                                                                                modelName:
                                                                                    item.sticker_snapshot?.model_name ||
                                                                                    item.kit_specifications_snapshot
                                                                                        ?.product_name,
                                                                            })
                                                                        }
                                                                        className="cursor-pointer shrink-0 w-14 h-14"
                                                                    >
                                                                        <Skin2DImg
                                                                            src={item.skin_url}
                                                                            className="w-14 h-14 object-contain bg-black/40 border border-white/5 shrink-0"
                                                                        />
                                                                    </button>
                                                                )}
                                                                <div className="flex-1 min-w-0 space-y-1">
                                                                    {order.order_type === 'subscription' ? (
                                                                        <div>
                                                                            {subscriptionName(current, item.model_type)}
                                                                        </div>
                                                                    ) : (
                                                                        <>
                                                                            <div className="text-white/80">
                                                                                {item.kit_specifications_snapshot
                                                                                    ?.product_name ||
                                                                                    item.kit_specifications_current
                                                                                        ?.product_name ||
                                                                                    getFigureModelName(item.model_type)}
                                                                            </div>
                                                                            {isCreditRedemption ? (
                                                                                <>
                                                                                    <div>
                                                                                        {current.orders.quantity}: {quantity} × {formatCreditAmount(current, 300)}
                                                                                    </div>
                                                                                    <div>
                                                                                        {current.orders.subtotal}: {formatCreditAmount(current, quantity * 300)}
                                                                                    </div>
                                                                                </>
                                                                            ) : (
                                                                                <>
                                                                                    <div>
                                                                                        {current.orders.quantity}: {quantity} × $
                                                                                        {item.price.toFixed(2)} USD
                                                                                    </div>
                                                                                    <div>
                                                                                        {current.orders.subtotal}: $
                                                                                        {subtotal.toFixed(2)} USD
                                                                                    </div>
                                                                                </>
                                                                            )}
                                                                        </>
                                                                    )}
                                                                </div>
                                                                {order.status === 'pending_payment' && isPhysical && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={
                                                                            processingOrderId === order.id || checkout.blocked ||
                                                                            (!!order.global_discount_bps &&
                                                                                !!order.stripe_checkout_session_id)
                                                                        }
                                                                        onClick={() =>
                                                                            handleDeleteOrderItem(
                                                                                ids[ids.length - 1],
                                                                                quantity,
                                                                            )
                                                                        }
                                                                        className="w-8 h-8 shrink-0 justify-center items-center border border-white/10 hover:bg-white/10 flex text-white/60 cursor-pointer text-[9px] disabled:opacity-50 disabled:cursor-not-allowed"
                                                                        title={
                                                                            quantity > 1
                                                                                ? current.orders.removeOne
                                                                                : current.orders.deleteItem
                                                                        }
                                                                        aria-label={
                                                                            quantity > 1
                                                                                ? current.orders.removeOne
                                                                                : current.orders.deleteItem
                                                                        }
                                                                    >
                                                                        <Icon
                                                                            icon={
                                                                                quantity > 1
                                                                                    ? 'pixelarticons:minus'
                                                                                    : 'pixelarticons:close'
                                                                            }
                                                                            className="text-xs"
                                                                        />
                                                                    </button>
                                                                )}
                                                            </div>
                                                            {isPhysical && <OrderKitDetails item={item} current={current} />}
                                                        </div>
                                                    ),
                                                )}
                                                {order.status === 'pending_payment' && isPhysical && (
                                                    <button
                                                        type="button"
                                                        disabled={processingOrderId === order.id || checkoutClosed}
                                                        onClick={() => navigate('/figure/3dprint')}
                                                        aria-label={current.figurePrint.commissionOrder.title}
                                                        title={current.figurePrint.commissionOrder.title}
                                                        className="mt-1 w-8 h-8 self-end justify-center items-center flex gap-1 text-blue-400 hover:text-blue-300 text-[9px] cursor-pointer bg-white/5 border border-white/10 hover:bg-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                    >
                                                        <Icon icon="pixelarticons:plus" className="text-xs" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {address && (
                                            <div className="flex flex-col gap-1.5 border-l border-white/5 pl-4">
                                                <span className="text-white/60 text-xs flex items-center gap-1">
                                                    <Icon icon="pixelarticons:book-open" className="text-xs" />
                                                    {current.orders.shippingAddress}
                                                </span>
                                                <div className="pl-4 text-xs leading-relaxed text-white/60">
                                                    <OrderShippingDetails address={address} lang={current.lang} />
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {receiptAvailable && (
                                        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 border-t border-white/5 pt-3">
                                            {order.verified && (
                                                <div className="basis-full flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/80" role="status">
                                                    <span>{current.checkout.verifiedAt} · {formatDate(order.verified.checked_at, current.lang)}</span>
                                                    {Boolean(order.verified.tax_cents) && (
                                                        <span>{order.verified.tax_behavior === 'inclusive'
                                                            ? current.checkout.includedTax : current.checkout.taxAmount} · ${((order.verified.tax_cents ?? 0) / 100).toFixed(2)} USD</span>
                                                    )}
                                                    {order.verified.stripe_invoice_id && (
                                                        <span className="break-all">
                                                            {order.verified.stripe_invoice_url
                                                                ? <a href={order.verified.stripe_invoice_url} target="_blank"
                                                                    rel="noopener noreferrer" className="underline text-emerald-200">
                                                                    {current.checkout.paidInvoice}
                                                                </a>
                                                                : current.checkout.paidInvoice}
                                                            {' · '}{order.verified.stripe_invoice_id}
                                                        </span>
                                                    )}
                                                    {order.verified.refunded_cents > 0 && (
                                                        <span>{current.checkout.refundedAmount} · ${(order.verified.refunded_cents / 100).toFixed(2)} USD</span>
                                                    )}
                                                    {order.verified.pending_cents > 0 && (
                                                        <span>{current.checkout.pendingAmount} · ${(order.verified.pending_cents / 100).toFixed(2)} USD</span>
                                                    )}
                                                </div>
                                            )}
                                            {receiptError?.id === order.id && (
                                                <span role="alert" className="text-xs text-red-200">
                                                    {receiptError.verification ? current.checkout.verifyFailed : current.orders.receipt.error}{' '}
                                                    <a className="text-current underline" href="mailto:support@entropydrop.com">support@entropydrop.com</a>
                                                </span>
                                            )}
                                            {hasDigitalPayment(order) && (
                                                <button type="button" disabled={receiptAction !== null}
                                                    className="min-h-9 text-xs underline text-emerald-200 cursor-pointer disabled:opacity-60"
                                                    onClick={() => void checkOrDownload(order, true)}>
                                                    {receiptAction?.id === order.id && receiptAction.verifyOnly ? current.checkout.verifying : current.checkout.verify}
                                                    <span className="sr-only"> {orderReference(order.id)}</span>
                                                </button>
                                            )}
                                            {!['refunded', 'refund_pending', 'disputed'].includes(order.status) && !order.verified?.dispute && (
                                                <a
                                                    href={buildRefundMailto(order)}
                                                    className="min-h-8 flex items-center gap-1.5 border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:text-white hover:border-white/30 hover:bg-white/10 no-underline transition-colors"
                                                >
                                                    <Icon icon="pixelarticons:mail" aria-hidden="true" />
                                                    <span>{current.orders.requestRefund}</span>
                                                </a>
                                            )}
                                            <button
                                                type="button"
                                                aria-disabled={receiptAction !== null}
                                                onClick={() => void checkOrDownload(order, false)}
                                                className="min-h-8 flex items-center gap-1.5 border border-white/20 px-3 py-1.5 text-xs text-white/85 cursor-pointer hover:bg-white/10 aria-disabled:opacity-50 aria-disabled:cursor-wait"
                                            >
                                                <Icon icon="pixelarticons:download" aria-hidden="true" />
                                                {receiptAction?.id === order.id && !receiptAction.verifyOnly
                                                    ? current.orders.receipt.preparing
                                                    : current.orders.receipt.download}
                                                <span className="sr-only"> {orderReference(order.id)}</span>
                                            </button>
                                        </div>
                                    )}

                                    {order.status === 'pending_payment' && (
                                        <div className="flex flex-col gap-2 border-t border-white/5 pt-3 mt-1">
                                            {isCreditRedemption && (order.credits_charged ?? 0) > 0 && (
                                                <p className="m-0 text-[10px] text-[#a6df7a]/80">
                                                    {current.orders.creditsRedeemedRefundNote.replace(
                                                        '{credits}',
                                                        String(order.credits_charged ?? 0),
                                                    )}
                                                </p>
                                            )}
                                            <div className="flex flex-wrap items-center justify-end gap-2">
                                                {isPhysical && payment.status === 'available' && !payment.figureOrdersEnabled ? (
                                                    <span className="mr-auto text-xs text-amber-200">{current.checkout.figuresPaused}</span>
                                                ) : !checkoutClosed && (
                                                    <span className="mr-auto text-xs text-white/75">
                                                        {isPhysical ? current.figurePrint.commissionOrder.shippingAtCheckout : 'Stripe Checkout'}
                                                    </span>
                                                )}
                                                <button
                                                    type="button"
                                                    disabled={processingOrderId === order.id || checkout.blocked}
                                                    onClick={() => handleCancelOrder(order.id)}
                                                    className="px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-500 text-[10px] border border-red-500/30 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    {current.orders.cancelOrder}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => { if (!checkoutClosed) void pay(order.id, isPhysical) }}
                                                    disabled={processingOrderId !== null || checkoutClosed}
                                                    className={`px-3 py-1.5 ${
                                                        checkoutClosed
                                                            ? 'bg-white/10 text-white/30 border border-white/10 cursor-not-allowed'
                                                            : 'bg-green-500 hover:bg-green-600 text-black cursor-pointer'
                                                    } text-[10px] font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1`}
                                                >
                                                    {processingOrderId === order.id ? (
                                                        <>
                                                            <Icon icon="pixelarticons:reload" className="animate-spin" />
                                                            {current.credits.waitingPayment}
                                                        </>
                                                    ) : checkoutClosed ? (
                                                        <>
                                                            <Icon icon="pixelarticons:lock" />
                                                            {checkout.blocked ? current.checkout.hold
                                                                : payment.status === 'checking' ? current.checkout.checking
                                                                : current.common.paymentUnderMaintenanceBtn}
                                                        </>
                                                    ) : (
                                                        <span>
                                                            {isCreditRedemption ? current.orders.payShipping : current.orders.payNow}
                                                            {order.total_price != null
                                                                ? ` · $${Number(order.total_price).toFixed(2)} USD`
                                                                : ''}
                                                        </span>
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {order.status === 'cancelled' && (
                                        <div className="flex justify-end gap-2 border-t border-white/5 pt-3 mt-1">
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteOrder(order.id)}
                                                className="px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white text-[10px] font-bold cursor-pointer transition-colors flex items-center gap-1"
                                            >
                                                <Icon icon="pixelarticons:trash" />
                                                {current.orders.deleteOrder}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                        {hasMore && (
                            <button
                                type="button"
                                onClick={() => void fetchOrders(page + 1, true)}
                                disabled={loadingMore}
                                className="w-full py-2 bg-white/5 hover:bg-white/10 text-white/40 text-xs border border-white/10 text-center mt-2 cursor-pointer transition-colors flex items-center justify-center gap-1"
                            >
                                {loadingMore && <Icon icon="pixelarticons:reload" className="animate-spin" />}
                                {current.orders.loadMore}
                            </button>
                        )}
                    </>
                )}

                <Footer current={current} />
            </div>
        </PageContainer>
    )
}
