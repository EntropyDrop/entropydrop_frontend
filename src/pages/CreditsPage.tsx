import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { useCheckoutReturn, useCheckoutStart } from '../hooks/useCheckout'
import { CheckoutNotice, PaymentNotice } from '../components/CheckoutNotice'
import { CreditUsageExample } from '../components/CreditUsageExample'
import { GENERATION_PACKS, CREDIT_RATE } from '../constants/products'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { getIntlLocale, type LangData } from '../constants/lang'
import { DISCORD_INVITE_URL } from '../constants/community'
import { motion, AnimatePresence } from 'framer-motion'
import { apiFetch, apiResponseJson } from '../utils/api'
import { SEO } from '../components/SEO'
import { NotificationActionLink } from '../components/NotificationActionLink'

type GenerationPackDollars = (typeof GENERATION_PACKS)[number]
const DEFAULT_PACK_AMOUNT: GenerationPackDollars = GENERATION_PACKS[0]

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
    const payment = usePaymentStatus()
    const { isPaymentUnderMaintenance } = payment
    const historyRequests = useLatestRequest()
    const [searchParams, setSearchParams] = useSearchParams()

    const tabFromUrl = searchParams.get('tab')
    const initialTab: TabType = tabFromUrl === 'earn' ? 'earn' : 'history'
    const [activeTab, setActiveTab] = useState<TabType>(initialTab)

    const [items, setItems] = useState<CreditLogEntry[]>([])
    const [page, setPage] = useState(1)
    const [total, setTotal] = useState(0)
    const [pageSize] = useState(15)
    const [isLoading, setIsLoading] = useState(true)
    const [historyFailed, setHistoryFailed] = useState(false)
    const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')

    const [selectedPack, setSelectedPack] = useState<GenerationPackDollars>(DEFAULT_PACK_AMOUNT)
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
            const request = historyRequests.begin()
            setIsLoading(true)
            setHistoryFailed(false)
            try {
                const res = await apiFetch(`/api/users/me/credits/history?page=${p}&page_size=${pageSize}&direction=${filter}`, {
                    auth: 'required', signal: request.signal, skipGlobalError: true,
                })
                if (!res.ok) throw new Error('No credit history')
                const data = await apiResponseJson(res)
                if (!request.isCurrent()) return
                setItems(data.items || [])
                setTotal(data.total || 0)
            } catch {
                if (request.isCurrent()) setHistoryFailed(true)
            } finally {
                if (request.isCurrent()) setIsLoading(false)
            }
        },
        [page, pageSize, filter, historyRequests],
    )

    useEffect(() => {
        setItems([])
        setTotal(0)
        setPage(1)
        return () => historyRequests.cancel()
    }, [authSession, historyRequests])

    useEffect(() => {
        if (!authSession) return
        void fetchHistory(page)
    }, [authSession, page, fetchHistory])

    const checkout = useCheckoutReturn('credits', authSession, result => {
        setUser(previous => previous ? { ...previous, credits: result.new_balance } : previous)
        setSelectedPack(DEFAULT_PACK_AMOUNT)
        if (page === 1) void fetchHistory(1)
        else setPage(1)
    })
    const start = useCheckoutStart('credits', authSession, payment.isPaymentEnabled && !checkout.blocked)
    const isProcessing = start.busy || checkout.blocked
    const handlePay = () => {
        if (isProcessing || isPaymentUnderMaintenance) return
        checkout.dismiss()
        return start.begin({ amount: selectedPack })
    }

    const currentBalance = user?.credits ?? '—'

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

            <CheckoutNotice current={current} checkout={checkout} error={start.error} product="credits" />
            {/* Tabs Navigation */}
            <div className="flex flex-wrap items-center gap-2 mt-1 pb-1.5 border-b border-white/10">
                <button
                    type="button"
                    aria-pressed={activeTab === 'history'}
                    onClick={() => handleTabChange('history')}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                        activeTab === 'history'
                            ? 'border-[#a6df7a] bg-[#a6df7a]/15 text-[#a6df7a] shadow-[0_0_12px_rgba(166,223,122,0.15)]'
                            : 'border-white/10 bg-white/5 text-white/50 hover:border-white/25 hover:text-white/80'
                    }`}
                >
                    <Icon icon="pixelarticons:bulletlist" className="text-base" />
                    <span>{c.tabHistory}</span>
                    {authSession && total > 0 && <span className="text-[10px] text-white/40">({total})</span>}
                </button>

                <button
                    type="button"
                    aria-pressed={activeTab === 'earn'}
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
                                    <Icon icon="pixelarticons:shopping-cart" className="text-base text-[#a6df7a]" aria-hidden="true" />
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

                            <PaymentNotice current={current} payment={payment} message={c.paymentUnderMaintenance} />
                            <p className="m-0 flex items-start gap-2 text-xs leading-relaxed text-white/85">
                                <Icon icon="pixelarticons:lock" className="mt-0.5 shrink-0 text-[#a6df7a]" aria-hidden="true" />
                                {c.privateGenerationNotice}
                            </p>
                            <CreditUsageExample current={current} credits={selectedPack * CREDIT_RATE} />

                            {/* Fixed AI Generation Pack Choice Cards + Pay Action */}
                            <div className="flex flex-col lg:flex-row lg:items-start gap-3 lg:gap-6">
                                <fieldset disabled={isProcessing} className="m-0 p-0 border-0 min-w-0 flex-1">
                                    <legend className="sr-only">{c.customAmountLegend}</legend>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        {GENERATION_PACKS.map((d) => {
                                            const active = selectedPack === d
                                            const inputId = `ai-generation-pack-${d}`
                                            return (
                                                <label
                                                    key={d}
                                                    htmlFor={inputId}
                                                    className={`relative min-w-0 flex flex-col items-center justify-center min-h-[54px] px-2 py-2 transition-colors cursor-pointer border [overflow-wrap:anywhere] text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#a6df7a] ${
                                                        active
                                                            ? 'border-[#a6df7a] bg-[#a6df7a]/12 text-[#a6df7a] shadow-[0_0_12px_rgba(166,223,122,0.12)]'
                                                            : 'border-white/15 bg-black/25 text-white/55 hover:border-white/30 hover:text-white/85'
                                                    }`}
                                                >
                                                    <input
                                                        id={inputId}
                                                        type="radio"
                                                        name="credit_package"
                                                        value={String(d)}
                                                        checked={active}
                                                        onChange={() => {
                                                            checkout.dismiss()
                                                            setSelectedPack(d)
                                                        }}
                                                        className="sr-only"
                                                    />
                                                    <span className="text-sm font-bold leading-none tabular-nums">
                                                        ${d} USD
                                                    </span>
                                                    <span className="text-[10px] mt-1 opacity-75 tabular-nums">
                                                        {c.creditsFor.replace('{credits}', String(d * CREDIT_RATE))}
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
                                    </div>
                                </fieldset>

                                {/* Primary Checkout Action */}
                                <div className="w-full lg:w-[240px] flex flex-col gap-1 items-stretch lg:items-end shrink-0">
                                    <button
                                        type="submit"
                                        disabled={isProcessing || isPaymentUnderMaintenance}
                                        className={`w-full flex items-center justify-center gap-1.5 min-h-[54px] border px-4 font-bold text-xs tabular-nums [overflow-wrap:anywhere] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${
                                            isPaymentUnderMaintenance
                                                ? 'border-white/10 bg-white/5 text-white/30 cursor-not-allowed'
                                                : 'border-[#a6df7a]/50 bg-[#a6df7a]/15 hover:bg-[#a6df7a]/25 disabled:opacity-40 disabled:pointer-events-none text-[#a6df7a] cursor-pointer hover:shadow-[0_0_12px_rgba(166,223,122,0.15)]'
                                        }`}
                                    >
                                        {checkout.blocked && checkout.state.phase !== 'confirming' ? (
                                            <span>{checkout.state.phase === 'login' ? current.common.authRequired : current.checkout.hold}</span>
                                        ) : isProcessing ? (
                                            <>
                                                <Icon icon="pixelarticons:reload" className="animate-spin text-sm" aria-hidden="true" />
                                                <span>{c.waitingPayment}</span>
                                            </>
                                        ) : isPaymentUnderMaintenance ? (
                                            <>
                                                <Icon icon="pixelarticons:lock" className="text-sm" aria-hidden="true" />
                                                <span>{payment.status === 'checking' ? current.checkout.checking : current.common.paymentUnderMaintenanceBtn}</span>
                                            </>
                                        ) : (
                                            <>
                                                <Icon icon="pixelarticons:check" className="text-sm" aria-hidden="true" />
                                                <span>
                                                    {`${c.stripeButton} · $${selectedPack}.00 USD`}
                                                </span>
                                            </>
                                        )}
                                    </button>
                                    {payment.isPaymentEnabled && !isProcessing && (
                                        <span className="self-end text-xs text-white/70">Stripe Checkout</span>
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
                                    <span>{user?.is_pro && payment.isPaymentEnabled ? c.proUpsell.ctaActive : c.proUpsell.ctaFree}</span>
                                    <Icon icon="pixelarticons:arrow-right" className="text-sm shrink-0" aria-hidden="true" />
                                </Link>
                            </div>

                            <p className="m-0 pt-2.5 border-t border-white/10 text-xs leading-relaxed text-white/80">
                                {c.purchasePolicyNotice} {current.checkout.licenseLimits}{' '}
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
                        {!authSession ? (
                            <p role="status" className="border border-white/10 bg-white/5 p-4 text-sm text-white/80">
                                {c.logsTitle} · {current.common.authRequired}
                            </p>
                        ) : (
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
                                                aria-pressed={filter === f}
                                                onClick={() => { setFilter(f); setPage(1) }}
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
                                ) : historyFailed ? (
                                    <div role="alert" className="flex items-center justify-center gap-3 py-10 text-amber-200 text-sm">
                                        {current.common.requestFailed}
                                        <button type="button" className="underline cursor-pointer" onClick={() => void fetchHistory()}>{current.figurePrint.retry}</button>
                                    </div>
                                ) : items.length === 0 ? (
                                    <div className="flex-1 flex flex-col justify-center items-center gap-3 min-h-[300px] text-white/35">
                                        <Icon icon="pixelarticons:info-box" className="text-3xl" />
                                        <span className="text-xs tracking-widest uppercase">{c.empty}</span>
                                    </div>
                                ) : (
                                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                                        {items.map((log, i) => {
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
                        )}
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
                            <h2 className="m-0 text-sm font-bold text-white/80">{c.tabEarn}</h2>
                            <span className="text-xs text-white/40 hidden sm:inline">— {c.earnSubtitle}</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {/* Method 1: Monthly Login */}
                            <div className="border border-white/10 bg-white/5 p-4 flex flex-col justify-between hover:border-white/20 transition-colors">
                                <div className="space-y-2">
                                    <div className="flex flex-wrap gap-2 items-center justify-between">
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
                                    <div className="flex flex-wrap gap-2 items-center justify-between">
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
                                    <div className="flex flex-wrap gap-2 items-center justify-between">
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
                                    <div className="flex flex-wrap gap-2 items-center justify-between">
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
                                        href={DISCORD_INVITE_URL}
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
