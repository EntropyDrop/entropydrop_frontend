import { useCurrentUser } from '../hooks/useCurrentUser'
import { isTrustedStripeUrl } from '../hooks/useOrderPayment'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { Icon } from '@iconify/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { getIntlLocale, type LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'
import { activateSubscriptionWithRetry } from '../utils/subscription'
import { SEO } from '../components/SEO'

interface ProPageProps {
    current: LangData
}

type DurationDays = 31 | 93 | 372

interface UpgradeQuote {
    eligible: boolean
    fallback_to_new_pass?: boolean
    remaining_days?: number
    amount_cents?: number
    amount_usd?: number
    immediate_bonus_credits?: number
    future_cycles?: number
    expires_at?: string
    reason?: string
}

// directCreditsPrice = value of total Pro bonus credits bought directly at $1.00 USD = 10 Credits
// (Pro-Plus: 90/cycle -> $9/$27/$108; Pro-Max: 280/cycle -> $28/$84/$336)
const PASS_PRICING: Record<
    'pro_plus' | 'pro_max',
    Record<DurationDays, { price: number; directCreditsPrice: number; cycles: number }>
> = {
    pro_plus: {
        31: { price: 8, directCreditsPrice: 9, cycles: 1 },
        93: { price: 21, directCreditsPrice: 27, cycles: 3 },
        372: { price: 76, directCreditsPrice: 108, cycles: 12 },
    },
    pro_max: {
        31: { price: 20, directCreditsPrice: 28, cycles: 1 },
        93: { price: 54, directCreditsPrice: 84, cycles: 3 },
        372: { price: 192, directCreditsPrice: 336, cycles: 12 },
    },
}

export function ProPage({ current }: ProPageProps) {
    const navigate = useNavigate()
    const [searchParams, setSearchParams] = useSearchParams()
    const { user: userProfile } = useCurrentUser()
    const { isPaymentUnderMaintenance } = usePaymentStatus()
    const [selectedDurationByTier, setSelectedDurationByTier] = useState<
        Record<'pro_plus' | 'pro_max', DurationDays>
    >({
        pro_plus: 31,
        pro_max: 31,
    })
    const [isProcessing, setIsProcessing] = useState(false)
    const [purchaseSuccess, setPurchaseSuccess] = useState(false)
    const [upgradeQuote, setUpgradeQuote] = useState<UpgradeQuote | null>(null)
    const handledSessionRef = useRef<string | null>(null)

    const isActiveProPlus = Boolean(userProfile?.is_pro && userProfile?.pro_level === 'pro-plus')
    const isActiveProMax = Boolean(userProfile?.is_pro && userProfile?.pro_level === 'pro-max')

    useEffect(() => {
        if (!isActiveProPlus) {
            setUpgradeQuote(null)
            return
        }
        let active = true
        void (async () => {
            try {
                const res = await apiFetch('/api/orders/pro/upgrade-quote', { skipGlobalError: true })
                if (res.ok && active) {
                    const data = (await apiResponseJson(res)) as UpgradeQuote
                    setUpgradeQuote(data)
                }
            } catch {
                if (active) setUpgradeQuote(null)
            }
        })()
        return () => {
            active = false
        }
    }, [isActiveProPlus, userProfile?.pro_expires_at, userProfile?.pro_level])

    useEffect(() => {
        const token = localStorage.getItem('token')
        if (!token) return
        const returningSessionId = searchParams.get('session_id')
        const checkoutCancelled = searchParams.get('checkout_cancelled')
        if (checkoutCancelled === '1') {
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev)
                    next.delete('checkout_cancelled')
                    next.delete('session_id')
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
                const activateRes = await activateSubscriptionWithRetry({
                    sessionId: returningSessionId,
                })
                if (!active) return
                if (activateRes.ok) {
                    window.dispatchEvent(new Event('user-updated'))
                    setPurchaseSuccess(true)
                } else {
                    const err = await apiResponseJson(activateRes)
                    if (err.detail !== 'Subscription checkout was not completed') {
                        alert(err.detail || 'Activation Failed')
                    }
                }
            } catch {
                if (active) alert('Payment Confirmation Failed')
            } finally {
                if (active) {
                    setIsProcessing(false)
                    setSearchParams(
                        (prev) => {
                            const next = new URLSearchParams(prev)
                            next.delete('session_id')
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
    }, [searchParams, setSearchParams])

    const handlePurchaseOrUpgrade = async (
        tierKey: 'pro_plus' | 'pro_max',
        action: 'purchase' | 'upgrade',
    ) => {
        const token = localStorage.getItem('token')
        if (!token) {
            alert(current.common.authRequired)
            return
        }

        if (action === 'upgrade' && upgradeQuote?.eligible) {
            const msg = current.pro.upgradeConfirm
                .replace('{days}', String(upgradeQuote.remaining_days ?? 0))
                .replace('{price}', `$${Number(upgradeQuote.amount_usd ?? 0).toFixed(2)}`)
                .replace('{credits}', String(upgradeQuote.immediate_bonus_credits ?? 0))
            if (!confirm(msg)) return
        }

        setIsProcessing(true)
        try {
            const returnUrl = window.location.origin + '/pro'
            const res = await apiFetch('/api/orders/subscription/create', {
                method: 'POST',
                body: JSON.stringify({
                    tier: tierKey,
                    duration_days: selectedDurationByTier[tierKey],
                    action,
                    return_url: returnUrl,
                }),
            })

            if (!res.ok) {
                const err = await apiResponseJson(res)
                throw new Error(err.detail || 'Failed to create Pro pass checkout')
            }

            const data = await apiResponseJson(res)
            const checkoutUrl = isTrustedStripeUrl(data.checkout_url)
            if (!checkoutUrl) {
                throw new Error('Invalid Stripe checkout URL')
            }
            window.location.assign(checkoutUrl)
        } catch (e) {
            alert(e instanceof Error ? e.message : 'Payment initialization failed')
            setIsProcessing(false)
        }
    }

    const activeExpiryLabel =
        userProfile?.is_pro && userProfile?.pro_expires_at
            ? current.pro.activeUntil.replace(
                  '{date}',
                  new Date(userProfile.pro_expires_at).toLocaleDateString(getIntlLocale(current.lang)),
              )
            : null

    const nextProGrantLabel =
        userProfile?.is_pro &&
        (userProfile.pro_credit_grants_remaining ?? 0) > 0 &&
        userProfile.pro_credit_next_grant_at
            ? current.pro.nextProGrantInfo
                  .replace('{date}', new Date(userProfile.pro_credit_next_grant_at).toLocaleDateString(getIntlLocale(current.lang)))
                  .replace('{remaining}', String(userProfile.pro_credit_grants_remaining))
            : null

    const durationOptions: { days: DurationDays; label: string }[] = [
        { days: 31, label: current.pro.duration1m },
        { days: 93, label: current.pro.duration3m },
        { days: 372, label: current.pro.duration1y },
    ]

    const getPeriodLabel = (days: DurationDays) =>
        days === 31
            ? current.pro.duration1m
            : days === 93
              ? current.pro.duration3m
              : current.pro.duration1y

    const fontClass = current.fontClass || 'font-pixel-hans'

    return (
        <PageContainer className={fontClass}>
            <SEO title={current.nav.pro} description={current.pro.benefits} />

            {/* Header */}
            <div className="flex flex-col gap-2 border-b border-white/10 pb-6">
                <h1 className={`text-2xl sm:text-3xl font-bold ${current.fontClass}`}>
                    {current.pro.title}
                </h1>
            </div>

            {purchaseSuccess && (
                <div className="flex items-center gap-3 p-4 my-4 border border-green-500/30 bg-green-500/10 text-green-300 text-sm animate-in fade-in duration-200">
                    <Icon icon="pixelarticons:check" className="text-xl shrink-0 text-green-400" />
                    <span className={current.fontClass}>{current.pro.successMessage}</span>
                </div>
            )}

            {activeExpiryLabel && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 my-4 border border-white/15 bg-white/5 text-xs text-white/80">
                    <div className="flex items-center gap-2">
                        <Icon icon="pixelarticons:crown" className="text-base text-green-400 shrink-0" />
                        <span className={current.fontClass}>{activeExpiryLabel}</span>
                    </div>
                    {nextProGrantLabel && (
                        <span className={`text-[11px] text-[#a6df7a] ${current.fontClass}`}>
                            {nextProGrantLabel}
                        </span>
                    )}
                </div>
            )}

            {/* Payment Maintenance Notice */}
            {isPaymentUnderMaintenance && (
                <div className="flex items-center gap-3 p-4 my-6 border border-amber-500/30 bg-amber-500/10 text-amber-300 text-sm animate-in fade-in duration-200">
                    <Icon icon="pixelarticons:alert" className="text-xl shrink-0 text-amber-400" />
                    <span className={current.fontClass}>{current.pro.paymentUnderMaintenance}</span>
                </div>
            )}

            {/* Tiers Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-8 mb-4">
                {[
                    {
                        key: 'free' as const,
                        perks: current.pro.perks.free,
                        icon: 'pixelarticons:user',
                        isCurrent: !userProfile?.is_pro,
                        styles: {
                            border: 'border-white/10',
                            bg: 'bg-white/5',
                            activeBorder: 'border-white/40',
                            activeBg: 'bg-white/10',
                            ring: 'ring-white/20',
                            text: 'text-white',
                            icon: 'text-white/70',
                            button: 'bg-white/20 hover:bg-white/30 text-white',
                        },
                    },
                    {
                        key: 'pro_plus' as const,
                        perks: current.pro.perks.pro_plus,
                        icon: 'pixelarticons:crown',
                        isCurrent: isActiveProPlus,
                        styles: {
                            border: 'border-green-500/20',
                            bg: 'bg-green-500/5',
                            activeBorder: 'border-green-500',
                            activeBg: 'bg-green-500/10',
                            ring: 'ring-green-500/50',
                            text: 'text-green-500',
                            icon: 'text-green-500/70',
                            button: 'bg-green-500 hover:bg-green-600 text-black',
                        },
                    },
                    {
                        key: 'pro_max' as const,
                        perks: current.pro.perks.pro_max,
                        icon: 'pixelarticons:crown',
                        isCurrent: isActiveProMax,
                        styles: {
                            border: 'border-purple-500/20',
                            bg: 'bg-purple-500/5',
                            activeBorder: 'border-purple-500',
                            activeBg: 'bg-purple-500/10',
                            ring: 'ring-purple-500/50',
                            text: 'text-purple-500',
                            icon: 'text-purple-500/70',
                            button: 'bg-purple-500 hover:bg-purple-600 text-black',
                        },
                    },
                ].map((tier) => {
                    const isProratedUpgrade = tier.key === 'pro_max' && isActiveProPlus && Boolean(upgradeQuote?.eligible)
                    const isFreeFallbackUpgrade =
                        tier.key === 'pro_max' && isActiveProPlus && Boolean(upgradeQuote?.fallback_to_new_pass)
                    const isLowerTier = tier.key === 'pro_plus' && isActiveProMax

                    const paidTierKey = tier.key === 'free' ? null : tier.key
                    const tierDuration: DurationDays = paidTierKey ? selectedDurationByTier[paidTierKey] : 31
                    const periodLabel = getPeriodLabel(tierDuration)
                    const pricing = paidTierKey ? PASS_PRICING[paidTierKey][tierDuration] : null
                    const savings = pricing ? pricing.directCreditsPrice - pricing.price : 0
                    const savePercent =
                        pricing && pricing.directCreditsPrice > 0 && savings > 0
                            ? Math.floor((savings / pricing.directCreditsPrice) * 100)
                            : 0

                    const displayPrice =
                        tier.key === 'free'
                            ? '$0'
                            : isProratedUpgrade
                              ? `$${Number(upgradeQuote?.amount_usd ?? 0).toFixed(2)}`
                              : `$${(pricing?.price ?? 0).toFixed(2)}`

                    const unitSuffix =
                        tier.key === 'free'
                            ? `USD / ${current.pro.plansData.month}`
                            : isProratedUpgrade
                              ? `USD (${upgradeQuote?.remaining_days ?? 0}d)`
                              : `USD / ${periodLabel}`

                    const actionLabel = isProratedUpgrade
                        ? current.pro.upgrade.replace('{days}', String(upgradeQuote?.remaining_days ?? 0))
                        : tier.isCurrent
                          ? current.pro.extend.replace('{period}', periodLabel)
                          : current.pro.subscribe.replace('{period}', periodLabel)

                    return (
                        <div
                            key={tier.key}
                            className={`relative flex flex-col p-6 border transition-all duration-300 ${
                                tier.isCurrent
                                    ? `${tier.styles.activeBorder} ${tier.styles.activeBg} ring-1 ${tier.styles.ring}`
                                    : `${tier.styles.border} ${tier.styles.bg} hover:border-white/30`
                            }`}
                        >
                            {tier.isCurrent && (
                                <div
                                    className={`absolute -top-3 right-4 px-2 py-1 flex items-center gap-1 text-black font-bold text-[10px] ${
                                        tier.key === 'free'
                                            ? 'bg-white'
                                            : tier.key === 'pro_plus'
                                              ? 'bg-green-500'
                                              : 'bg-purple-500'
                                    } ${current.fontClass}`}
                                >
                                    <Icon icon="pixelarticons:check-double" />
                                    {current.pro.currentPlan}
                                </div>
                            )}

                            <div className="flex items-center gap-3 mb-6">
                                <div
                                    className={`p-2 border ${
                                        tier.key === 'free'
                                            ? 'bg-white/10 border-white/20'
                                            : tier.key === 'pro_plus'
                                              ? 'bg-green-500/10 border-green-500/20'
                                              : 'bg-purple-500/10 border-purple-500/20'
                                    }`}
                                >
                                    <Icon icon={tier.icon} className={`text-2xl ${tier.styles.text}`} />
                                </div>
                                <h3 className={`text-lg font-bold ${current.fontClass}`}>{tier.perks.title}</h3>
                            </div>

                            <div
                                className={`flex flex-wrap items-baseline gap-1.5 ${
                                    paidTierKey && !isProratedUpgrade ? 'mb-4' : 'mb-6'
                                }`}
                            >
                                <span className={`text-3xl font-bold ${current.fontClass} ${tier.styles.text}`}>
                                    {displayPrice}
                                </span>
                                {!isProratedUpgrade && savings > 0 && pricing && (
                                    <del className={`text-xs text-white/35 ${fontClass}`}>${pricing.directCreditsPrice}</del>
                                )}
                                <span className={`text-white/50 text-xs ${fontClass}`}>
                                    {unitSuffix}
                                </span>
                                {!isProratedUpgrade && savePercent > 0 && (
                                    <span className={`ml-auto px-1.5 py-0.5 text-[10px] font-bold border border-[#a6df7a]/40 bg-[#a6df7a]/15 text-[#a6df7a] ${fontClass}`}>
                                        {current.pro.saveBadge.replace('{percent}', String(savePercent))}
                                    </span>
                                )}
                            </div>

                            {paidTierKey && !isProratedUpgrade && (
                                <div className="grid grid-cols-3 gap-1.5 mb-5">
                                    {durationOptions.map((opt) => {
                                        const active = tierDuration === opt.days
                                        const optPricing = PASS_PRICING[paidTierKey][opt.days]
                                        const optSavings = optPricing.directCreditsPrice - optPricing.price
                                        const optSavePercent =
                                            optPricing.directCreditsPrice > 0 && optSavings > 0
                                                ? Math.floor((optSavings / optPricing.directCreditsPrice) * 100)
                                                : 0
                                        return (
                                            <button
                                                key={opt.days}
                                                type="button"
                                                onClick={() =>
                                                    setSelectedDurationByTier((prev) => ({
                                                        ...prev,
                                                        [paidTierKey]: opt.days,
                                                    }))
                                                }
                                                className={`min-h-[42px] px-1.5 py-1.5 border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                                                    active
                                                        ? paidTierKey === 'pro_plus'
                                                            ? 'border-green-500 bg-green-500/15 text-green-300'
                                                            : 'border-purple-500 bg-purple-500/15 text-purple-300'
                                                        : 'border-white/15 bg-white/[0.03] text-white/55 hover:border-white/30 hover:text-white'
                                                } ${current.fontClass}`}
                                            >
                                                <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                                                {optSavePercent > 0 && (
                                                    <span
                                                        className={`text-[10px] leading-tight whitespace-nowrap ${
                                                            active
                                                                ? paidTierKey === 'pro_plus'
                                                                    ? 'text-green-400'
                                                                    : 'text-purple-300'
                                                                : 'text-[#a6df7a]/80'
                                                        }`}
                                                    >
                                                        {current.pro.saveBadge.replace('{percent}', String(optSavePercent))}
                                                    </span>
                                                )}
                                            </button>
                                        )
                                    })}
                                </div>
                            )}

                            {/* Monthly Credits Yield & Calculation Formula Box */}
                            <div
                                className={`p-3.5 mb-6 border flex flex-col gap-2 ${
                                    tier.key === 'free'
                                        ? 'bg-white/[0.03] border-white/10'
                                        : tier.key === 'pro_plus'
                                          ? 'bg-green-500/[0.08] border-green-500/30 shadow-[0_0_15px_rgba(34,197,94,0.06)]'
                                          : 'bg-purple-500/[0.08] border-purple-500/30 shadow-[0_0_15px_rgba(168,85,247,0.06)]'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className={`flex items-center gap-1.5 text-white/70 text-[11px] ${current.fontClass}`}>
                                        <Icon icon="pixelarticons:coin" className={`text-sm shrink-0 ${tier.styles.text}`} />
                                        <span>{tier.perks.totalCreditsLabel}</span>
                                    </div>
                                    <span
                                        className={`text-xs font-bold px-1.5 py-0.5 border shrink-0 ${current.fontClass} ${
                                            tier.key === 'free'
                                                ? 'bg-white/10 border-white/20 text-white'
                                                : tier.key === 'pro_plus'
                                                  ? 'bg-green-500/20 border-green-500/40 text-green-400'
                                                  : 'bg-purple-500/20 border-purple-500/40 text-purple-300'
                                        }`}
                                    >
                                        {tier.perks.totalCreditsValue}
                                    </span>
                                </div>
                                <div
                                    className={`text-[11px] leading-relaxed text-white/80 pt-2 border-t border-dashed ${current.fontClass} ${
                                        tier.key === 'free'
                                            ? 'border-white/10'
                                            : tier.key === 'pro_plus'
                                              ? 'border-green-500/20'
                                              : 'border-purple-500/20'
                                    }`}
                                >
                                    <div className={`text-white/40 text-[10px] mb-0.5 ${current.fontClass}`}>
                                        {current.pro.formulaPrefix}
                                    </div>
                                    <div className={`break-words select-text ${current.fontClass}`}>
                                        {tier.perks.creditFormula}
                                    </div>
                                </div>
                            </div>

                            <div className="flex-1 flex flex-col gap-4 mb-6">
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:coin" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.quota}
                                    </span>
                                </div>
                                {tier.perks.figureRedeem && (
                                    <div className="flex items-start gap-3">
                                        <Icon icon="pixelarticons:gift" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                        <span className={`text-xs text-white/70 leading-relaxed ${fontClass}`}>
                                            {tier.perks.figureRedeem}
                                        </span>
                                    </div>
                                )}
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:lock" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.private}
                                    </span>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:folder" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.collections}
                                    </span>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:zap" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.priority}
                                    </span>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:briefcase" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.commercial}
                                    </span>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:flag" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.experimental}
                                    </span>
                                </div>
                            </div>

                            {tier.key !== 'free' && (
                                <div className="flex flex-col gap-2 mt-auto">
                                    {isProratedUpgrade && (
                                        <p className={`m-0 text-[11px] leading-relaxed text-purple-200/85 bg-purple-500/10 border border-purple-500/30 p-2 ${current.fontClass}`}>
                                            {current.pro.upgradeSummaryNote
                                                .replace('{days}', String(upgradeQuote?.remaining_days ?? 0))
                                                .replace('{credits}', String(upgradeQuote?.immediate_bonus_credits ?? 0))}
                                        </p>
                                    )}
                                    {isFreeFallbackUpgrade && (
                                        <p className={`m-0 text-[11px] leading-relaxed text-purple-200/85 bg-purple-500/10 border border-purple-500/30 p-2 ${current.fontClass}`}>
                                            {current.pro.upgradeFreeFallbackNote}
                                        </p>
                                    )}
                                    {isLowerTier && (
                                        <p className={`m-0 text-[11px] leading-relaxed text-white/45 ${current.fontClass}`}>
                                            {current.pro.cannotDowngradeNote}
                                        </p>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            void handlePurchaseOrUpgrade(
                                                tier.key as 'pro_plus' | 'pro_max',
                                                isProratedUpgrade ? 'upgrade' : 'purchase',
                                            )
                                        }
                                        disabled={isProcessing || isLowerTier || isPaymentUnderMaintenance}
                                        className={`w-full py-3 px-3 font-bold transition-all flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer disabled:cursor-not-allowed ${
                                            isPaymentUnderMaintenance
                                                ? 'bg-white/10 text-white/30 border border-white/10'
                                                : isLowerTier
                                                  ? 'bg-white/5 text-white/30 border border-white/10'
                                                  : `${tier.styles.button} border border-black/10`
                                        } ${current.fontClass}`}
                                    >
                                        {isPaymentUnderMaintenance ? (
                                            <>
                                                <Icon icon="pixelarticons:lock" />
                                                {current.common.paymentUnderMaintenanceBtn}
                                            </>
                                        ) : (
                                            <>
                                                {isProcessing ? (
                                                    <Icon icon="pixelarticons:reload" className="animate-spin" />
                                                ) : (
                                                    <Icon icon="pixelarticons:check" />
                                                )}
                                                <span>
                                                    {actionLabel} · {displayPrice} USD
                                                </span>
                                            </>
                                        )}
                                    </button>
                                    <div className={`flex items-center justify-end gap-1.5 px-1.5 py-0.5 opacity-75 hover:opacity-100 transition-opacity text-[10px] select-none ${fontClass}`}>
                                        <span>via</span>
                                        <Icon
                                            icon="fa6-brands:stripe"
                                            aria-label="Stripe"
                                            className="text-[#635BFF] text-2xl shrink-0"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            <p className={`m-0 mb-6 text-[11px] leading-relaxed text-white/45 ${current.fontClass}`}>
                {current.pro.billingFootnote}{' '}
                <Link to="/skin/tos" className="underline hover:text-white">
                    {current.terms.tos}
                </Link>{' '}
                ·{' '}
                <Link to="/skin/refund-policy" className="underline hover:text-white">
                    {current.home.footer.links.refundPolicy}
                </Link>
            </p>

            {/* Credits Redirect Tip Banner */}
            <div className="border border-[#a6df7a]/20 bg-[#a6df7a]/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mt-0 mb-6 relative overflow-hidden">
                <div className="flex items-center gap-3">
                    <Icon icon="pixelarticons:zap" className="text-xl text-[#a6df7a] animate-pulse shrink-0" />
                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                        {current.pro.buyCreditsTip}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => navigate('/credits')}
                    className={`flex items-center gap-1.5 border border-[#a6df7a]/40 bg-[#a6df7a]/12 hover:bg-[#a6df7a]/20 px-4 py-2 text-xs font-bold text-[#a6df7a] hover:text-[#a6df7a] hover:shadow-[0_0_12px_rgba(166,223,122,0.12)] cursor-pointer transition-all self-start sm:self-center shrink-0 ${current.fontClass}`}
                >
                    <span>{current.pro.buyCreditsBtn}</span>
                    <Icon icon="pixelarticons:arrow-right" className="text-xs" />
                </button>
            </div>

            <Footer current={current} />
        </PageContainer>
    )
}
