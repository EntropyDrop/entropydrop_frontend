import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { getGoogleSignInLocale, type LangData } from '../../../constants/lang'
import { AddressManager } from '../../../components/AddressManager'
import { useAuthSession } from '../../../hooks/useAuthSession'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useOrderPayment } from '../../../hooks/useOrderPayment'
import { usePaymentStatus } from '../../../hooks/usePaymentStatus'
import { apiFetch, apiResponseJson } from '../../../utils/api'
import { getAuthSessionKey } from '../../../utils/authSession'
import { waitForAuthReady } from '../../../utils/authClient'
import type { FigureSkinSource } from './figureSource'
import type { FigureModel } from './figureModels'
import type { KitSpecifications } from './kitSpecifications'
import { KitSpecificationsDetails } from './KitSpecificationsDetails'
import { validateAddress } from '../../../constants/shippingAddress'
import { figureDiscountAmount, type FigureOffer } from '../../../hooks/useFigureOffer'
import { FigureDiscountBadge } from '../../../components/FigureDiscountBadge'

const GoogleSignInButton = lazy(() => import('../../../components/GoogleSignInButton').then(m => ({ default: m.GoogleSignInButton })))
const buttonClass = 'border border-white/20 px-4 py-2 text-xs hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer'
const checkoutButtonClass = 'min-h-13 border border-white/20 px-4 py-3 text-sm font-medium hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer'

interface Address { id: string; recipient_name: string; country: string; phone: string; zip_code: string; state: string; city: string; detail_address: string; is_default: boolean }
interface Stock extends FigureOffer { available: boolean; shipping_fee: number; stock?: number; kit_specifications?: KitSpecifications | null }
interface Props { current: LangData; source: FigureSkinSource; model: FigureModel & { orderModelType: string }; onClose: () => void }

export function FigureCommissionDialog(props: Props) {
    const session = useAuthSession()
    const [initialSession] = useState(session)
    const { onClose } = props
    useEffect(() => { if (session !== initialSession) onClose() }, [session, initialSession, onClose])
    if (session !== initialSession) return null
    return <CommissionSession {...props} session={session} />
}

function CommissionSession({ current, source, model, onClose, session }: Props & { session: string | null }) {
    const t = current.figurePrint.commissionOrder
    const { user: userProfile } = useCurrentUser()
    const { isPaymentUnderMaintenance } = usePaymentStatus()
    const navigate = useNavigate()
    const dialog = useRef<HTMLDialogElement>(null)
    const pending = useRef<AbortController | null>(null)
    const submitting = useRef(false)
    const directOrder = useRef<{ selection: string; id: string } | null>(null)
    const [stock, setStock] = useState<Stock | null>(null)
    const [address, setAddress] = useState<Address | null>(null)
    const [addressLoading, setAddressLoading] = useState(false)
    const [addressError, setAddressError] = useState(false)
    const [addressRetry, setAddressRetry] = useState(0)
    const [addressOpen, setAddressOpen] = useState(false)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [loggingIn, setLoggingIn] = useState(false)
    const [error, setError] = useState('')
    const [retry, setRetry] = useState(0)
    const [quantity, setQuantity] = useState(1)
    const [paymentMethod, setPaymentMethod] = useState<'usd' | 'credits'>('usd')
    const unitPrice = stock?.price ?? 0
    const creditsPerKit = stock?.credits_price ?? 300
    const creditsTotal = creditsPerKit * quantity
    const isPro = Boolean(userProfile?.is_pro)
    const userCredits = userProfile?.credits ?? 0
    const useCredits = paymentMethod === 'credits'
    const creditsInsufficient = useCredits && isPro && userCredits < creditsTotal
    const creditsBlocked = useCredits && (!isPro || userCredits < creditsTotal)
    const globalBps = useCredits ? 0 : (stock?.global_discount_bps ?? 0)
    const discountedUnitPrice = unitPrice - figureDiscountAmount(unitPrice, 1, globalBps)
    const globalDiscount = !useCredits && stock ? figureDiscountAmount(stock.price, quantity, stock.global_discount_bps) : 0
    const shippingFee = stock?.shipping_fee
    const totalPrice = stock
        ? useCredits
            ? Math.round(stock.shipping_fee * 100) / 100
            : Math.round((stock.price * quantity - globalDiscount + stock.shipping_fee) * 100) / 100
        : 0
    const maxQuantity = Math.min(10, Math.max(0, stock?.stock ?? 10))
    const available = !!stock?.available && !!stock.kit_specifications && quantity <= maxQuantity
    const addressErrors = address ? validateAddress(address) : {}
    const addressValid = !!address && Object.keys(addressErrors).length === 0
    const shippingReady = !addressLoading && addressValid
    const { pay, isProcessing } = useOrderPayment({
        authSession: session, current,
        onSuccess: orderId => {
            onClose()
            navigate(`/skin/orders?order=${encodeURIComponent(orderId)}`)
        },
        onError: setError,
    })
    const busy = saving || isProcessing
    const orderFields = {
        order_type: 'print',
        payment_method: paymentMethod,
        log_id: source.id,
        model_type: model.orderModelType,
        shipping_source: 'address_book' as const,
        address_id: address?.id,
        quantity,
        // Backend /api/orders currently validates sticker_language as Literal["en", "zh-hans"].
        sticker_language: current.lang === 'zh-hans' ? 'zh-hans' : 'en',
        global_discount_version: useCredits ? undefined : stock?.global_discount_version,
        expected_shipping_fee: stock?.shipping_fee,
    }

    async function createOrder(signal: AbortSignal, buyNow = false): Promise<{ id: string; status?: string }> {
        const response = await apiFetch('/api/orders', {
            method: 'POST', auth: 'required', signal, skipGlobalError: true,
            body: JSON.stringify({ ...orderFields, ...(buyNow ? { checkout_mode: 'buy_now' } : {}) }),
        })
        const data = await apiResponseJson(response)
        if (!response.ok) {
            if (data.detail === 'figure_discount_changed' || data.detail === 'figure_shipping_changed') {
                setRetry(value => value + 1)
                throw new Error(data.detail === 'figure_discount_changed' ? current.figureDiscount.changed : current.figureShipping.changed)
            }
            if (data.detail?.code === 'invalid_shipping_address') {
                throw new Error(data.detail?.fields?.country === 'country_unsupported'
                    ? current.address.validation.country_unsupported
                    : current.address.completeAddress)
            }
            if (typeof data.detail === 'string' && data.detail.includes('exclusive to active Pro')) {
                throw new Error(t.creditsExclusiveError)
            }
            if (typeof data.detail === 'string' && data.detail.includes('Insufficient credits')) {
                throw new Error(t.insufficientCreditsError)
            }
            throw new Error(data.detail === 'Kit specifications are unavailable' ? t.specificationsUnavailable
                : data.detail === 'Item limit for unpaid orders reached' ? t.limitReached
                : data.detail === 'This model is sold out' || data.detail === 'Insufficient stock for this quantity' ? t.unavailable
                : t.createFailed)
        }
        if (typeof data.id !== 'string' || !data.id) throw new Error(t.createFailed)
        if (useCredits) window.dispatchEvent(new Event('user-updated'))
        return { id: data.id, status: typeof data.status === 'string' ? data.status : undefined }
    }

    function buyNow() {
        if (submitting.current || busy || !session || session !== getAuthSessionKey() || !shippingReady || !available || loading || creditsBlocked) return
        submitting.current = true
        setError('')
        const selection = JSON.stringify({ ...orderFields, address, unitPrice: stock?.price, shippingFee: stock?.shipping_fee })
        if (useCredits && totalPrice <= 0) {
            const controller = new AbortController()
            pending.current = controller
            setSaving(true)
            void createOrder(controller.signal, true)
                .then(({ id }) => {
                    if (controller.signal.aborted || session !== getAuthSessionKey()) return
                    onClose()
                    navigate(`/skin/orders?order=${encodeURIComponent(id)}`)
                })
                .catch(err => {
                    if (!controller.signal.aborted && session === getAuthSessionKey()) {
                        setError(err instanceof Error ? err.message : t.createFailed)
                    }
                })
                .finally(() => {
                    submitting.current = false
                    if (!controller.signal.aborted) setSaving(false)
                })
            return
        }
        void pay(async signal => {
            // A cancelled checkout or uncertain capture resumes the same order.
            if (directOrder.current?.selection === selection) return directOrder.current.id
            const { id } = await createOrder(signal, true)
            if (!signal.aborted && session === getAuthSessionKey()) directOrder.current = { selection, id }
            return id
        }).finally(() => { submitting.current = false })
    }

    useEffect(() => {
        const element = dialog.current!
        element.showModal()
        const onWheel = (event: WheelEvent) => {
            if (event.ctrlKey) return
            let node = event.target instanceof HTMLElement ? event.target : null
            while (node && node !== element) {
                const { overflowY } = window.getComputedStyle(node)
                const scrollable = (overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight
                if (scrollable) {
                    const atTop = node.scrollTop <= 0 && event.deltaY < 0
                    const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1 && event.deltaY > 0
                    if (!atTop && !atBottom) return
                }
                node = node.parentElement
            }
            if (event.cancelable) event.preventDefault()
        }
        element.addEventListener('wheel', onWheel, { passive: false })
        return () => {
            element.removeEventListener('wheel', onWheel)
            element.close()
            pending.current?.abort()
        }
    }, [])

    useEffect(() => {
        const controller = new AbortController()
        async function load() {
            setLoading(true)
            setStock(null)
            try {
                await waitForAuthReady()
                if (controller.signal.aborted || session !== getAuthSessionKey()) return
                const options = { signal: controller.signal, skipGlobalError: true }
                const stockResponse = await apiFetch('/api/orders/model-stock?order_type=print', options)
                if (!stockResponse.ok) throw new Error(t.failed)
                const models: Stock[] = await apiResponseJson(stockResponse)
                if (controller.signal.aborted || session !== getAuthSessionKey()) return
                // Never substitute an older model's price or stock for the Cute kit.
                const kit = models.find(item => item.model_type === model.orderModelType)
                setStock(kit && Number.isFinite(kit.price) && kit.price > 0 && Number.isFinite(kit.shipping_fee) && kit.shipping_fee >= 0 ? kit : null)
            } catch {
                if (!controller.signal.aborted && session === getAuthSessionKey()) setError(t.failed)
            } finally { if (!controller.signal.aborted) setLoading(false) }
        }
        void load()
        return () => controller.abort()
    }, [session, retry, t.failed, model.orderModelType])

    useEffect(() => {
        if (!session) return
        const controller = new AbortController()
        async function loadAddresses() {
            setAddressLoading(true)
            setAddressError(false)
            try {
                const response = await apiFetch('/api/addresses', { signal: controller.signal, skipGlobalError: true, auth: 'required' })
                if (!response.ok) throw new Error('Could not load addresses')
                const addresses: Address[] = await apiResponseJson(response)
                if (controller.signal.aborted || session !== getAuthSessionKey()) return
                setAddress(selected => addresses.find(item => item.id === selected?.id) || addresses.find(item => item.is_default) || addresses[0] || null)
            } catch {
                if (!controller.signal.aborted && session === getAuthSessionKey()) setAddressError(true)
            } finally { if (!controller.signal.aborted) setAddressLoading(false) }
        }
        void loadAddresses()
        return () => controller.abort()
    }, [session, addressRetry])

    async function login({ credential }: { credential?: string }) {
        if (!credential || loggingIn) return
        const controller = new AbortController()
        pending.current = controller
        setLoggingIn(true)
        setError('')
        try {
            const response = await apiFetch('/api/auth/google', { method: 'POST', signal: controller.signal, skipGlobalError: true, body: JSON.stringify({ credential }) })
            if (!response.ok) throw new Error(t.loginFailed)
            const data = await apiResponseJson(response)
            if (controller.signal.aborted || session !== getAuthSessionKey()) return
            if (typeof data.access_token !== 'string' || !data.access_token) throw new Error(t.loginFailed)
            localStorage.setItem('token', data.access_token)
            window.dispatchEvent(new Event('auth-token-updated'))
            onClose()
        } catch { if (!controller.signal.aborted) setError(t.loginFailed) }
        finally { if (!controller.signal.aborted) setLoggingIn(false) }
    }

    async function order() {
        if (submitting.current || busy || !session || session !== getAuthSessionKey() || !shippingReady || !available || loading || creditsBlocked) return
        submitting.current = true
        setSaving(true)
        setError('')
        const controller = new AbortController()
        pending.current = controller
        try {
            await createOrder(controller.signal)
            if (controller.signal.aborted || session !== getAuthSessionKey()) return
            onClose()
            navigate('/skin/orders')
        } catch (error) { if (!controller.signal.aborted && session === getAuthSessionKey()) setError(error instanceof Error ? error.message : t.createFailed) }
        finally { submitting.current = false; if (!controller.signal.aborted) setSaving(false) }
    }

    return createPortal(<dialog ref={dialog} aria-labelledby="commission-title" onWheel={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); if (!busy) onClose() }} className={`fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-md overflow-hidden overscroll-contain border-l border-white/15 bg-[#131713] p-0 text-white shadow-2xl backdrop:bg-black/50 ${current.fontClass}`}>
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
                <h2 id="commission-title" className="m-0 text-xl">{t.title}</h2>
                <button type="button" disabled={busy} onClick={onClose} className={`${buttonClass} shrink-0`}>{current.modal.cancel}</button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 space-y-5">
                <div>
                    <h3 className="m-0 mb-2 text-lg">{source.name || current.figurePrint.unnamedSkin}</h3>
                    <p className="m-0 text-xs text-white/50">{current.figurePrint.publisher}: {source.publisher || current.figurePrint.unknownPublisher}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                        <span className="inline-flex items-center gap-1 border border-[#84c96b]/35 bg-[#84c96b]/12 px-2 py-0.5 text-[11px] text-[#a6df7a]">{t.usDdpBadge}</span>
                        <span className="inline-flex items-center gap-1 border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[11px] text-amber-200">{t.collectibleBadge}</span>
                    </div>
                </div>
                {loading ? <p role="status" className="text-sm">{t.loading}</p> : <>
                    {stock && <div className="space-y-2">
                        <div className="text-xs text-white/55">{t.paymentMethodLabel}</div>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => { setPaymentMethod('usd'); setError('') }}
                                className={`border px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-40 ${!useCredits ? 'border-[#84c96b] bg-[#84c96b]/15 text-white' : 'border-white/15 bg-white/[0.03] text-white/60 hover:border-white/30'}`}
                            >
                                <div className="text-xs font-bold">
                                    {t.payWithUsd.replace('{price}', (globalBps > 0 ? discountedUnitPrice : unitPrice).toFixed(2))}
                                </div>
                                {globalBps > 0 && <del className="text-[10px] text-white/40">${unitPrice.toFixed(2)}</del>}
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => { setPaymentMethod('credits'); setError('') }}
                                className={`border px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-40 ${useCredits ? 'border-[#84c96b] bg-[#84c96b]/15 text-white' : 'border-white/15 bg-white/[0.03] text-white/60 hover:border-white/30'}`}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold">{t.payWithCredits.replace('{credits}', String(creditsPerKit))}</span>
                                    <span className="border border-purple-400/40 bg-purple-500/20 px-1 py-0.5 text-[9px] font-bold text-purple-200">{t.proOnlyBadge}</span>
                                </div>
                            </button>
                        </div>
                        {useCredits && session && !isPro && (
                            <p className="m-0 text-xs text-amber-200">
                                {t.proRequiredHint}{' '}
                                <Link to="/pro" onClick={onClose} className="underline text-[#a6df7a] hover:text-white">
                                    {t.upgradeToProLink}
                                </Link>
                            </p>
                        )}
                        {useCredits && session && isPro && (
                            <p className={`m-0 text-xs ${creditsInsufficient ? 'text-amber-200' : 'text-[#a6df7a]'}`}>
                                {creditsInsufficient
                                    ? t.insufficientCreditsHint.replace('{needed}', String(creditsTotal)).replace('{balance}', String(userCredits))
                                    : t.creditsBalanceHint.replace('{balance}', String(userCredits))}
                            </p>
                        )}
                    </div>}
                    {stock && !useCredits && <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{t.price}</span><span className="inline-flex items-center gap-2">
                        {globalBps > 0 ? <><del className="text-white/45">${unitPrice.toFixed(2)}</del><strong>${discountedUnitPrice.toFixed(2)} USD</strong><FigureDiscountBadge current={current} bps={globalBps} /></> : <strong>${unitPrice.toFixed(2)} USD</strong>}
                    </span></div>}
                    {!available && !error && <p role="status" className="text-sm text-amber-200">{stock?.available && !stock.kit_specifications ? t.specificationsUnavailable : t.unavailable}</p>}
                </>}
                <div className="flex items-center justify-between gap-4 text-sm">
                    <label htmlFor="figure-kit-quantity">{t.quantity}</label>
                    <select id="figure-kit-quantity" value={quantity} disabled={loading || busy || !stock?.available} onChange={event => setQuantity(Number(event.target.value))} className="border border-white/20 bg-[#131713] px-3 py-2 text-white disabled:opacity-40">
                        {Array.from({ length: Math.max(maxQuantity, quantity, 1) }, (_, i) => i + 1).map(value => <option key={value} value={value} disabled={value > maxQuantity}>{value}</option>)}
                    </select>
                </div>
                {stock?.kit_specifications && <section className="border border-white/10 p-4"><KitSpecificationsDetails specifications={stock.kit_specifications} skinId={source.id} current={current} /></section>}
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <dt className="text-white/50">{t.shipping}</dt><dd className="m-0 text-right">{shippingFee !== undefined ? t.shippingPerOrder.replace('{amount}', shippingFee.toFixed(2)) : '—'}</dd>
                    {globalDiscount > 0 && <><dt>{current.figureDiscount.discount}</dt><dd className="m-0 text-right text-[#a6df7a]">−${globalDiscount.toFixed(2)} USD</dd></>}
                    {stock && <><dt>{t.total}</dt><dd className="m-0 text-right"><strong>{useCredits ? `${creditsTotal} Credits${totalPrice > 0 ? ` + $${totalPrice.toFixed(2)} USD` : ''}` : `$${totalPrice.toFixed(2)} USD`}</strong></dd></>}
                    <dt className="text-white/50">{t.production}</dt><dd className="m-0 text-right">{t.productionTime}</dd>
                    <dt className="text-white/50">{t.delivery}</dt><dd className="m-0 text-right">{t.deliveryTime}</dd>
                </dl>
                <p className="m-0 text-xs text-white/50">{t.policyNote} <a href="/skin/refund-policy" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">{t.policyLink}</a></p>
                <p className="m-0 text-xs text-white/40">{t.disclaimer}</p>
            </div>
            <footer className="flex shrink-0 flex-col gap-4 border-t border-white/10 px-6 py-5">
                {!session ? <div className="space-y-3"><p className="text-sm">{t.signIn}</p><p className="text-xs text-white/50">{current.figurePrint.loginForCommission}</p>{loggingIn ? <p role="status">{current.figurePrint.loggingIn}</p> : <Suspense fallback={<p>{current.figurePrint.loggingIn}</p>}><GoogleSignInButton onSuccess={login} onError={() => setError(t.loginFailed)} locale={getGoogleSignInLocale(current.lang)} /></Suspense>}</div> : <>
                    <div className="min-w-0 space-y-2 border border-white/10 p-4">
                        <div className="flex justify-between gap-3 text-sm">
                            <span>{t.shipTo}</span>
                            <button type="button" disabled={busy || addressLoading} onClick={() => setAddressOpen(true)} className="cursor-pointer text-[#84c96b] hover:underline">{t.change}</button>
                        </div>
                        <p className="mb-0 max-h-20 overflow-y-auto overscroll-contain break-words text-xs leading-relaxed text-white/65">
                            {addressLoading
                                ? current.orders.loading
                                : address
                                    ? <>{address.recipient_name && <>{address.recipient_name}<br /></>}{`${address.country} · ${address.state} ${address.city} ${address.detail_address} ${address.zip_code}`}</>
                                    : t.noAddress}
                        </p>
                        {address && !addressValid && (
                            <p role="status" className="mb-0 text-xs text-amber-200">
                                {addressErrors.country === 'country_unsupported'
                                    ? current.address.validation.country_unsupported
                                    : current.address.completeAddress}
                            </p>
                        )}
                        {addressError && <p role="alert" className="mb-0 text-xs text-amber-200">{t.addressLoadFailed} <button type="button" onClick={() => setAddressRetry(value => value + 1)} className="cursor-pointer underline">{current.figurePrint.retry}</button></p>}
                    </div>
                    {isPaymentUnderMaintenance && (
                        <div className="flex items-center gap-2 border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300 text-xs">
                            <Icon icon="pixelarticons:alert" className="text-base shrink-0 text-amber-400" />
                            <span>{t.paymentUnderMaintenance}</span>
                        </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                        <button type="button" disabled={loading || busy || !available || !shippingReady || creditsBlocked} onClick={order} className={checkoutButtonClass}>{saving ? t.submitting : t.checkout}</button>
                        <button type="button" disabled={loading || busy || !available || !shippingReady || creditsBlocked || (totalPrice > 0 && isPaymentUnderMaintenance)} onClick={buyNow} className={`${checkoutButtonClass} ${(totalPrice > 0 && isPaymentUnderMaintenance) || creditsBlocked ? 'bg-white/10 text-white/30 cursor-not-allowed border-white/10' : 'bg-[#3c8527] hover:bg-[#4ea632]'}`}>
                            {isProcessing
                                ? t.buying
                                : totalPrice > 0 && isPaymentUnderMaintenance
                                    ? current.common.paymentUnderMaintenanceBtn
                                    : stock
                                        ? useCredits
                                            ? totalPrice > 0
                                                ? t.redeemBuyNow.replace('{credits}', String(creditsTotal)).replace('{shipping}', totalPrice.toFixed(2))
                                                : t.redeemFreeShipping.replace('{credits}', String(creditsTotal))
                                            : `${t.buyNow} · $${totalPrice.toFixed(2)} USD`
                                        : t.buyNow}
                        </button>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 opacity-75 text-[10px] select-none font-mono">
                        <span>via</span>
                        <Icon icon="fa6-brands:stripe" aria-label="Stripe" className="text-[#635BFF] text-2xl shrink-0" />
                    </div>
                </>}
                {error && <div role="alert" className="space-y-3 text-xs text-red-200"><p>{error}</p><button type="button" disabled={busy} onClick={() => { setError(''); setRetry(value => value + 1) }} className={buttonClass}>{current.figurePrint.retry}</button></div>}
            </footer>
        </div>
        <AddressManager isOpen={addressOpen} current={current} onClose={() => setAddressOpen(false)}
            onSelect={selected => { setAddress(selected); setAddressOpen(false) }}
            onUpdate={updated => setAddress(selected => selected?.id === updated.id ? updated : selected)}
            onDelete={id => setAddress(selected => selected?.id === id ? null : selected)} />
    </dialog>, document.body)
}
