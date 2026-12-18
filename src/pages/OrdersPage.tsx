import { useAuthSession } from '../hooks/useAuthSession'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { useOrderPayment } from '../hooks/useOrderPayment'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { OrderKitDetails } from './figure/print/KitSpecificationsDetails'
import type { OrderStickerRecord } from './figure/print/orderSticker'
import type { KitSpecificationRecord } from './figure/print/kitSpecifications'
import { groupOrderItems } from './figure/print/orderItems'
import { getOrderPrintModel, FIGURE_MODELS, getFigureModelName } from './figure/print/figureModels'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { Icon } from '@iconify/react'
import { lazy, Suspense, useCallback, useRef, useState, useEffect } from 'react'
import { FigureOrderStatus } from '../components/FigureOrderStatus'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { type LangData } from '../constants/lang'
import { countries, getCountryName } from '../constants/countries'
import { Skin2DImg } from '../components/Skin2DImg'
import { ConfirmModal } from '../components/ConfirmModal'
import { apiFetch, apiResponseJson } from '../utils/api'
import { Skin3DModal } from '../components/Skin3DModal'
import { formatDate } from '../utils/date'

const FigureOrderPreviewModal = lazy(() =>
    import('./figure/print/FigureOrderPreviewModal').then((module) => ({
        default: module.FigureOrderPreviewModal,
    })),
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
    address_id?: string
    shipping_source?: 'address_book'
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
    address?: {
        recipient_name?: string
        country: string
        state: string
        city: string
        detail_address: string
        phone: string
        zip_code?: string
    }
}

const paidStatuses = new Set([
    'paid',
    'shipping',
    'completed',
    'refund_pending',
    'refunded',
    'partially_refunded',
])
const refundStatuses = new Set(['refund_pending', 'refunded', 'partially_refunded'])
const orderReference = (id: string) => id.replace(/^credit:/, 'CREDIT-')

function subscriptionName(current: LangData, modelType: string) {
    return current.orders.subscriptions[modelType as keyof typeof current.orders.subscriptions] || modelType
}

export function OrdersPage({ current }: OrdersPageProps) {
    const authSession = useAuthSession()
    const { isPaymentUnderMaintenance } = usePaymentStatus()
    const [searchParams, setSearchParams] = useSearchParams()
    const linkedOrder = searchParams.get('order')
    const returningSessionId = searchParams.get('session_id')
    const returningOrderId = searchParams.get('order_id')
    const checkoutCancelled = searchParams.get('checkout_cancelled')
    const handledCheckoutRef = useRef<string | null>(null)
    const ordersRequests = useLatestRequest()
    const receiptRequests = useLatestRequest()
    const [orders, setOrders] = useState<Order[]>([])
    const [loading, setLoading] = useState(true)
    const [page, setPage] = useState(1)
    const [hasMore, setHasMore] = useState(true)
    const [loadingMore, setLoadingMore] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [downloadingReceipt, setDownloadingReceipt] = useState<string | null>(null)
    const [receiptError, setReceiptError] = useState<string | null>(null)
    const navigate = useNavigate()
    const [modalConfig, setModalConfig] = useState<{
        isOpen: boolean
        title: string
        message: string
        type: 'info' | 'error' | 'warning' | 'success'
        onConfirm?: () => void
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
            const token = authSession
            if (!token) {
                navigate('/skin/')
                return
            }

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
                    { signal: ticket.signal },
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
                    if (ticket.isCurrent()) setError('Failed to fetch orders')
                }
            } catch {
                if (ticket.isCurrent()) setError('Network error')
            } finally {
                if (ticket.isCurrent()) {
                    setLoading(false)
                    setLoadingMore(false)
                }
            }
        },
        [authSession, linkedOrder, navigate, ordersRequests],
    )

    const { pay, processingOrderId } = useOrderPayment({
        authSession,
        current,
        onCheckoutCreated: (id, stripeSessionId) =>
            setOrders((previous) =>
                previous.map((order) =>
                    order.id === id ? { ...order, stripe_checkout_session_id: stripeSessionId } : order,
                ),
            ),
        onSuccess: () => {
            setModalConfig({
                isOpen: true,
                title: current.orders.tip,
                message: current.modal.paySuccess,
                type: 'success',
            })
            void fetchOrders()
        },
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

    useEffect(() => {
        if (!authSession) return
        if (checkoutCancelled === '1') {
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev)
                    next.delete('checkout_cancelled')
                    next.delete('order_id')
                    next.delete('session_id')
                    return next
                },
                { replace: true },
            )
            return
        }
        if (!returningSessionId || !returningOrderId) return
        const key = `${returningOrderId}:${returningSessionId}`
        if (handledCheckoutRef.current === key) return
        handledCheckoutRef.current = key

        let active = true
        void (async () => {
            try {
                const response = await apiFetch(`/api/orders/${encodeURIComponent(returningOrderId)}/pay`, {
                    method: 'POST',
                    auth: 'required',
                    skipGlobalError: true,
                    body: JSON.stringify({ session_id: returningSessionId }),
                })
                const result = await apiResponseJson(response)
                if (!active) return
                if (response.ok) {
                    window.dispatchEvent(new Event('user-updated'))
                    setModalConfig({
                        isOpen: true,
                        title: current.orders.tip,
                        message: current.modal.paySuccess,
                        type: 'success',
                    })
                    void fetchOrders()
                } else if (!(response.status === 400 && result.detail === 'Stripe payment is not completed')) {
                    setModalConfig({
                        isOpen: true,
                        title: current.modal.payOrder,
                        message: typeof result.detail === 'string' ? result.detail : current.orders.paymentFailed,
                        type: 'error',
                    })
                }
            } catch {
                if (active) {
                    setModalConfig({
                        isOpen: true,
                        title: current.modal.payOrder,
                        message: current.orders.paymentFailed,
                        type: 'error',
                    })
                }
            } finally {
                if (active) {
                    setSearchParams(
                        (prev) => {
                            const next = new URLSearchParams(prev)
                            next.delete('session_id')
                            next.delete('order_id')
                            next.delete('checkout_cancelled')
                            return next
                        },
                        { replace: true },
                    )
                }
            }
        })()
        return () => {
            active = false
        }
    }, [
        authSession,
        checkoutCancelled,
        current.modal.payOrder,
        current.modal.paySuccess,
        current.orders.paymentFailed,
        current.orders.tip,
        fetchOrders,
        returningOrderId,
        returningSessionId,
        setSearchParams,
    ])

    useEffect(() => {
        setDownloadingReceipt(null)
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
                ? `${order.credits_charged} AI Credits${order.total_price ? ` + $${Number(order.total_price).toFixed(2)} USD` : ''}`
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

    async function downloadReceipt(order: Order) {
        if (downloadingReceipt || !authSession) return
        const ticket = receiptRequests.begin()
        setDownloadingReceipt(order.id)
        setReceiptError(null)
        try {
            const isCredit = order.order_type === 'credits'
            const isSubscription = order.order_type === 'subscription'
            if (isCredit && order.total_price == null) {
                const response = await apiFetch(
                    `/api/orders/${encodeURIComponent(order.id)}/credit-payment`,
                    {
                        signal: ticket.signal,
                        auth: 'required',
                        skipGlobalError: true,
                    },
                )
                if (!response.ok) throw new Error('Payment details unavailable')
                const verifiedOrder = (await apiResponseJson(response)) as Order
                if (!ticket.isCurrent()) return
                setOrders((previous) =>
                    previous.map((existing) => (existing.id === verifiedOrder.id ? verifiedOrder : existing)),
                )
                order = verifiedOrder
            }
            const total = order.total_price
            if (total == null || !Number.isFinite(total) || total <= 0) throw new Error('Invalid receipt amount')
            const { createOrderReceipt } = await import('../utils/orderReceipt')
            if (!ticket.isCurrent()) return
            const items = isCredit
                ? [
                      {
                          name: `${current.orders.creditPurchase} (${current.orders.purchasedCredits.replace('{credits}', String(order.credits))})`,
                          quantity: 1,
                          unitPrice: total,
                          subtotal: total,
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
            const refund = refundStatuses.has(order.status)
            const isPhysical = !isCredit && !isSubscription
            const pdf = await createOrderReceipt(
                {
                    orderId: orderReference(order.id),
                    paidAt: order.paid_at,
                    status: paymentStatusLabel(refund ? order.status : 'paid'),
                    refund,
                    isPhysical,
                    stripeSessionId: order.stripe_checkout_session_id,
                    stripePaymentIntentId: order.stripe_payment_intent_id,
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
            if (ticket.isCurrent()) setReceiptError(order.id)
        } finally {
            if (ticket.isCurrent()) setDownloadingReceipt(null)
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
            const response = await apiFetch(`/api/orders/${orderId}/cancel`, {
                method: 'PUT',
            })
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
            const response = await apiFetch(`/api/orders/items/${itemId}`, {
                method: 'DELETE',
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
            const response = await apiFetch(`/api/orders/${orderId}`, {
                method: 'DELETE',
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
                const data = await response.json()
                setModalConfig({
                    isOpen: true,
                    title: current.orders.deleteFailed,
                    message: data.detail || current.orders.operationFailed,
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
            <ConfirmModal
                isOpen={modalConfig.isOpen}
                title={modalConfig.title}
                message={modalConfig.message}
                type={modalConfig.type}
                onConfirm={modalConfig.onConfirm}
                onClose={() => setModalConfig((prev) => ({ ...prev, isOpen: false, onConfirm: undefined }))}
                current={current}
            />
            {!figurePreview && (
                <Skin3DModal
                    isOpen={skin3DModalConfig.isOpen}
                    onClose={closePreview}
                    textureUrl={skin3DModalConfig.textureUrl}
                    current={current}
                />
            )}
            {figurePreview && skin3DModalConfig.isOpen && skin3DModalConfig.textureUrl && (
                <Suspense fallback={null}>
                    <FigureOrderPreviewModal
                        key={`${skin3DModalConfig.textureUrl}-${skin3DModalConfig.modelName}`}
                        modelType={getOrderPrintModel(skin3DModalConfig.modelName)}
                        textureUrl={skin3DModalConfig.textureUrl}
                        current={current}
                        onClose={closePreview}
                    />
                </Suspense>
            )}

            {/* Header */}
            <div className="flex justify-between items-end border-b border-white/10 pb-4 shrink-0">
                <div className="flex items-center gap-2">
                    <h2 className={`text-white text-xl sm:text-2xl m-0 ${current.fontClass}`}>
                        {current.user.orders}
                    </h2>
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

            {/* Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-4 pr-2">
                {loading ? (
                    <div className="text-white/40 text-sm py-10 text-center flex items-center justify-center gap-2">
                        <Icon icon="pixelarticons:reload" className="animate-spin" />
                        {current.orders.loading}
                    </div>
                ) : error ? (
                    <div className="text-red-400 text-sm py-10 text-center">{error}</div>
                ) : orders.length === 0 ? (
                    <div className="text-white/40 text-sm py-10 text-center">{current.orders.noOrders}</div>
                ) : (
                    <>
                        {isPaymentUnderMaintenance && orders.some((o) => o.status === 'pending_payment') && (
                            <div className="flex items-center gap-2 border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300 text-xs animate-in fade-in duration-200">
                                <Icon icon="pixelarticons:alert" className="text-base shrink-0 text-amber-400" />
                                <span>{current.orders.paymentUnderMaintenance}</span>
                            </div>
                        )}
                        {orders.map((order) => {
                            const isCredit = order.order_type === 'credits'
                            const isPhysical = !isCredit && order.order_type !== 'subscription'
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
                                                {getStatusBadge(order.status)}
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
                                                    ({current.orders.shippingFee}: ${Number(order.shipping_fee).toFixed(2)} USD · US DDP)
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
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/5 pt-3">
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
                                                                                        {current.orders.quantity}: {quantity} × 300 Credits
                                                                                    </div>
                                                                                    <div>
                                                                                        {current.orders.subtotal}: {quantity * 300} Credits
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
                                                                            processingOrderId === order.id ||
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
                                                        disabled={processingOrderId === order.id}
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

                                        {isPhysical && order.address && (
                                            <div className="flex flex-col gap-1.5 border-l border-white/5 pl-4">
                                                <span className="text-white/60 text-xs flex items-center gap-1">
                                                    <Icon icon="pixelarticons:book-open" className="text-xs" />
                                                    {current.orders.shippingAddress}
                                                </span>
                                                <div className="text-[10px] text-white/40 flex flex-col gap-0.5 pl-4 break-words">
                                                    {order.address.recipient_name && (
                                                        <div className="break-words text-white/80">
                                                            {order.address.recipient_name}
                                                        </div>
                                                    )}
                                                    <div>
                                                        {(() => {
                                                            const countryObj = countries.find(
                                                                (country) => country.code === order.address?.country,
                                                            )
                                                            return countryObj
                                                                ? getCountryName(countryObj, current.lang)
                                                                : order.address.country
                                                        })()}
                                                    </div>
                                                    <div>
                                                        {order.address.state} {order.address.city}
                                                    </div>
                                                    <div className="text-white/60">{order.address.detail_address}</div>
                                                    {order.address.zip_code && <div>{order.address.zip_code}</div>}
                                                    <div className="text-white/30">{order.address.phone}</div>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {receiptAvailable && (
                                        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 border-t border-white/5 pt-3">
                                            <span role="status" className="text-xs text-red-300">
                                                {receiptError === order.id ? current.orders.receipt.error : ''}
                                            </span>
                                            {order.status !== 'refunded' && order.status !== 'disputed' && (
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
                                                aria-disabled={downloadingReceipt !== null}
                                                onClick={() => void downloadReceipt(order)}
                                                className="min-h-8 flex items-center gap-1.5 border border-white/20 px-3 py-1.5 text-xs text-white/85 cursor-pointer hover:bg-white/10 aria-disabled:opacity-50 aria-disabled:cursor-wait"
                                            >
                                                <Icon icon="pixelarticons:download" aria-hidden="true" />
                                                {downloadingReceipt === order.id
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
                                                <div className="mr-auto flex items-center gap-1.5 text-[10px] text-white/60 font-mono">
                                                    <span>via</span>
                                                    <Icon icon="fa6-brands:stripe" aria-label="Stripe" className="text-[#635BFF] text-2xl shrink-0" />
                                                </div>
                                                <button
                                                    type="button"
                                                    disabled={processingOrderId === order.id}
                                                    onClick={() => handleCancelOrder(order.id)}
                                                    className="px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-500 text-[10px] border border-red-500/30 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    {current.orders.cancelOrder}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => void pay(order.id)}
                                                    disabled={processingOrderId !== null || isPaymentUnderMaintenance}
                                                    className={`px-3 py-1.5 ${
                                                        isPaymentUnderMaintenance
                                                            ? 'bg-white/10 text-white/30 border border-white/10 cursor-not-allowed'
                                                            : 'bg-green-500 hover:bg-green-600 text-black cursor-pointer'
                                                    } text-[10px] font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1`}
                                                >
                                                    {processingOrderId === order.id ? (
                                                        <>
                                                            <Icon icon="pixelarticons:reload" className="animate-spin" />
                                                            {current.credits.waitingPayment}
                                                        </>
                                                    ) : isPaymentUnderMaintenance ? (
                                                        <>
                                                            <Icon icon="pixelarticons:lock" />
                                                            {current.common.paymentUnderMaintenanceBtn}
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
