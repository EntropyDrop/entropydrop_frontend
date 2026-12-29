import { formatCreditAmount } from '../utils/creditAmount'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import type { LangData } from '../constants/lang'
import { PageContainer } from '../components/PageContainer'
import { FigureOrderStatus, type FigureOrderProgress } from '../components/FigureOrderStatus'
import { Skin2DImg } from '../components/Skin2DImg'
import { lazyPreview } from '../components/lazyPreview'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { apiFetch, apiResponseJson } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { getAuthSessionKey } from '../utils/authSession'
import { OrderKitDetails } from './figure/print/KitSpecificationsDetails'
import type { OrderStickerRecord } from './figure/print/orderSticker'
import type { KitSpecificationRecord } from './figure/print/kitSpecifications'
import { getFigureModelName } from './figure/print/figureModels'
import { FigureModelSettings } from './figure/FigureModelSettings'
import { FigureDiscountSettings } from './figure/FigureDiscountSettings'
import { FigureShippingSettings } from './figure/FigureShippingSettings'

const Skin3DModal = lazyPreview(() => import('../components/Skin3DModal').then(m => m.Skin3DModal))

type Source = {
    skin_id: string
    name?: string
    publisher_id?: string
    publisher_name?: string
    parent_id?: string
    license?: string
    public_license?: string
    is_public?: boolean
}
type Item = KitSpecificationRecord &
    OrderStickerRecord & {
        id: string
        price: number
        model_type: string
        skin_url?: string
        refer_log_id?: string
        source_snapshot?: Source
        source_current?: Source
    }
interface FigureOrder extends FigureOrderProgress {
    id: string
    user_id: string
    checkout_mode: 'cart' | 'buy_now'
    payment_method: 'usd' | 'credits'
    credits_charged: number
    can_edit_cart_prices: boolean
    inventory_consumed?: boolean
    shipping_fee: number
    global_discount_bps: number
    total_price: number
    created_at: string
    items: Item[]
    figure_reviewed_by?: string
    figure_reviewed_at?: string
    refund_error?: string
    stripe_refund_id?: string
    shipping_carrier?: string
    address?: {
        recipient_name?: string
        country: string
        state: string
        city: string
        detail_address: string
        phone: string
        zip_code: string
    } | null
}
type Queue = keyof LangData['figureManagement']['filters']
type Action = 'approve' | 'reject' | 'printing' | 'shipping' | 'completed' | 'sync' | 'prices'
type Selection = { order: FigureOrder; action: Action }
const button =
    'inline-flex min-h-9 items-center justify-center border border-white/15 bg-white/5 px-3 py-2 text-xs hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer'
const field =
    'w-full border border-white/20 bg-[#101510] px-3 py-2 text-sm text-white outline-none focus:border-[#84c96b]'

function itemModelName(item: Item) {
    return item.kit_specifications_snapshot?.product_name ||
        item.kit_specifications_current?.product_name ||
        getFigureModelName(item.model_type)
}

export function FigureManagePage({ current }: { current: LangData }) {
    const { user } = useCurrentUser()
    const session = useAuthSession()
    return (
        <PageContainer bg="bg-[#151915]" gap="gap-5" className={current.fontClass}>
            <header>
                <h1 className="m-0 text-xl">{current.figureManagement.title}</h1>
                <p className="mb-0 text-xs leading-relaxed text-white/55">
                    {current.figureManagement.subtitle}
                </p>
            </header>
            {user?.is_admin && session ? (
                <FigureManagement key={`${user.id}:${session}`} current={current} />
            ) : (
                <p role="status" className="text-sm text-white/60">
                    {current.figureManagement.restricted}
                </p>
            )}
        </PageContainer>
    )
}

function FigureManagement({ current }: { current: LangData }) {
    const [section, setSection] = useState<'orders' | 'models' | 'discount' | 'shipping'>('orders')
    const [modelsOpened, setModelsOpened] = useState(false)
    const t = current.figureManagement
    return (
        <>
            <nav className="flex flex-wrap gap-2" aria-label={t.title}>
                <button
                    type="button"
                    aria-pressed={section === 'orders'}
                    onClick={() => setSection('orders')}
                    className={`${button} ${section === 'orders' ? 'border-[#84c96b]/70 text-[#a6df7a]' : 'text-white/60'}`}
                >
                    {t.ordersTab}
                </button>
                <button
                    type="button"
                    aria-pressed={section === 'models'}
                    onClick={() => {
                        setModelsOpened(true)
                        setSection('models')
                    }}
                    className={`${button} ${section === 'models' ? 'border-[#84c96b]/70 text-[#a6df7a]' : 'text-white/60'}`}
                >
                    {t.models.title}
                </button>
                <button
                    type="button"
                    aria-pressed={section === 'discount'}
                    onClick={() => setSection('discount')}
                    className={`${button} ${section === 'discount' ? 'border-[#84c96b]/70 text-[#a6df7a]' : 'text-white/60'}`}
                >
                    {current.figureDiscount.title}
                </button>
                <button
                    type="button"
                    aria-pressed={section === 'shipping'}
                    onClick={() => setSection('shipping')}
                    className={`${button} ${section === 'shipping' ? 'border-[#84c96b]/70 text-[#a6df7a]' : 'text-white/60'}`}
                >
                    {current.figureShipping.title}
                </button>
            </nav>
            <section hidden={section !== 'orders'} aria-label={t.ordersTab} className="space-y-5">
                <FigureOrderQueue current={current} />
            </section>
            {modelsOpened && (
                <section hidden={section !== 'models'} aria-label={t.models.title}>
                    <FigureModelSettings current={current} />
                </section>
            )}
            {section === 'discount' && <FigureDiscountSettings current={current} />}
            {section === 'shipping' && <FigureShippingSettings current={current} />}
        </>
    )
}

function FigureOrderQueue({ current }: { current: LangData }) {
    const t = current.figureManagement
    const [queue, setQueue] = useState<Queue>('review')
    const [lookup, setLookup] = useState('')
    const [cartLookup, setCartLookup] = useState('')
    const [savedNotice, setSavedNotice] = useState('')
    const [page, setPage] = useState(1)
    const [reload, setReload] = useState(0)
    const [data, setData] = useState<{ items: FigureOrder[]; total: number; total_pages: number } | null>(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(true)
    const [selection, setSelection] = useState<Selection | null>(null)
    const [preview, setPreview] = useState<string | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        const session = getAuthSessionKey()
        void (async () => {
            setLoading(true)
            setError('')
            setData(null)
            try {
                const filter = queue === 'cart' && cartLookup ? `&cart_lookup=${encodeURIComponent(cartLookup)}` : ''
                const response = await apiFetch(`/api/figure/orders?stage=${queue}&page=${page}${filter}`, {
                    signal: controller.signal,
                    auth: 'required',
                    skipGlobalError: true,
                })
                if (!response.ok) throw new Error(response.status === 403 ? t.restricted : t.failed)
                const result = await apiResponseJson(response)
                if (!controller.signal.aborted && session === getAuthSessionKey()) setData(result)
            } catch (err) {
                if (!controller.signal.aborted && session === getAuthSessionKey())
                    setError(err instanceof Error ? err.message : t.failed)
            } finally {
                if (!controller.signal.aborted && session === getAuthSessionKey()) setLoading(false)
            }
        })()
        return () => controller.abort()
    }, [queue, page, reload, t, cartLookup])
    const select = (order: FigureOrder, action: Action) => setSelection({ order, action })
    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2" aria-label={t.title}>
                    {(Object.keys(t.filters) as Queue[]).map((key) => (
                        <button
                            key={key}
                            type="button"
                            aria-pressed={queue === key}
                            disabled={!!selection}
                            onClick={() => {
                                setQueue(key)
                                setPage(1)
                                setSavedNotice('')
                            }}
                            className={`${button} ${queue === key ? 'border-[#84c96b]/70 text-[#a6df7a]' : 'text-white/60'}`}
                        >
                            {t.filters[key]}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    disabled={loading || !!selection}
                    onClick={() => setReload((value) => value + 1)}
                    className={button}
                >
                    {t.refresh}
                </button>
            </div>
            {queue === 'cart' && (
                <search>
                    <form className="flex flex-wrap items-end gap-2" aria-label={t.cartPrices.search} onSubmit={event => {
                        event.preventDefault()
                        setPage(1)
                        setCartLookup(lookup.trim())
                        setSavedNotice('')
                    }}>
                        <label className="text-xs text-white/70">
                            {t.cartPrices.lookup}
                            <input type="search" name="cart-lookup" maxLength={16} value={lookup} onChange={event => {
                                setLookup(event.target.value)
                                if (!event.target.value) { setCartLookup(''); setPage(1) }
                            }} className={`${field} mt-1 block`} />
                        </label>
                        <button type="submit" className={button}>{t.cartPrices.search}</button>
                    </form>
                </search>
            )}
            {savedNotice && <p role="status" className="text-sm text-[#a6df7a]">{savedNotice}</p>}
            {error && (
                <p role="alert" className="text-sm text-red-200">
                    {error}
                </p>
            )}
            {loading && (
                <p role="status" className="text-sm text-white/50">
                    {t.loading}
                </p>
            )}
            {data?.items.length === 0 && <p className="py-16 text-center text-sm text-white/45">{t.empty}</p>}
            {data?.items.map((order) => (
                <article key={order.id} className="border border-white/10 bg-black/15 p-4 sm:p-5">
                    <div className="mb-4 flex flex-wrap justify-between gap-3">
                        <div>
                            <h2 className="m-0 text-sm">
                                {t.order} #{order.id}
                            </h2>
                            <p className="mb-0 text-xs text-white/45">
                                {t.customer}: {order.user_id} · {new Date(order.created_at).toLocaleString(current.lang)}
                            </p>
                        </div>
                        <div className="text-right">
                            <strong className="text-[#a6df7a]">
                                {order.payment_method === 'credits' && `${formatCreditAmount(current, order.credits_charged)} + `}
                                ${order.total_price.toFixed(2)} USD
                            </strong>
                            {order.checkout_mode === 'cart' && order.status === 'pending_payment' && (
                                <p className="mb-0 text-xs text-white/60">
                                    {current.orders.shippingFee} ${order.shipping_fee.toFixed(2)} USD
                                    {order.global_discount_bps > 0 && ` · ${current.figureDiscount.badge.replace('{percent}', String(order.global_discount_bps / 100))}`}
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
                        <div className="space-y-3">
                            {order.items.map((item) => {
                                const source = item.source_snapshot || item.source_current
                                const sticker = item.sticker_snapshot
                                const skinId = sticker?.skin_id || item.refer_log_id
                                const modelName = itemModelName(item)
                                return (
                                    <div key={item.id} className="flex gap-4 border border-white/10 p-3">
                                        {item.skin_url && (
                                            <button
                                                type="button"
                                                onClick={() => setPreview(item.skin_url!)}
                                                aria-label={t.preview}
                                                className="h-28 w-16 shrink-0 bg-black/30 p-2 cursor-pointer"
                                            >
                                                <Skin2DImg
                                                    src={item.skin_url}
                                                    className="h-full w-full object-contain"
                                                    showRawFallback
                                                />
                                            </button>
                                        )}
                                        <div className="min-w-0 space-y-1 text-xs text-white/60">
                                            <h3 className="m-0 text-sm text-white">
                                                {sticker?.skin_name || source?.name || modelName}
                                            </h3>
                                            <p className="m-0 text-[#a6df7a]">{modelName}</p>
                                            {order.checkout_mode === 'cart' && order.status === 'pending_payment' && order.payment_method === 'usd' && (
                                                <p className="m-0">{t.cartPrices.unit} · ${item.price.toFixed(2)} · #{item.id}</p>
                                            )}
                                            <p className="m-0 text-[10px] text-white/40">
                                                {item.source_snapshot ? t.snapshot : t.currentSource}
                                            </p>
                                            <p className="m-0 break-all">
                                                {t.source}:{' '}
                                                {skinId ? (
                                                    <Link
                                                        to={`/skin/?id=${encodeURIComponent(skinId)}`}
                                                        target="_blank"
                                                        className="underline"
                                                    >
                                                        {skinId}
                                                    </Link>
                                                ) : (
                                                    t.unknown
                                                )}
                                            </p>
                                            <p className="m-0">
                                                {t.publisher}:{' '}
                                                {sticker?.publisher_name || source?.publisher_name || t.unknown} ·{' '}
                                                {sticker?.publisher_id || source?.publisher_id || t.unknown}
                                            </p>
                                            <p className="m-0 break-words">
                                                {t.license}: {source?.license || t.unknown} · {t.publicLicense}:{' '}
                                                {source?.public_license || '—'}
                                            </p>
                                            {source?.parent_id && (
                                                <p className="m-0">
                                                    {t.parent}:{' '}
                                                    <Link
                                                        to={`/skin/?id=${encodeURIComponent(source.parent_id)}`}
                                                        target="_blank"
                                                        className="underline"
                                                    >
                                                        {source.parent_id}
                                                    </Link>
                                                </p>
                                            )}
                                            <OrderKitDetails item={item} current={current} />
                                            {sticker?.origin === 'legacy_backfill' && (
                                                <p className="text-[10px] text-amber-200/70">
                                                    {current.orders.legacyStickerSnapshot}
                                                </p>
                                            )}
                                            {item.model_type === 'Cute DIY Kit' &&
                                                (!sticker || sticker.missing_fields.length > 0) && (
                                                    <p className="text-[10px] text-amber-200/70">
                                                        {current.orders.stickerSnapshotIncomplete}
                                                    </p>
                                                )}
                                            {order.figure_review_status === 'approved' &&
                                                ['paid', 'shipping', 'completed'].includes(order.status) &&
                                                !order.refund_status &&
                                                order.inventory_consumed !== false &&
                                                !(order.status === 'paid' && order.goods_status === 'preparing' && order.inventory_consumed !== true) &&
                                                item.skin_url &&
                                                sticker &&
                                                !sticker.missing_fields.length &&
                                                item.model_type === 'Cute DIY Kit' && (
                                                    <Link
                                                        className="inline-block pt-2 text-[#a6df7a] underline"
                                                        to={`/figure/3dprint?order=${encodeURIComponent(order.id)}&item=${encodeURIComponent(item.id)}`}
                                                    >
                                                        {t.prepare}
                                                    </Link>
                                                )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                        <div className="space-y-4">
                            <FigureOrderStatus current={current} order={order} admin />
                            {order.can_edit_cart_prices ? (
                                <button type="button" className={button} onClick={() => select(order, 'prices')}>
                                    {t.cartPrices.edit}
                                </button>
                            ) : order.checkout_mode === 'cart' && order.status === 'pending_payment' && order.payment_method === 'usd' && (
                                <p className="text-xs text-white/60">{t.cartPrices.locked}</p>
                            )}
                            {order.status !== 'pending_payment' && (
                                <div className="text-xs leading-relaxed text-white/55">
                                    <p className="m-0 mb-1 text-white/80">{t.address}</p>
                                    {order.address ? (
                                        <p className="m-0 whitespace-pre-line break-words">
                                            {order.address.recipient_name && (
                                                <>
                                                    {order.address.recipient_name}
                                                    <br />
                                                </>
                                            )}
                                            {order.address.country} · {order.address.state} {order.address.city}
                                            <br />
                                            {order.address.detail_address}
                                            <br />
                                            {order.address.zip_code} · {order.address.phone}
                                        </p>
                                    ) : (
                                        t.noAddress
                                    )}
                                </div>
                            )}
                            {order.figure_reviewed_by && (
                                <p className="text-[10px] text-white/40">
                                    {t.reviewedBy}: {order.figure_reviewed_by}
                                    {order.figure_reviewed_at && (
                                        <> · {new Date(order.figure_reviewed_at).toLocaleString(current.lang)}</>
                                    )}
                                </p>
                            )}
                            {order.stripe_refund_id && (
                                <p className="break-all text-xs text-white/50">
                                    {t.refundId}: {order.stripe_refund_id}
                                </p>
                            )}
                            {order.refund_error && (
                                <p role="alert" className="text-xs leading-relaxed text-amber-200">
                                    {order.refund_error}
                                </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                                {order.status === 'paid' &&
                                    (!order.figure_review_status ||
                                        order.figure_review_status === 'pending' ||
                                        (order.figure_review_status === 'approved' &&
                                            order.goods_status === 'preparing' &&
                                            order.inventory_consumed === false)) && (
                                        <>
                                            <button
                                                type="button"
                                                className={`${button} bg-[#3c8527]`}
                                                disabled={order.goods_status === 'awaiting_address'}
                                                onClick={() => select(order, 'approve')}
                                            >
                                                {t.approve}
                                            </button>
                                            <button
                                                type="button"
                                                className={`${button} text-red-200`}
                                                onClick={() => select(order, 'reject')}
                                            >
                                                {t.reject}
                                            </button>
                                        </>
                                    )}
                                {order.status === 'paid' &&
                                    order.figure_review_status === 'approved' &&
                                    order.goods_status === 'preparing' &&
                                    order.inventory_consumed === true && (
                                        <button
                                            type="button"
                                            className={button}
                                            onClick={() => select(order, 'printing')}
                                        >
                                            {t.start}
                                        </button>
                                    )}
                                {order.status === 'paid' &&
                                    order.figure_review_status === 'approved' &&
                                    order.goods_status === 'printing' && (
                                        <button
                                            type="button"
                                            className={button}
                                            onClick={() => select(order, 'shipping')}
                                        >
                                            {t.ship}
                                        </button>
                                    )}
                                {order.status === 'shipping' && order.figure_review_status === 'approved' && !order.refund_status && (
                                    <button
                                        type="button"
                                        className={button}
                                        onClick={() => select(order, 'completed')}
                                    >
                                        {t.complete}
                                    </button>
                                )}
                                {(['refund_pending', 'partially_refunded'].includes(order.status) ||
                                    (['shipping', 'completed'].includes(order.status) && !!order.refund_status)) && (
                                    <button type="button" className={button} onClick={() => select(order, 'sync')}>
                                        {t.sync}
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </article>
            ))}
            {data && (
                <div className="flex items-center justify-center gap-4 text-xs text-white/50">
                    <button
                        type="button"
                        className={button}
                        disabled={page <= 1 || loading}
                        onClick={() => setPage((value) => value - 1)}
                    >
                        {t.previous}
                    </button>
                    <span>
                        {page} / {data.total_pages} · {data.total}
                    </span>
                    <button
                        type="button"
                        className={button}
                        disabled={page >= data.total_pages || loading}
                        onClick={() => setPage((value) => value + 1)}
                    >
                        {t.next}
                    </button>
                </div>
            )}
            {selection && (
                <OrderActionDialog
                    key={`${selection.order.id}:${selection.action}`}
                    current={current}
                    selection={selection}
                    onClose={() => setSelection(null)}
                    onSaved={() => {
                        if (selection.action === 'prices') setSavedNotice(t.cartPrices.saved.replace('{id}', selection.order.id))
                        setSelection(null)
                        setReload((value) => value + 1)
                    }}
                />
            )}
            {preview && (
                <Skin3DModal isOpen textureUrl={preview} current={current} onClose={() => setPreview(null)} />
            )}
        </>
    )
}

function OrderActionDialog({
    current,
    selection: { order, action },
    onClose,
    onSaved,
}: {
    current: LangData
    selection: Selection
    onClose: () => void
    onSaved: () => void
}) {
    const t = current.figureManagement
    const dialog = useRef<HTMLDialogElement>(null)
    const inFlight = useRef(false)
    const abort = useRef<AbortController | null>(null)
    const [saving, setSaving] = useState(false)
    const [checked, setChecked] = useState(false)
    const [carrier, setCarrier] = useState('Cainiao US DDP / USPS')
    const [text, setText] = useState('')
    const [prices, setPrices] = useState<Record<string, string>>(() =>
        action === 'prices' ? Object.fromEntries(order.items.map(item => [item.id, item.price.toFixed(2)])) : {},
    )
    const [error, setError] = useState('')
    useEffect(() => {
        dialog.current?.showModal()
        return () => abort.current?.abort()
    }, [])
    const title = {
        approve: t.approve,
        reject: t.reject,
        printing: t.start,
        shipping: t.ship,
        completed: t.complete,
        sync: t.sync,
        prices: t.cartPrices.edit,
    }[action]
    const hint = {
        approve: t.approveHint,
        reject: t.rejectHint,
        printing: t.startHint,
        shipping: t.shippingHint,
        completed: t.completeHint,
        sync: '',
        prices: t.cartPrices.hint,
    }[action]
    const priceItems = action === 'prices'
        ? order.items.map(item => ({ id: item.id, expected_price: item.price, price: Number(prices[item.id]) }))
        : []
    let previewTotal = '—'
    if (action === 'prices' && priceItems.every(({ price }) =>
        price > 0 && price <= 999999.99 && Number(price.toFixed(2)) === price
    )) {
        const cents = priceItems.reduce((sum, item) => sum + Math.round(item.price * 100), 0)
        const discount = Math.round(cents * order.global_discount_bps / 10000)
        previewTotal = `$${((cents - discount + Math.round(order.shipping_fee * 100)) / 100).toFixed(2)} USD`
    }
    const pricesChanged = priceItems.some(item => item.price !== item.expected_price)
    const invalidShipping = action === 'shipping' && (!carrier.trim() || !text.trim())
    const submit = async () => {
        if (
            inFlight.current ||
            (action === 'approve' && !checked) ||
            (action === 'reject' && !text.trim()) ||
            (action === 'prices' && !pricesChanged) ||
            invalidShipping
        )
            return
        inFlight.current = true
        setSaving(true)
        setError('')
        const session = getAuthSessionKey()
        const controller = new AbortController()
        abort.current = controller
        let path: string
        let body: Record<string, unknown> | undefined
        if (action === 'prices') {
            path = 'item-prices'
            body = { items: priceItems }
        } else if (action === 'approve' || action === 'reject') {
            path = 'review'
            body = { decision: action, reason: text.trim() }
        } else if (action === 'sync') {
            path = 'refund/sync'
        } else {
            path = 'fulfillment'
            body = action === 'shipping'
                ? { stage: action, shipping_carrier: carrier.trim(), tracking_number: text.trim() }
                : { stage: action }
        }
        try {
            const response = await apiFetch(`/api/figure/orders/${encodeURIComponent(order.id)}/${path}`, {
                method: action === 'prices' ? 'PATCH' : 'POST',
                body: body ? JSON.stringify(body) : undefined,
                auth: 'required',
                signal: controller.signal,
                skipGlobalError: true,
            })
            const result = await apiResponseJson(response).catch(() => null)
            if (action === 'prices' && !response.ok) {
                if (response.status === 409 || response.status === 404) throw new Error(t.cartPrices.changed)
                if (response.status === 503) throw new Error(t.cartPrices.checkoutBusy)
                if (response.status === 422) throw new Error(t.models.invalidPrice)
            }
            if (!response.ok) throw new Error(extractApiErrorMessage(result?.detail, t.actionFailed))
            if (!controller.signal.aborted && session === getAuthSessionKey()) onSaved()
        } catch (err) {
            if (!controller.signal.aborted && session === getAuthSessionKey())
                setError(err instanceof Error ? err.message : t.actionFailed)
        } finally {
            if (!controller.signal.aborted && session === getAuthSessionKey()) {
                inFlight.current = false
                setSaving(false)
            }
        }
    }
    return createPortal(
        <dialog
            ref={dialog}
            aria-labelledby="figure-action-title"
            onCancel={(event) => {
                event.preventDefault()
                if (!saving) onClose()
            }}
            className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto border border-white/20 bg-[#151915] p-6 text-white backdrop:bg-black/70 ${current.fontClass}`}
        >
            <h2 id="figure-action-title" className="m-0 text-lg">
                {title}
            </h2>
            <p className="text-xs text-white/45">
                #{order.id} · ${order.total_price.toFixed(2)} USD
                {action === 'prices' && ` · ${t.customer} ${order.user_id}`}
            </p>
            <p className="text-sm leading-relaxed text-white/70">{hint}</p>
            <form
                aria-labelledby="figure-action-title"
                onSubmit={(event) => {
                    event.preventDefault()
                    void submit()
                }}
                className="space-y-4"
            >
                {action === 'prices' && (
                    <>
                        {order.items.map(item => (
                            <div key={item.id}>
                                <label htmlFor={`price-${item.id}`} className="block text-sm">
                                    {[item.sticker_snapshot?.skin_name || item.source_snapshot?.name || item.source_current?.name, itemModelName(item)].filter(Boolean).join(' · ')}
                                    <span className="ml-2 text-xs text-white/55">#{item.id}</span>
                                    <span className="mt-1 block text-xs text-white/70">{t.cartPrices.unit}</span>
                                </label>
                                <input id={`price-${item.id}`} name={`price-${item.id}`} type="number" inputMode="decimal"
                                    required min="0.01" max="999999.99" step="0.01" disabled={saving} value={prices[item.id]}
                                    onChange={event => setPrices({ ...prices, [item.id]: event.target.value })}
                                    className={`${field} mt-1 min-h-12 text-base`}
                                />
                            </div>
                        ))}
                        <p className="text-sm text-[#a6df7a]">
                            {t.cartPrices.total} · {previewTotal}
                        </p>
                        <p className="text-xs text-white/60">{t.cartPrices.checkoutHint}</p>
                    </>
                )}
                {action === 'approve' && (
                    <label className="flex items-start gap-3 text-sm">
                        <input
                            type="checkbox"
                            required
                            checked={checked}
                            disabled={saving}
                            onChange={(event) => setChecked(event.target.checked)}
                            className="mt-1 accent-[#84c96b]"
                        />
                        {t.approveCheck}
                    </label>
                )}
                {action === 'reject' && (
                    <label className="block text-sm">
                        {t.reason}
                        <textarea
                            required
                            value={text}
                            disabled={saving}
                            maxLength={2000}
                            rows={4}
                            onChange={(event) => setText(event.target.value)}
                            placeholder={t.reasonPlaceholder}
                            className={`${field} mt-2`}
                        />
                    </label>
                )}
                {action === 'shipping' && (
                    <div className="space-y-3">
                        <label className="block text-sm">
                            {t.carrier}
                            <input
                                type="text"
                                required
                                value={carrier}
                                disabled={saving}
                                maxLength={100}
                                onChange={(event) => setCarrier(event.target.value)}
                                className={`${field} mt-1.5`}
                            />
                        </label>
                        <label className="block text-sm">
                            {t.tracking}
                            <input
                                type="text"
                                required
                                value={text}
                                disabled={saving}
                                maxLength={200}
                                onChange={(event) => setText(event.target.value)}
                                className={`${field} mt-1.5`}
                            />
                        </label>
                    </div>
                )}
                {error && (
                    <p role="alert" className="text-xs text-red-200">
                        {error}
                    </p>
                )}
                <div className="flex justify-end gap-2">
                    <button type="button" disabled={saving} className={button} onClick={onClose}>
                        {t.cancel}
                    </button>
                    <button
                        type="submit"
                        disabled={
                            saving ||
                            (action === 'approve' && !checked) ||
                            (action === 'reject' && !text.trim()) ||
                            (action === 'prices' && !pricesChanged) ||
                            invalidShipping
                        }
                        className={`${button} ${action === 'reject' ? 'bg-red-900/50' : 'bg-[#3c8527]'}`}
                    >
                        {saving ? t.saving : action === 'prices' ? t.models.save : t.confirm}
                    </button>
                </div>
            </form>
        </dialog>,
        document.body,
    )
}
