import { track } from '../utils/analytics'
import { useAnalyticsExposure } from '../hooks/useAnalyticsExposure'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { useCheckoutReturn, useCheckoutStart } from '../hooks/useCheckout'
import { CheckoutNotice, PaymentNotice } from '../components/CheckoutNotice'
import { CREDIT_PACKS, CREDIT_RATE } from '../constants/products'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { GenerationSignIn } from './GenerationSignIn'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { getIntlLocale, type LangData } from '../constants/lang'
import { DISCORD_INVITE_URL } from '../constants/community'
import { apiFetch, apiResponseJson } from '../utils/api'
import { getProUpsellText } from '../utils/proSavings'
import { SEO } from '../components/SEO'
import { NotificationActionLink } from '../components/NotificationActionLink'

type CreditPackDollars = (typeof CREDIT_PACKS)[number]
const DEFAULT_PACK_AMOUNT: CreditPackDollars = CREDIT_PACKS[0]
const BETA_SIGNUP_LINK = 'inline-flex max-w-full items-center gap-1.5 border px-3 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white pointer-coarse:min-h-11'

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

export function CreditsPage({ current }: CreditsPageProps) {
    const authSession = useAuthSession()
    const { user, setUser } = useCurrentUser()
    const payment = usePaymentStatus()
    const { isPaymentUnderMaintenance } = payment
    const historyRequests = useLatestRequest()
    const [searchParams] = useSearchParams()
    const tabFromUrl = searchParams.get('tab')
    const activeTab = tabFromUrl === 'topup' || tabFromUrl === 'earn' ? tabFromUrl : 'history'
    const heading = useRef<HTMLHeadingElement>(null)
    const historyHeader = useRef<HTMLDivElement>(null)

    const [items, setItems] = useState<CreditLogEntry[]>([])
    const [page, setPage] = useState(1)
    const [total, setTotal] = useState(0)
    const [pageSize] = useState(15)
    const [isLoading, setIsLoading] = useState(true)
    const [historyFailed, setHistoryFailed] = useState(false)
    const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')

    const [selectedPack, setSelectedPack] = useState<CreditPackDollars>(DEFAULT_PACK_AMOUNT)
    const c = current.credits

    const tabs = [
        { key: 'history', label: c.tabHistory, icon: 'pixelarticons:bulletlist' },
        { key: 'topup', label: c.tabTopUp, icon: 'pixelarticons:shopping-cart' },
        { key: 'earn', label: c.tabEarn, icon: 'pixelarticons:lightbulb' },
    ] as const

    // PageContainer scrolls independently of the window, including on footer navigation.
    const scrollToHeading = () => {
        heading.current?.scrollIntoView?.({ block: 'nearest' })
    }
    useEffect(scrollToHeading, [activeTab])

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
    }, [authSession])

    useEffect(() => {
        if (!authSession || activeTab !== 'history') return
        void fetchHistory(page)
        return () => historyRequests.cancel()
    }, [activeTab, authSession, page, fetchHistory, historyRequests])

    const checkout = useCheckoutReturn('credits', authSession, result => {
        setUser(previous => previous ? { ...previous, credits: result.new_balance } : previous)
        setSelectedPack(DEFAULT_PACK_AMOUNT)
        if (page === 1 && activeTab === 'history') void fetchHistory(1)
        else setPage(1)
    })
    const start = useCheckoutStart('credits', authSession, activeTab === 'topup' && payment.isPaymentEnabled && !checkout.blocked)
    const isProcessing = start.busy || checkout.blocked
    const handlePay = () => {
        if (!authSession || isProcessing || isPaymentUnderMaintenance) return
        checkout.dismiss()
        return start.begin({ amount: selectedPack })
    }

    const packs = useRef<HTMLFieldSetElement>(null)
    useAnalyticsExposure(activeTab === 'topup' ? 'credits' : undefined, () => track('pricing_view', { product: 'credits' }), packs)

    const currentBalance = user?.credits ?? '—'
    const proPlan = user?.is_pro ? current.pro.perks[user.pro_level === 'pro-max' ? 'pro_max' : 'pro_plus'] : null
    const showFreeReward = !authSession || (user && !user.is_pro)

    const sectionLink = (tab: typeof tabs[number]['key']) => {
        const params = new URLSearchParams(searchParams)
        if (tab !== activeTab) params.set('tab', tab)
        return {
            to: `/credits?${params}`,
            // Keep one history entry for an unfinished return so Back cannot replay it.
            replace: checkout.blocked || undefined,
            onClick: tab === activeTab ? scrollToHeading : undefined,
        }
    }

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
        space_entity_hosting: c.actionSpaceHosting,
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
    const goToPage = (next: number) => {
        setPage(next)
        historyHeader.current?.scrollIntoView?.({ block: 'nearest' })
    }

    return (
        <PageContainer
            bg="bg-black/60 backdrop-blur-xl"
            animate="animate-in fade-in slide-in-from-bottom-4 duration-500"
            gap="gap-2.5"
            className={`${current.fontClass || 'font-pixel-hans'} font-pixel-hans`}
        >
            <SEO title={c.pageTitle} description={c.pageDesc} />

            {/* Top Balance Bar */}
            <div className="flex shrink-0 flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mt-1">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex items-center gap-2.5 text-[#a6df7a]">
                        <Icon icon="pixelarticons:zap" className="text-2xl sm:text-3xl animate-pulse" />
                        <h1 ref={heading} className="text-xl sm:text-2xl font-bold">{c.pageTitle}</h1>
                    </div>
                    <p className="text-white/60 text-xs sm:text-sm max-w-xl">{c.pageDesc}</p>
                </div>

                {authSession && (
                    <div className="grid grid-cols-[2fr_3fr] items-stretch gap-2 lg:w-1/2 lg:max-w-xl lg:shrink-0 [overflow-wrap:anywhere]">
                        <div className="flex flex-col justify-center gap-1 border border-[#a6df7a]/25 bg-[#a6df7a]/5 p-2.5 sm:p-3">
                            <span className="text-[11px] text-white/70">{c.balanceLabel}</span>
                            <span className="flex items-center gap-1 text-xl font-bold tabular-nums text-[#a6df7a] sm:text-3xl">
                                <Icon icon="pixelarticons:zap" className="shrink-0 text-base sm:text-2xl" aria-hidden="true" />
                                {currentBalance}
                            </span>
                        </div>
                        {user && proPlan && (
                            <div className="flex flex-col justify-center gap-1 border border-white/10 bg-white/5 p-2.5 sm:p-3">
                                <span className="text-[11px] text-white/70">{proPlan.title}</span>
                                <strong className="text-sm sm:text-lg text-white tabular-nums">{proPlan.totalCreditsValue}</strong>
                                <span className="text-[11px] text-white/70">{proPlan.totalCreditsLabel}</span>
                                {(user.pro_credit_grants_remaining ?? 0) > 0 && user.pro_credit_next_grant_at && (
                                    <span className="text-[11px] text-[#a6df7a]">
                                        {c.nextProGrantNotice
                                            .replace('{date}', new Date(user.pro_credit_next_grant_at).toLocaleDateString(getIntlLocale(current.lang)))
                                            .replace('{remaining}', String(user.pro_credit_grants_remaining))}
                                    </span>
                                )}
                            </div>
                        )}
                        {user && !user.is_pro && <div className="flex flex-col justify-center border border-white/10 bg-white/5 p-2.5 sm:p-3">
                            <span className="text-[11px] text-white/70 flex items-center gap-1.5">
                                <Icon icon="pixelarticons:calendar-month" className="shrink-0 text-xs text-[#a6df7a]" aria-hidden="true" />
                                {c.nextMonthlyRewardLabel}
                            </span>
                            <span className="text-sm sm:text-lg font-bold text-white tabular-nums mt-1">
                                {(user.next_monthly_login_days ?? 0) > 0
                                    ? c.nextMonthlyRewardDays.replace('{days}', String(user.next_monthly_login_days))
                                    : c.nextMonthlyRewardReady}
                            </span>
                            {user.next_monthly_login_at && (user.next_monthly_login_days ?? 0) > 0 && (
                                <span className="text-[11px] text-white/60 mt-0.5">
                                    {c.nextMonthlyRewardDate.replace(
                                        '{date}',
                                        new Date(user.next_monthly_login_at).toLocaleDateString(getIntlLocale(current.lang)),
                                    )}
                                </span>
                            )}
                        </div>}
                    </div>
                )}
            </div>

            <CheckoutNotice current={current} checkout={checkout} error={start.error} product="credits" />
            <nav aria-label={c.pageTitle} className="mt-1 grid shrink-0 grid-cols-3 gap-1 sm:flex sm:gap-2">
                {tabs.map(tab => (
                    <Link
                        key={tab.key}
                        {...sectionLink(tab.key)}
                        aria-current={activeTab === tab.key ? 'page' : undefined}
                        className="flex min-h-11 items-center justify-center gap-1.5 border border-white/10 border-b-2 bg-white/5 px-1 py-2 text-center text-xs font-bold text-white/70 no-underline transition-colors [overflow-wrap:anywhere] hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#a6df7a] aria-[current=page]:border-b-[#a6df7a] aria-[current=page]:bg-[#a6df7a]/15 aria-[current=page]:text-[#a6df7a] sm:px-4 sm:text-sm"
                    >
                        <Icon icon={tab.icon} aria-hidden="true" className="hidden shrink-0 text-base sm:block" />
                        <span>{tab.label}</span>
                    </Link>
                ))}
            </nav>

            {!authSession && (activeTab !== 'earn' || checkout.blocked) && (
                <div className="flex shrink-0 flex-col items-center justify-center gap-3 border border-white/10 bg-white/5 p-4 text-sm text-white/80">
                    <p className="m-0">{current.common.authRequired}</p>
                    <GenerationSignIn current={current} />
                </div>
            )}

            {activeTab === 'topup' && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        void handlePay()
                    }}
                    aria-labelledby="buy-credits-heading"
                    className="shrink-0 border border-white/10 bg-white/5 p-4 flex flex-col gap-3.5 [overflow-wrap:anywhere]"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <Icon icon="pixelarticons:shopping-cart" className="text-base text-[#a6df7a]" aria-hidden="true" />
                            <h2 id="buy-credits-heading" className="m-0 text-sm font-bold text-white">
                                {c.topUpTitle}
                            </h2>
                        </div>
                        <div className="text-[11px] text-white/65 flex flex-wrap items-center gap-1">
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

                    {/* Fixed Credit Packs */}
                    <div className="flex flex-col lg:flex-row lg:items-start gap-3 lg:gap-6">
                        <fieldset ref={packs} disabled={isProcessing} className="m-0 p-0 border-0 min-w-0 flex-1">
                            <legend className="sr-only">{c.customAmountLegend}</legend>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {CREDIT_PACKS.map((d) => {
                                    const active = selectedPack === d
                                    const inputId = `credit-pack-${d}`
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
                                                    track('credits_pack_select', { pack: d })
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
                                disabled={!authSession || isProcessing || isPaymentUnderMaintenance}
                                className={`w-full flex items-center justify-center gap-1.5 min-h-[54px] border px-4 font-bold text-xs tabular-nums [overflow-wrap:anywhere] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${
                                    isPaymentUnderMaintenance
                                        ? 'border-white/10 bg-white/5 text-white/30 cursor-not-allowed'
                                        : 'border-[#a6df7a]/50 bg-[#a6df7a]/15 hover:bg-[#a6df7a]/25 disabled:opacity-40 disabled:pointer-events-none text-[#a6df7a] cursor-pointer hover:shadow-[0_0_12px_rgba(166,223,122,0.15)]'
                                }`}
                            >
                                {!authSession ? (
                                    <span>{current.common.authRequired}</span>
                                ) : checkout.blocked && checkout.state.phase !== 'confirming' ? (
                                    <span>{current.checkout.hold}</span>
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
                            {authSession && payment.isPaymentEnabled && !isProcessing && (
                                <span className="self-end text-xs text-white/70">Stripe Checkout</span>
                            )}
                        </div>
                    </div>

                    {/* Simple 1-line Pro Membership Guide */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border border-[#a6df7a]/30 bg-[#a6df7a]/[0.07] px-3 py-2.5">
                        <p className="m-0 text-xs leading-relaxed text-white/85 flex items-center gap-2">
                            <Icon icon="pixelarticons:crown" className="text-base text-[#a6df7a] shrink-0" aria-hidden="true" />
                            <span>{getProUpsellText(current)}</span>
                        </p>
                        <Link
                            to="/pro"
                            className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#a6df7a] hover:bg-[#b8eb91] text-black font-bold text-xs no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                        >
                            <span>{user?.is_pro && payment.isPaymentEnabled ? c.proUpsell.ctaActive : c.proUpsell.ctaFree}</span>
                            <Icon icon="pixelarticons:arrow-right" className="text-sm shrink-0" aria-hidden="true" />
                        </Link>
                    </div>

                    {payment.isPaymentEnabled && payment.digitalTax && (
                        <p className="m-0 pt-2.5 border-t border-white/10 text-xs leading-relaxed text-white/80">
                            {payment.digitalTax === 'inclusive' ? current.checkout.priceIncludesTax : current.checkout.taxAtCheckout}
                        </p>
                    )}
                </form>
            )}

            {activeTab === 'history' && authSession && (
                <section aria-label={c.logsTitle} className="shrink-0 border border-white/10 bg-white/5 [overflow-wrap:anywhere]">
                    <div ref={historyHeader} className="flex flex-col md:flex-row md:items-center justify-between gap-2 p-3 border-b border-white/10 bg-white/5">
                        <div className="flex items-center gap-2">
                            <Icon icon="pixelarticons:bulletlist" className="text-base text-white/60" />
                            <h2 className="text-sm font-bold text-white/90">{c.logsTitle}</h2>
                            {!isLoading && !historyFailed && <span className="text-xs text-white/60">{c.totalLogs.replace('{total}', String(total))}</span>}
                        </div>

                        <div className="grid grid-cols-3 gap-1 sm:flex">
                            {(['all', 'income', 'expense'] as const).map((f) => (
                                <button
                                    key={f}
                                    type="button"
                                    aria-pressed={filter === f}
                                    onClick={() => { setFilter(f); setPage(1) }}
                                    className={`min-h-10 px-1 sm:px-3 py-1 text-xs font-bold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#a6df7a] ${
                                        filter === f
                                            ? 'border-[#a6df7a] bg-[#a6df7a]/15 text-[#a6df7a]'
                                            : 'border-white/10 bg-transparent text-white/65 hover:text-white'
                                    }`}
                                >
                                    {f === 'all' ? c.filterAll : f === 'income' ? c.filterIncome : c.filterExpense}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="hidden md:grid grid-cols-12 gap-3 p-3 border-b border-white/10 bg-white/5 text-xs text-white/60">
                        <span className="col-span-3">{c.tableTime}</span>
                        <span className="col-span-3">{c.tableType}</span>
                        <span className="col-span-4">{c.tableSource}</span>
                        <span className="col-span-2 text-right">{c.tableAmount}</span>
                    </div>

                    {isLoading ? (
                        <div role="status" className="flex flex-col justify-center items-center gap-3 min-h-48">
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
                        <div role="status" className="flex flex-col justify-center items-center gap-3 min-h-48 text-white/60">
                            <Icon icon="pixelarticons:info-box" className="text-3xl" />
                            <span className="text-xs tracking-widest uppercase">{c.empty}</span>
                        </div>
                    ) : (
                        <ul className="divide-y divide-white/10">
                            {items.map(log => {
                                const styles = getActionStyles(log.amount)
                                const localDateStr = new Date(log.timestamp).toLocaleString(getIntlLocale(current.lang))
                                return (
                                    <li
                                        key={log.id}
                                        className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 p-3 hover:bg-white/5 transition-colors items-center group md:grid-cols-12"
                                    >
                                        <div className="col-span-2 row-start-3 flex min-w-0 items-center gap-x-3 md:col-span-3 md:row-auto md:flex-col md:items-start">
                                            <time dateTime={log.timestamp} className="shrink-0 text-[11px] text-white/60 tabular-nums">
                                                {localDateStr}
                                            </time>
                                            <span className="max-w-full text-[10px] text-white/50 tabular-nums truncate">
                                                {log.id}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 min-w-0 md:col-span-3">
                                            <div className={`shrink-0 p-1 border ${styles.bg} ${styles.color} ${styles.border}`}>
                                                <Icon icon={styles.icon} className="text-xs" aria-hidden="true" />
                                            </div>
                                            <span className={`text-xs ${styles.color}`}>
                                                {formatActionName(log.action)}
                                            </span>
                                        </div>
                                        <div className="col-span-2 row-start-2 flex flex-col min-w-0 md:col-span-4 md:row-auto">
                                            <span className="text-xs text-white/80 group-hover:text-white transition-colors">
                                                {log.source || '-'}
                                            </span>
                                            {log.action === 'system_gift' && (
                                                <NotificationActionLink url={log.actionUrl} current={current} />
                                            )}
                                        </div>
                                        <span
                                            className={`col-start-2 row-start-1 text-sm text-right font-bold tabular-nums md:col-span-2 md:row-auto ${styles.color}`}
                                        >
                                            {log.amount > 0 ? `+${log.amount}` : log.amount}
                                        </span>
                                    </li>
                                )
                            })}
                        </ul>
                    )}

                    {!isLoading && !historyFailed && totalPages > 1 && (
                        <div className="p-2 flex justify-between items-center gap-2 text-xs text-center text-white/70 border-t border-white/10">
                            <button
                                type="button"
                                disabled={page === 1}
                                onClick={() => goToPage(page - 1)}
                                className="min-h-10 px-2 py-1 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white transition-colors flex items-center gap-1.5"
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
                                onClick={() => goToPage(page + 1)}
                                className="min-h-10 px-2 py-1 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white transition-colors flex items-center gap-1.5"
                            >
                                <span>{c.nextPage}</span>
                                <Icon icon="pixelarticons:chevron-right" />
                            </button>
                        </div>
                    )}
                </section>
            )}

            {activeTab === 'earn' && (
                <div className="shrink-0 space-y-3">
                    <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                        <Icon icon="pixelarticons:lightbulb" className="text-lg text-[#a6df7a]" />
                        <h2 className="m-0 text-sm font-bold text-white/80">{c.tabEarn}</h2>
                        <span className="text-xs text-white/40 hidden sm:inline">— {c.earnSubtitle}</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {showFreeReward && (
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
                        )}

                        {/* Pro membership */}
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

                        <article className="flex min-w-0 flex-col gap-2 border border-white/10 bg-white/5 p-4 transition-colors hover:border-white/20 [overflow-wrap:anywhere]">
                            <header className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="flex items-center gap-2 text-base font-bold text-white">
                                    <Icon icon="pixelarticons:device-phone" className="shrink-0 text-xl text-[#a6df7a]" aria-hidden="true" />
                                    {c.earnAndroidBetaTitle}
                                </h3>
                                <span className="border border-[#a6df7a]/30 bg-[#a6df7a]/10 px-2 py-0.5 text-[10px] font-bold text-[#a6df7a]">
                                    {c.earnAndroidBetaReward}
                                </span>
                            </header>
                            <p className="text-xs leading-relaxed text-white/60">{c.earnAndroidBetaDesc}</p>
                            <footer className="mt-auto flex flex-wrap gap-2 pt-1">
                                <a
                                    href={DISCORD_INVITE_URL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`${c.earnAndroidBetaBtn} (${current.user.notifications.opensInNewTab})`}
                                    className={`${BETA_SIGNUP_LINK} border-[#5865F2]/50 bg-[#5865F2]/10 text-[#b5bbff] hover:bg-[#5865F2]/20`}
                                >
                                    {c.earnAndroidBetaBtn}
                                    <Icon icon="pixelarticons:external-link" className="shrink-0 text-sm" aria-hidden="true" />
                                </a>
                                <a
                                    href={`mailto:${current.home.footer.contact.emailAddress}?subject=${encodeURIComponent(c.earnAndroidBetaEmailSubject)}`}
                                    className={`${BETA_SIGNUP_LINK} border-white/15 bg-white/5 text-white/80 hover:bg-white/10`}
                                >
                                    <Icon icon="pixelarticons:mail" className="shrink-0 text-sm" aria-hidden="true" />
                                    {c.earnAndroidBetaEmailBtn}
                                </a>
                            </footer>
                        </article>

                        {/* Bug report */}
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

                        {/* Feedback & suggestions */}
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
                </div>
            )}

            <Footer current={current} topUpLink={sectionLink('topup')} />
        </PageContainer>
    )
}
