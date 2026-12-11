import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { isTrustedStripeUrl } from '../hooks/useOrderPayment'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { getIntlLocale, type LangData } from '../constants/lang'
import { motion, AnimatePresence } from 'framer-motion'
import { apiFetch, apiResponseJson } from '../utils/api'
import { SEO } from '../components/SEO'
import { NotificationActionLink } from '../components/NotificationActionLink'

const MIN_PURCHASE_AMOUNT = 5
const MAX_PURCHASE_AMOUNT = 200
const CREDIT_RATE = 10 // $1.00 USD = 10 Credits

interface CreditsPageProps {
    current: LangData
}

interface CreditLogEntry {
    id: string
    amount: number
    action: string
    source?: string
    actionUrl?: string | null
    timestamp: string
}

type TabType = 'history' | 'earn'

export function CreditsPage({ current }: CreditsPageProps) {
    const authSession = useAuthSession()
    const { user, setUser } = useCurrentUser()
    const { isPaymentUnderMaintenance } = usePaymentStatus()
    const [searchParams, setSearchParams] = useSearchParams()

    const tabFromUrl = searchParams.get('tab')
    const initialTab: TabType = tabFromUrl === 'earn' ? 'earn' : 'history'
    const [activeTab, setActiveTab] = useState<TabType>(initialTab)

    const [items, setItems] = useState<CreditLogEntry[]>([])
    const [page, setPage] = useState(1)
    const [total, setTotal] = useState(0)
    const [pageSize] = useState(15)
    const [isLoading, setIsLoading] = useState(true)
    const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')

    const [preset, setPreset] = useState<number | null>(MIN_PURCHASE_AMOUNT)
    const [customAmount, setCustomAmount] = useState(MIN_PURCHASE_AMOUNT)
    const [customAmountError, setCustomAmountError] = useState('')
    const [isProcessing, setIsProcessing] = useState(false)
    const [awardedCredits, setAwardedCredits] = useState<number | null>(null)

    const customInputRef = useRef<HTMLInputElement>(null)
    const handledSessionRef = useRef<string | null>(null)
    const c = current.credits

    const handleTabChange = (tab: TabType) => {
        setActiveTab(tab)
        setSearchParams(
            (prev) => {
                const next = new URLSearchParams(prev)
                next.set('tab', tab)
                return next
            },
            { replace: true },
        )
    }

    const fetchHistory = useCallback(
        async (p = page) => {
            setIsLoading(true)
            try {
                const res = await apiFetch(`/api/users/me/credits/history?page=${p}&page_size=${pageSize}`)
                if (res.ok) {
                    const data = await apiResponseJson(res)
                    setItems(data.items || [])
                    setTotal(data.total || 0)
                }
            } catch (e) {
                console.error('Failed to fetch credit history', e)
            } finally {
                setIsLoading(false)
            }
        },
        [page, pageSize],
    )

    useEffect(() => {
        setItems([])
    }, [authSession])

    useEffect(() => {
        if (!authSession) return
        void fetchHistory(page)
    }, [authSession, page, fetchHistory])

    useEffect(() => {
        if (!authSession) return
        const returningSessionId = searchParams.get('session_id')
        const checkoutCancelled = searchParams.get('checkout_cancelled')
        if (checkoutCancelled === '1') {
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev)
                    next.delete('checkout_cancelled')
                    next.delete('session_id')
                    next.delete('payment_redirect')
                    return next
                },
                { replace: true },
            )
            return
        }
        if (!returningSessionId || handledSessionRef.current === returningSessionId) return
        handledSessionRef.current = returningSessionId

        let active = true
        setIsProcessing(true)
        void (async () => {
            try {
                const captureRes = await apiFetch('/api/credits/capture', {
                    method: 'POST',
                    body: JSON.stringify({ session_id: returningSessionId }),
                })
                if (!active) return
                if (captureRes.ok) {
                    const result = await apiResponseJson(captureRes)
                    setUser((previous) =>
                        previous ? { ...previous, credits: result.new_balance } : previous,
                    )
                    window.dispatchEvent(new Event('user-updated'))
                    setAwardedCredits(Number(result.credits_awarded) || 0)
                    setCustomAmount(MIN_PURCHASE_AMOUNT)
                    setPreset(MIN_PURCHASE_AMOUNT)
                    void fetchHistory(1)
                } else {
                    let errMsg = 'Payment confirmation failed'
                    try {
                        const err = await apiResponseJson(captureRes)
                        errMsg = err.detail || errMsg
                    } catch {
                        // ignore JSON parse error
                    }
                    if (errMsg !== 'Payment not completed') {
                        alert(errMsg)
                    }
                }
            } catch (e) {
                console.error('Credit capture after Stripe redirect failed', e)
            } finally {
                if (active) {
                    setIsProcessing(false)
                    setSearchParams(
                        (prev) => {
                            const next = new URLSearchParams(prev)
                            next.delete('session_id')
                            next.delete('checkout_cancelled')
                            next.delete('payment_redirect')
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
    }, [authSession, fetchHistory, searchParams, setSearchParams, setUser])

    const amountValid =
        Number.isInteger(customAmount) &&
        customAmount >= MIN_PURCHASE_AMOUNT &&
        customAmount <= MAX_PURCHASE_AMOUNT

    const handlePay = async () => {
        if (isProcessing || isPaymentUnderMaintenance) return
        if (!amountValid) {
            setCustomAmountError(c.customAmountRangeError)
            customInputRef.current?.focus()
            return
        }
        setCustomAmountError('')
        if (!authSession) {
            alert(current.common.authRequired)
            return
        }

        setIsProcessing(true)
        try {
            const returnUrl = `${window.location.origin}/credits`
            const res = await apiFetch('/api/credits/purchase', {
                method: 'POST',
                body: JSON.stringify({
                    amount: customAmount,
                    return_url: returnUrl,
                }),
            })
            if (!res.ok) {
                const err = await apiResponseJson(res)
                throw new Error(err.detail || 'Failed to create payment session')
            }
            const data = await apiResponseJson(res)
            const checkoutUrl = isTrustedStripeUrl(data.checkout_url)
            if (!data.session_id || !checkoutUrl) {
                throw new Error('Invalid Stripe checkout session')
            }
            window.location.assign(checkoutUrl)
        } catch (e) {
            alert(e instanceof Error ? e.message : 'Failed to create payment session')
            setIsProcessing(false)
        }
    }

    const currentBalance = user?.credits ?? 0

    const getActionStyles = (amount: number) => {
        if (amount > 0) {
            return {
                icon: 'pixelarticons:plus',
                color: 'text-[#a6df7a]',
                bg: 'bg-[#a6df7a]/10',
                border: 'border-[#a6df7a]/20',
            }
        }
        return {
            icon: 'pixelarticons:minus',
            color: 'text-red-400',
            bg: 'bg-red-400/10',
            border: 'border-red-400/20',
        }
    }

    const actionLabels: Record<string, string> = {
        daily_login: c.actionDailyLogin,
        monthly_login: c.actionMonthlyLogin,
        generation: c.actionGeneration,
        refund: c.actionRefund,
        subscription_grant: c.actionSubscriptionGrant,
        purchase: c.actionPurchase,
        system_gift: c.actionSystemGift,
        dispute_hold: c.actionDisputeHold,
        dispute_won: c.actionDisputeWon,
        figure_redemption: c.actionFigureRedemption,
        figure_redemption_refund: c.actionFigureRedemptionRefund,
    }

    const formatActionName = (action: string): string => actionLabels[action] ?? action

    const filteredItems = items.filter((item) => {
        if (filter === 'income') return item.amount > 0
        if (filter === 'expense') return item.amount < 0
        return true
    })

    const totalPages = Math.ceil(total / pageSize)

    return (
        <PageContainer
            bg="bg-black/60 backdrop-blur-xl"
            animate="animate-in fade-in slide-in-from-bottom-4 duration-500"
            gap="gap-2.5"
            className={`${current.fontClass || 'font-pixel-hans'} font-pixel-hans`}
        >
            <SEO title={c.pageTitle} description={c.pageDesc} />

            {/* Top Balance Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-1">
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2.5 text-[#a6df7a]">
                        <Icon icon="pixelarticons:zap" className="text-2xl sm:text-3xl animate-pulse" />
                        <h1 className="text-xl sm:text-2xl font-bold">{c.pageTitle}</h1>
                    </div>
                    <p className="text-white/60 text-xs sm:text-sm max-w-xl">{c.pageDesc}</p>
                </div>

                <div className="flex flex-wrap items-stretch gap-2.5 shrink-0">
                    {user && (
                        <div className="border border-white/10 bg-white/5 p-3 flex flex-col justify-between min-w-[180px]">
                            <span className="text-[10px] text-white/45 uppercase tracking-wider flex items-center gap-1.5">
                                <Icon icon="pixelarticons:calendar-month" className="text-xs text-[#a6df7a]" />
                                {c.nextMonthlyRewardLabel}
                            </span>
                            <span className="text-base sm:text-lg font-bold text-white tabular-nums mt-1">
                                {(user.next_monthly_login_days ?? 0) > 0
                                    ? c.nextMonthlyRewardDays.replace('{days}', String(user.next_monthly_login_days))
                                    : c.nextMonthlyRewardReady}
                            </span>
                            {user.next_monthly_login_at && (user.next_monthly_login_days ?? 0) > 0 && (
                                <span className="text-[10px] text-white/40 mt-0.5">
                                    {c.nextMonthlyRewardDate.replace(
                                        '{date}',
                                        new Date(user.next_monthly_login_at).toLocaleDateString(getIntlLocale(current.lang)),
                                    )}
                                </span>
                            )}
                            {user.is_pro &&
                                (user.pro_credit_grants_remaining ?? 0) > 0 &&
                                user.pro_credit_next_grant_at && (
                                    <span className="text-[10px] text-[#a6df7a]/85 mt-1 pt-1 border-t border-white/10">
                                        {c.nextProGrantNotice
                                            .replace(
                                                '{date}',
                                                new Date(user.pro_credit_next_grant_at).toLocaleDateString(getIntlLocale(current.lang)),
                                            )
                                            .replace('{remaining}', String(user.pro_credit_grants_remaining))}
                                    </span>
                                )}
                        </div>
                    )}

                    <div className="border border-white/10 bg-white/5 p-3 flex flex-col justify-between min-w-[160px]">
                        <span className="text-[10px] text-white/40 uppercase tracking-wider">{c.balanceLabel}</span>
                        <span className="text-2xl sm:text-3xl font-bold text-[#a6df7a] tabular-nums mt-0.5 flex items-center gap-2">
                            <Icon icon="pixelarticons:zap" className="text-xl sm:text-2xl" />
                            {currentBalance}
                        </span>
                    </div>
                </div>
            </div>

            {/* Tabs Navigation */}
            <div className="flex flex-wrap items-center gap-2 mt-1 pb-1.5 border-b border-white/10">
                <button
                    type="button"
                    onClick={() => handleTabChange('history')}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                        activeTab === 'history'
                            ? 'border-[#a6df7a] bg-[#a6df7a]/15 text-[#a6df7a] shadow-[0_0_12px_rgba(166,223,122,0.15)]'
                            : 'border-white/10 bg-white/5 text-white/50 hover:border-white/25 hover:text-white/80'
                    }`}
                >
                    <Icon icon="pixelarticons:bulletlist" className="text-base" />
                    <span>{c.tabHistory}</span>
                    {total > 0 && <span className="text-[10px] text-white/40">({total})</span>}
                </button>

                <button
                    type="button"
                    onClick={() => handleTabChange('earn')}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                        activeTab === 'earn'
                            ? 'border-[#a6df7a] bg-[#a6df7a]/15 text-[#a6df7a] shadow-[0_0_12px_rgba(166,223,122,0.15)]'
                            : 'border-white/10 bg-white/5 text-white/50 hover:border-white/25 hover:text-white/80'
                    }`}
                >
                    <Icon icon="pixelarticons:lightbulb" className="text-base" />
                    <span>{c.tabEarn}</span>
                </button>
            </div>

            <AnimatePresence mode="wait">
                {activeTab === 'history' && (
                    <motion.div
                        key="tab-history"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="space-y-3 mt-1"
                    >
                        {/* Top-Up Section */}
                        <form
                            onSubmit={(e) => {
                                e.preventDefault()
                                void handlePay()
                            }}
                            aria-labelledby="buy-credits-heading"
                            className="border border-white/10 bg-white/5 p-4 flex flex-col gap-3.5"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <Icon icon="pixelarticons:cart-plus" className="text-base text-[#a6df7a]" aria-hidden="true" />
                                    <h2 id="buy-credits-heading" className="m-0 text-sm font-bold text-white">
                                        {c.topUpTitle}
                                    </h2>
                                </div>
                                <div className="text-[10px] text-white/45 flex items-center gap-1">
                                    <Icon icon="pixelarticons:mail" className="text-xs shrink-0" aria-hidden="true" />
                                    <span>{c.supportText}</span>
                                    <a
                                        href="mailto:support@entropydrop.com"
                                        className="text-white/65 hover:text-white transition-colors cursor-pointer underline"
                                    >
                                        support@entropydrop.com
                                    </a>
                                </div>
                            </div>

                            <div role="status" aria-live="polite" className="empty:hidden space-y-2">
                                {isPaymentUnderMaintenance && (
                                    <div className="flex items-center gap-2 border border-amber-500/30 bg-amber-500/10 p-2 text-amber-300 text-xs">
                                        <Icon icon="pixelarticons:alert" className="text-base shrink-0 text-amber-400" aria-hidden="true" />
                                        <span>{c.paymentUnderMaintenance}</span>
                                    </div>
                                )}

                                {awardedCredits !== null && (
                                    <motion.div
                                        initial={{ opacity: 0, y: -6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="flex items-center gap-2 border border-[#a6df7a]/30 bg-[#a6df7a]/10 p-2 text-[#a6df7a] text-xs"
                                    >
                                        <Icon icon="pixelarticons:check" className="text-base shrink-0" aria-hidden="true" />
                                        <span>{c.purchaseSuccessMsg.replace('{credits}', String(awardedCredits))}</span>
                                    </motion.div>
                                )}
                            </div>

                            {/* Preset & Custom Amount Choice Cards + Pay Action */}
                            <div className="flex flex-col lg:flex-row lg:items-start gap-3 lg:gap-6">
                                <fieldset className="m-0 p-0 border-0 min-w-0 flex-1">
                                    <legend className="sr-only">{c.customAmountLegend}</legend>
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                        {[MIN_PURCHASE_AMOUNT, 10, 20, 50].map((d) => {
                                            const active = preset === d
                                            return (
                                                <label
                                                    key={d}
                                                    className={`relative min-w-0 flex flex-col items-center justify-center h-[54px] px-2 transition-colors cursor-pointer border whitespace-nowrap has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#a6df7a] ${
                                                        active
                                                            ? 'border-[#a6df7a] bg-[#a6df7a]/12 text-[#a6df7a] shadow-[0_0_12px_rgba(166,223,122,0.12)]'
                                                            : 'border-white/15 bg-black/25 text-white/55 hover:border-white/30 hover:text-white/85'
                                                    }`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="credit_package"
                                                        value={String(d)}
                                                        checked={active}
                                                        onChange={() => {
                                                            setAwardedCredits(null)
                                                            setCustomAmountError('')
                                                            setPreset(d)
                                                            setCustomAmount(d)
                                                        }}
                                                        className="sr-only"
                                                    />
                                                    <span className="text-sm font-bold leading-none tabular-nums">
                                                        ${d} USD
                                                    </span>
                                                    <span className="text-[10px] mt-1 opacity-75 tabular-nums">
                                                        +{d * CREDIT_RATE} credits
                                                    </span>
                                                    {active && (
                                                        <Icon
                                                            icon="pixelarticons:check"
                                                            aria-hidden="true"
                                                            className="absolute top-1 right-1 text-[11px] text-[#a6df7a]"
                                                        />
                                                    )}
                                                </label>
                                            )
                                        })}

                                        <label
                                            htmlFor="custom-credits-amount"
                                            className={`col-span-2 sm:col-span-1 relative min-w-0 flex flex-col items-center justify-center h-[54px] px-2 transition-colors cursor-text border whitespace-nowrap has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#a6df7a] ${
                                                preset === null
                                                    ? customAmountError
                                                        ? 'border-red-400 bg-red-500/10 text-red-200'
                                                        : 'border-[#a6df7a] bg-[#a6df7a]/12 text-[#a6df7a] shadow-[0_0_12px_rgba(166,223,122,0.12)]'
                                                    : 'border-white/15 bg-black/25 text-white/55 hover:border-white/30 hover:text-white/85'
                                            }`}
                                        >
                                            <div className="flex items-center justify-center gap-0.5 leading-none">
                                                <span className="text-sm font-bold" aria-hidden="true">$</span>
                                                <input
                                                    id="custom-credits-amount"
                                                    ref={customInputRef}
                                                    name="custom_amount"
                                                    type="text"
                                                    inputMode="numeric"
                                                    enterKeyHint="done"
                                                    autoComplete="off"
                                                    pattern="[0-9]*"
                                                    aria-invalid={Boolean(customAmountError)}
                                                    aria-describedby={customAmountError ? 'custom-credits-error' : undefined}
                                                    placeholder="5-200"
                                                    value={preset === null ? (customAmount || '') : ''}
                                                    onChange={(e) => {
                                                        const digits = e.target.value.replace(/\D/g, '')
                                                        setCustomAmountError('')
                                                        if (!digits) {
                                                            setCustomAmount(0)
                                                            return
                                                        }
                                                        const parsed = Math.min(MAX_PURCHASE_AMOUNT, parseInt(digits, 10))
                                                        setAwardedCredits(null)
                                                        setPreset(null)
                                                        setCustomAmount(parsed)
                                                    }}
                                                    onFocus={() => {
                                                        if (preset !== null) {
                                                            setPreset(null)
                                                            setCustomAmount(0)
                                                            setCustomAmountError('')
                                                        }
                                                    }}
                                                    onBlur={() => {
                                                        if (preset === null && !amountValid) {
                                                            setCustomAmountError(c.customAmountRangeError)
                                                        }
                                                    }}
                                                    className="bg-transparent w-14 text-center outline-none text-base leading-none font-bold text-inherit placeholder:text-white/30"
                                                />
                                            </div>
                                            <span className="text-[10px] mt-1 opacity-75 tabular-nums">
                                                <span className="sr-only">{c.customAmountLabel} USD ($5–$200) </span>
                                                {preset === null && amountValid
                                                    ? `+${customAmount * CREDIT_RATE} credits`
                                                    : c.customAmountLabel}
                                            </span>
                                            {preset === null && amountValid && (
                                                <Icon
                                                    icon="pixelarticons:check"
                                                    aria-hidden="true"
                                                    className="absolute top-1 right-1 text-[11px] text-[#a6df7a]"
                                                />
                                            )}
                                        </label>
                                    </div>
                                    {customAmountError && (
                                        <p id="custom-credits-error" role="alert" className="m-0 mt-2 text-xs text-red-300">
                                            {customAmountError}
                                        </p>
                                    )}
                                </fieldset>

                                {/* Primary Checkout Action */}
                                <div className="w-full lg:w-[240px] flex flex-col gap-1 items-stretch lg:items-end shrink-0">
                                    <button
                                        type="submit"
                                        disabled={isProcessing || isPaymentUnderMaintenance}
                                        className={`w-full flex items-center justify-center gap-1.5 h-[54px] border px-4 font-bold text-xs tabular-nums whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${
                                            isPaymentUnderMaintenance
                                                ? 'border-white/10 bg-white/5 text-white/30 cursor-not-allowed'
                                                : 'border-[#a6df7a]/50 bg-[#a6df7a]/15 hover:bg-[#a6df7a]/25 disabled:opacity-40 disabled:pointer-events-none text-[#a6df7a] cursor-pointer hover:shadow-[0_0_12px_rgba(166,223,122,0.15)]'
                                        }`}
                                    >
                                        {isProcessing ? (
                                            <>
                                                <Icon icon="pixelarticons:reload" className="animate-spin text-sm" aria-hidden="true" />
                                                <span>{c.waitingPayment}</span>
                                            </>
                                        ) : isPaymentUnderMaintenance ? (
                                            <>
                                                <Icon icon="pixelarticons:lock" className="text-sm" aria-hidden="true" />
                                                <span>{current.common.paymentUnderMaintenanceBtn}</span>
                                            </>
                                        ) : (
                                            <>
                                                <Icon icon="pixelarticons:check" className="text-sm" aria-hidden="true" />
                                                <span>
                                                    {amountValid
                                                        ? `${c.stripeButton} · $${customAmount}.00 USD`
                                                        : c.stripeButton}
                                                </span>
                                            </>
                                        )}
                                    </button>
                                    {!isProcessing && (
                                        <div className="flex items-center justify-end gap-1.5 px-1 opacity-75 text-[10px] select-none">
                                            <span>via</span>
                                            <Icon
                                                icon="fa6-brands:stripe"
                                                aria-label="Stripe"
                                                className="text-[#635BFF] text-2xl shrink-0"
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Simple 1-line Pro Membership Guide */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border border-[#a6df7a]/30 bg-[#a6df7a]/[0.07] px-3 py-2.5">
                                <p className="m-0 text-xs leading-relaxed text-white/85 flex items-center gap-2">
                                    <Icon icon="pixelarticons:crown" className="text-base text-[#a6df7a] shrink-0" aria-hidden="true" />
                                    <span>{user?.is_pro ? c.proUpsell.textActive : c.proUpsell.textFree}</span>
                                </p>
                                <Link
                                    to="/pro"
                                    className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#a6df7a] hover:bg-[#b8eb91] text-black font-bold text-xs no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                                >
                                    <span>{user?.is_pro ? c.proUpsell.ctaActive : c.proUpsell.ctaFree}</span>
                                    <Icon icon="pixelarticons:arrow-right" className="text-sm shrink-0" aria-hidden="true" />
                                </Link>
                            </div>

                            <p className="m-0 pt-2.5 border-t border-white/10 text-[11px] leading-relaxed text-white/45">
                                {c.purchasePolicyNotice}{' '}
                                <Link to="/skin/tos" className="underline hover:text-white">
                                    {current.terms.tos}
                                </Link>{' '}
                                ·{' '}
                                <Link to="/skin/refund-policy" className="underline hover:text-white">
                                    {current.home.footer.links.refundPolicy}
                                </Link>
                            </p>
                        </form>

                        {/* History Table */}
                        <div className="flex-1 overflow-hidden border border-white/10 bg-white/5 flex flex-col min-h-[450px]">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 border-b border-white/10 bg-white/5">
                                <div className="flex items-center gap-2">
                                    <Icon icon="pixelarticons:bulletlist" className="text-base text-white/60" />
                                    <span className="text-xs font-bold text-white/80">{c.logsTitle}</span>
                                    <span className="text-[10px] text-white/40">({total})</span>
                                </div>

                                <div className="flex items-center gap-1">
                                    {(['all', 'income', 'expense'] as const).map((f) => (
                                        <button
                                            key={f}
                                            type="button"
                                            onClick={() => setFilter(f)}
                                            className={`px-2.5 py-1 text-[10px] font-bold border transition-colors cursor-pointer ${
                                                filter === f
                                                    ? 'border-[#a6df7a] bg-[#a6df7a]/15 text-[#a6df7a]'
                                                    : 'border-white/10 bg-transparent text-white/40 hover:text-white/70'
                                            }`}
                                        >
                                            {f === 'all' ? c.filterAll : f === 'income' ? c.filterIncome : c.filterExpense}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="grid grid-cols-12 gap-3 p-3 border-b border-white/10 bg-white/5 text-[10px] text-white/40 uppercase tracking-widest">
                                <span className="col-span-3">{c.tableTime}</span>
                                <span className="col-span-3">{c.tableType}</span>
                                <span className="col-span-4">{c.tableSource}</span>
                                <span className="col-span-2 text-right">{c.tableAmount}</span>
                            </div>

                            {isLoading ? (
                                <div className="flex-1 flex flex-col justify-center items-center gap-3 min-h-[300px]">
                                    <Icon icon="pixelarticons:reload" className="text-4xl text-[#a6df7a] animate-spin" />
                                    <span className="text-xs tracking-widest text-[#a6df7a]/80 animate-pulse uppercase">
                                        {c.loading}
                                    </span>
                                </div>
                            ) : filteredItems.length === 0 ? (
                                <div className="flex-1 flex flex-col justify-center items-center gap-3 min-h-[300px] text-white/35">
                                    <Icon icon="pixelarticons:info-box" className="text-3xl" />
                                    <span className="text-xs tracking-widest uppercase">{c.empty}</span>
                                </div>
                            ) : (
                                <div className="flex-1 overflow-y-auto custom-scrollbar">
                                    {filteredItems.map((log, i) => {
                                        const styles = getActionStyles(log.amount)
                                        const localDateStr = new Date(log.timestamp).toLocaleString(getIntlLocale(current.lang))
                                        return (
                                            <motion.div
                                                key={log.id}
                                                initial={{ opacity: 0, y: 8 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ delay: i * 0.015 }}
                                                className="grid grid-cols-12 gap-3 p-3.5 border-b border-white/5 hover:bg-white/5 transition-colors items-center group"
                                            >
                                                <div className="col-span-3 flex flex-col min-w-0">
                                                    <span className="text-[11px] text-white/60 tabular-nums truncate">
                                                        {localDateStr}
                                                    </span>
                                                    <span className="text-[9px] text-white/20 uppercase tabular-nums truncate">
                                                        {log.id}
                                                    </span>
                                                </div>
                                                <div className="col-span-3 flex items-center gap-2 min-w-0">
                                                    <div className={`p-1 border ${styles.bg} ${styles.color} ${styles.border}`}>
                                                        <Icon icon={styles.icon} className="text-xs" />
                                                    </div>
                                                    <span className={`text-[10px] uppercase truncate ${styles.color}`}>
                                                        {formatActionName(log.action)}
                                                    </span>
                                                </div>
                                                <div className="col-span-4 flex flex-col min-w-0">
                                                    <span className="text-xs text-white/80 group-hover:text-white transition-colors truncate">
                                                        {log.source || '-'}
                                                    </span>
                                                    {log.action === 'system_gift' && (
                                                        <NotificationActionLink url={log.actionUrl} current={current} />
                                                    )}
                                                </div>
                                                <span
                                                    className={`col-span-2 text-xs text-right font-bold tabular-nums truncate ${styles.color}`}
                                                >
                                                    {log.amount > 0 ? `+${log.amount}` : log.amount}
                                                </span>
                                            </motion.div>
                                        )
                                    })}
                                </div>
                            )}

                            {totalPages > 1 && (
                                <div className="p-2 flex justify-between items-center text-[10px] text-white/60 border-t border-white/10">
                                    <button
                                        type="button"
                                        disabled={page === 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        className="px-3 py-1 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white hover:text-white transition-colors flex items-center gap-1.5"
                                    >
                                        <Icon icon="pixelarticons:chevron-left" />
                                        <span>{c.prevPage}</span>
                                    </button>
                                    <span className="select-none">
                                        {c.pageInfo.replace('{page}', String(page)).replace('{total}', String(totalPages))}
                                    </span>
                                    <button
                                        type="button"
                                        disabled={page >= totalPages}
                                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                        className="px-3 py-1 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white hover:text-white transition-colors flex items-center gap-1.5"
                                    >
                                        <span>{c.nextPage}</span>
                                        <Icon icon="pixelarticons:chevron-right" />
                                    </button>
                                </div>
                            )}
                        </div>
                    </motion.div>
                )}

                {activeTab === 'earn' && (
                    <motion.div
                        key="tab-earn"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="mt-1.5 space-y-3"
                    >
                        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                            <Icon icon="pixelarticons:lightbulb" className="text-lg text-[#a6df7a]" />
                            <span className="text-sm font-bold text-white/80">{c.tabEarn}</span>
                            <span className="text-xs text-white/40 hidden sm:inline">— {c.earnSubtitle}</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {/* Method 1: Monthly Login */}
                            <div className="border border-white/10 bg-white/5 p-4 flex flex-col justify-between hover:border-white/20 transition-colors">
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 text-[#a6df7a]">
                                            <Icon icon="pixelarticons:calendar-month" className="text-xl" />
                                            <h3 className="text-base font-bold text-white">{c.earnMonthlyTitle}</h3>
                                        </div>
                                        <span className="border border-[#a6df7a]/30 bg-[#a6df7a]/10 text-[#a6df7a] px-2 py-0.5 text-[10px] font-bold">
                                            {c.earnMonthlyReward}
                                        </span>
                                    </div>
                                    <p className="text-xs text-white/60 leading-relaxed">{c.earnMonthlyDesc}</p>
                                </div>
                            </div>

                            {/* Method 3: Pro Subscription */}
                            <div className="border border-white/10 bg-white/5 p-4 flex flex-col justify-between hover:border-white/20 transition-colors">
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 text-[#a6df7a]">
                                            <Icon icon="pixelarticons:crown" className="text-xl" />
                                            <h3 className="text-base font-bold text-white">{c.earnProTitle}</h3>
                                        </div>
                                        <span className="border border-purple-400/30 bg-purple-400/10 text-purple-300 px-2 py-0.5 text-[10px] font-bold">
                                            {c.earnProReward}
                                        </span>
                                    </div>
                                    <p className="text-xs text-white/60 leading-relaxed">{c.earnProDesc}</p>
                                </div>
                                <div className="pt-3">
                                    <Link
                                        to="/pro"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 bg-white/5 hover:bg-white/10 text-white/80 text-xs transition-colors cursor-pointer"
                                    >
                                        <span>{c.earnProBtn}</span>
                                        <Icon icon="pixelarticons:arrow-right" />
                                    </Link>
                                </div>
                            </div>

                            {/* Method 4: Bug Report */}
                            <div className="border border-white/10 bg-white/5 p-4 flex flex-col justify-between hover:border-white/20 transition-colors">
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 text-[#a6df7a]">
                                            <Icon icon="pixelarticons:bug" className="text-xl" />
                                            <h3 className="text-base font-bold text-white">{c.earnBugTitle}</h3>
                                        </div>
                                        <span className="border border-[#a6df7a]/30 bg-[#a6df7a]/10 text-[#a6df7a] px-2 py-0.5 text-[10px] font-bold">
                                            {c.earnBugReward}
                                        </span>
                                    </div>
                                    <p className="text-xs text-white/60 leading-relaxed">{c.earnBugDesc}</p>
                                </div>
                                <div className="pt-3">
                                    <a
                                        href="mailto:support@entropydrop.com?subject=EntropyDrop%20Bug%20Report"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 bg-white/5 hover:bg-white/10 text-white/80 text-xs transition-colors cursor-pointer"
                                    >
                                        <Icon icon="pixelarticons:mail" className="text-xs" />
                                        <span>{c.earnBugBtn}</span>
                                    </a>
                                </div>
                            </div>

                            {/* Method 5: Feedback & Suggestions */}
                            <div className="border border-white/10 bg-white/5 p-4 flex flex-col justify-between hover:border-white/20 transition-colors">
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 text-[#a6df7a]">
                                            <Icon icon="pixelarticons:message-text" className="text-xl" />
                                            <h3 className="text-base font-bold text-white">{c.earnFeedbackTitle}</h3>
                                        </div>
                                        <span className="border border-[#a6df7a]/30 bg-[#a6df7a]/10 text-[#a6df7a] px-2 py-0.5 text-[10px] font-bold">
                                            {c.earnFeedbackReward}
                                        </span>
                                    </div>
                                    <p className="text-xs text-white/60 leading-relaxed">{c.earnFeedbackDesc}</p>
                                </div>
                                <div className="pt-3 flex items-center gap-2 flex-wrap">
                                    <a
                                        href="mailto:support@entropydrop.com?subject=EntropyDrop%20Feedback%20Suggestion"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 bg-white/5 hover:bg-white/10 text-white/80 text-xs transition-colors cursor-pointer"
                                    >
                                        <Icon icon="pixelarticons:mail" className="text-xs" />
                                        <span>{c.earnFeedbackBtn}</span>
                                    </a>
                                    <a
                                        href="https://discord.gg/zxd8RjUyYt"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#5865F2]/40 bg-[#5865F2]/10 hover:bg-[#5865F2]/20 text-[#7983f5] hover:text-[#9ba2ff] text-xs transition-colors cursor-pointer"
                                    >
                                        <Icon icon="ic:baseline-discord" className="text-sm" />
                                        <span>{c.earnFeedbackDiscordBtn}</span>
                                    </a>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <Footer current={current} />
        </PageContainer>
    )
}
