import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { useCheckoutReturn, useCheckoutStart } from '../hooks/useCheckout'
import { CheckoutNotice, PaymentNotice } from '../components/CheckoutNotice'
import { DiscordUpdatesLink } from '../components/DiscordUpdatesLink'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { Icon } from '@iconify/react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getIntlLocale, type LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'
import { PASS_PRICING, type DurationDays } from '../constants/products'
import { SEO } from '../components/SEO'

interface ProPageProps {
    current: LangData
}

type TierKey = 'free' | keyof typeof PASS_PRICING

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

function validUpgradeQuote(quote: UpgradeQuote | null) {
    if (!quote || !Number.isSafeInteger(quote.remaining_days) || Number(quote.remaining_days) <= 0) return false
    if (quote.eligible === false) {
        return quote.fallback_to_new_pass === true && quote.reason === 'below_minimum_upgrade_amount'
    }
    return quote.eligible === true && quote.fallback_to_new_pass !== true
        && Number.isSafeInteger(quote.amount_cents) && Number(quote.amount_cents) >= 200
        && quote.amount_usd === Number(quote.amount_cents) / 100
        && Number.isSafeInteger(quote.immediate_bonus_credits) && Number(quote.immediate_bonus_credits) > 0
}

export function ProPage({ current }: ProPageProps) {
    const authSession = useAuthSession()
    const { user: userProfile, isLoading, profileUnavailable, refresh } = useCurrentUser()
    const payment = usePaymentStatus()
    const { isPaymentUnderMaintenance } = payment
    const checkout = useCheckoutReturn('pro', authSession)
    const [quoteRetry, setQuoteRetry] = useState(0)
    const [quote, setQuote] = useState<{ key: string; result: UpgradeQuote | null } | null>(null)
    const [quoteDrift, setQuoteDrift] = useState<{ auth: string | null; message: string } | null>(null)
    const awaitingProfile = Boolean(authSession && (isLoading || profileUnavailable))
    const start = useCheckoutStart(
        'pro',
        authSession,
        payment.isPaymentEnabled && !checkout.blocked && !awaitingProfile,
        {
            onQuoteChanged: (message) => {
                setQuoteRetry(v => v + 1)
                setQuoteDrift({ auth: authSession, message: message || current.checkout.quoteFailed })
            },
        },
    )
    const isProcessing = start.busy || checkout.blocked
    const [selectedDurationByTier, setSelectedDurationByTier] = useState<
        Record<'pro_plus' | 'pro_max', DurationDays>
    >({
        pro_plus: 31,
        pro_max: 31,
    })

    const isActiveProPlus = Boolean(userProfile?.is_pro && userProfile?.pro_level === 'pro-plus')
    const isActiveProMax = Boolean(userProfile?.is_pro && userProfile?.pro_level === 'pro-max')

    const [tierChoice, setTierChoice] = useState<TierKey | null>(null)
    const selectedTier = tierChoice ?? (isActiveProMax ? 'pro_max' : 'pro_plus')

    const quoteKey = isActiveProPlus && authSession
        ? JSON.stringify([authSession, userProfile?.pro_expires_at, quoteRetry]) : null
    const upgradeQuote = quote?.key === quoteKey ? quote.result : null
    const quoteFailed = quote?.key === quoteKey && !upgradeQuote

    useEffect(() => {
        if (!quoteKey) return
        const controller = new AbortController()
        const timeout = window.setTimeout(() => {
            controller.abort()
            setQuote({ key: quoteKey, result: null })
        }, 10_000)
        void apiFetch('/api/orders/pro/upgrade-quote', {
            auth: 'required', cache: 'no-store', skipGlobalError: true, signal: controller.signal,
        }).then(async res => {
            const data: UpgradeQuote | null = res.ok ? await apiResponseJson(res) : null
            if (controller.signal.aborted) return
            setQuote({ key: quoteKey, result: validUpgradeQuote(data) ? data : null })
        }).catch(() => {
            if (!controller.signal.aborted) setQuote({ key: quoteKey, result: null })
        }).finally(() => window.clearTimeout(timeout))
        return () => {
            window.clearTimeout(timeout)
            controller.abort()
        }
    }, [quoteKey])

    const handlePurchaseOrUpgrade = async (
        tierKey: 'pro_plus' | 'pro_max',
        action: 'purchase' | 'upgrade',
    ) => {
        if (isPaymentUnderMaintenance || isProcessing || awaitingProfile) return
        if (tierKey === 'pro_max' && isActiveProPlus && !upgradeQuote) return
        if (action === 'upgrade' && upgradeQuote?.eligible) {
            const msg = current.pro.upgradeConfirm
                .replace('{days}', String(upgradeQuote.remaining_days ?? 0))
                .replace('{price}', `$${Number(upgradeQuote.amount_usd ?? 0).toFixed(2)}`)
                .replace('{credits}', String(upgradeQuote.immediate_bonus_credits ?? 0))
            if (!confirm(msg)) return
        }

        const payload: Record<string, string | number> = {
            tier: tierKey,
            duration_days: selectedDurationByTier[tierKey],
            action,
        }
        if (action === 'upgrade' && upgradeQuote?.eligible) {
            if (typeof upgradeQuote.amount_cents === 'number') {
                payload.expected_amount_cents = upgradeQuote.amount_cents
            }
            if (typeof upgradeQuote.immediate_bonus_credits === 'number') {
                payload.expected_credits = upgradeQuote.immediate_bonus_credits
            }
        }

        setQuoteDrift(null)
        checkout.dismiss()
        await start.begin(payload)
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

    const tiers = [
        {
            key: 'free' as const,
            perks: current.pro.perks.free,
            icon: 'pixelarticons:user',
            isCurrent: Boolean(userProfile && !userProfile.is_pro),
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
    ]
    const activeTier = tiers.find(tier => tier.isCurrent)
    const fontClass = current.fontClass || 'font-pixel-hans'

    return (
        <PageContainer className={fontClass} gap="gap-3 lg:gap-6">
            <SEO title={current.nav.pro} description={current.pro.benefits} />

            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 lg:pb-6">
                <h1 className={`text-2xl sm:text-3xl font-bold ${current.fontClass}`}>
                    {current.pro.title}
                </h1>
                {activeTier && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-white/75 lg:hidden">
                        <Icon icon="pixelarticons:check-double" aria-hidden="true" />
                        {current.pro.currentPlan}
                        <strong className={activeTier.styles.text}>{activeTier.perks.title}</strong>
                    </span>
                )}
            </div>

            <CheckoutNotice current={current} checkout={checkout} error={start.error} product="pro" />
            {quoteDrift && quoteDrift.auth === authSession && !start.error && (
                <div role="alert" className="shrink-0 flex flex-wrap items-center justify-between gap-2 border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200 leading-relaxed [overflow-wrap:anywhere]">
                    <span>{quoteDrift.message}</span>
                    <button
                        type="button"
                        className="min-h-9 px-3 border border-current cursor-pointer font-bold focus-visible:outline-2 focus-visible:outline-offset-2"
                        onClick={() => {
                            setQuoteDrift(null)
                            setQuoteRetry(v => v + 1)
                        }}
                    >
                        {current.figurePrint.retry}
                    </button>
                </div>
            )}

            {activeExpiryLabel && checkout.state.phase !== 'success' && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 lg:my-4 border border-white/15 bg-white/5 text-xs text-white/80">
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

            <PaymentNotice
                current={current}
                payment={payment}
                message={current.pro.paymentUnderMaintenance}
                maintenanceAction={<DiscordUpdatesLink current={current} />}
            />
            {profileUnavailable && payment.isPaymentEnabled && !checkout.blocked && (
                <div role="alert" className="shrink-0 border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
                    {current.checkout.profileFailed}{' '}
                    <button type="button" className="underline cursor-pointer min-h-9" onClick={() => void refresh(true)}>
                        {current.figurePrint.retry}
                    </button>
                </div>
            )}

            {/* Compare the same 31-day term even when the selected card shows an upgrade quote. */}
            <fieldset className="min-w-0 shrink-0 lg:hidden">
                <legend className="mb-2 text-sm text-white/85">{current.pro.plans}</legend>
                <div className="grid grid-cols-3 gap-x-1.5 gap-y-2">
                    {tiers.map(({ key, perks, styles }) => (
                        <label key={key}
                            className={`row-span-4 grid min-w-0 grid-rows-subgrid cursor-pointer border px-1 py-2.5 text-center text-xs [overflow-wrap:anywhere] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white ${key === selectedTier
                                ? `${styles.activeBorder} ${styles.activeBg}` : 'border-white/15 bg-white/[0.03]'}`}>
                            <span className="flex flex-wrap items-center justify-center gap-1 font-bold">
                                <input type="radio" name="pro-plan" value={key}
                                    aria-labelledby={`plan-title-${key}`} aria-describedby={`plan-price-${key} plan-credits-${key} plan-private-${key}`}
                                    aria-controls={`plan-details-${key}`}
                                    checked={key === selectedTier} onChange={() => setTierChoice(key)}
                                    className="size-3.5 shrink-0 cursor-pointer accent-[#a6df7a]" />
                                <span id={`plan-title-${key}`}>{perks.title}</span>
                            </span>
                            <span id={`plan-price-${key}`}>
                                <strong className={`block text-xl leading-tight tabular-nums ${styles.text}`}>
                                    ${key === 'free' ? 0 : PASS_PRICING[key][31]}
                                </strong>
                                <span className="text-white/65">
                                    USD / <span className="inline-block max-w-full">{current.checkout.termDays.replace('{days}', '31')}</span>
                                </span>
                            </span>
                            <span id={`plan-credits-${key}`} className="border-t border-white/10 pt-2">
                                <strong className="block tabular-nums">{perks.totalCreditsValue}</strong>
                                <span className="text-white/70">{perks.totalCreditsLabel}</span>
                            </span>
                            <span id={`plan-private-${key}`} className="text-balance text-white/80">{perks.private}</span>
                        </label>
                    ))}
                </div>
            </fieldset>

            <div className="grid shrink-0 grid-cols-1 gap-6 lg:mt-2 lg:grid-cols-3">
                {tiers.map((tier) => {
                    const isProratedUpgrade = tier.key === 'pro_max' && isActiveProPlus && Boolean(upgradeQuote?.eligible)
                    const isFreeFallbackUpgrade =
                        tier.key === 'pro_max' && isActiveProPlus && Boolean(upgradeQuote?.fallback_to_new_pass)
                    const isLowerTier = tier.key === 'pro_plus' && isActiveProMax

                    const paidTierKey = tier.key === 'free' ? null : tier.key
                    const tierDuration: DurationDays = paidTierKey ? selectedDurationByTier[paidTierKey] : 31
                    const periodLabel = getPeriodLabel(tierDuration)
                    const price = paidTierKey ? PASS_PRICING[paidTierKey][tierDuration] : 0
                    const cycles = tierDuration / 31
                    const regular = paidTierKey ? PASS_PRICING[paidTierKey][31] * cycles : 0
                    const savings = regular - price
                    const needsQuote = tier.key === 'pro_max' && isActiveProPlus && !isProratedUpgrade && !isFreeFallbackUpgrade

                    const displayPrice =
                        tier.key === 'free'
                            ? '$0'
                            : isProratedUpgrade
                              ? `$${Number(upgradeQuote?.amount_usd ?? 0).toFixed(2)}`
                              : `$${price.toFixed(2)}`

                    const unitSuffix =
                        tier.key === 'free'
                            ? `USD / ${current.pro.plansData.month}`
                            : isProratedUpgrade
                              ? `USD (${current.checkout.termDays.replace('{days}', String(upgradeQuote?.remaining_days ?? 0))})`
                              : `USD / ${current.checkout.termDays.replace('{days}', String(tierDuration))}`

                    const actionLabel = isProratedUpgrade
                        ? current.pro.upgrade.replace('{days}', String(upgradeQuote?.remaining_days ?? 0))
                        : tier.isCurrent
                          ? current.pro.extend.replace('{period}', periodLabel)
                          : current.pro.subscribe.replace('{period}', periodLabel)

                    return (
                        <div
                            key={tier.key}
                            id={`plan-details-${tier.key}`}
                            className={`relative min-w-0 ${tier.key === selectedTier ? 'flex' : 'hidden lg:flex'} flex-col p-3 sm:p-6 border [overflow-wrap:anywhere] transition-colors ${
                                tier.isCurrent
                                    ? `${tier.styles.activeBorder} ${tier.styles.activeBg} ring-1 ${tier.styles.ring}`
                                    : `${tier.styles.border} ${tier.styles.bg} hover:border-white/30`
                            }`}
                        >
                            {tier.isCurrent && (
                                <div
                                    className={`absolute -top-3 right-4 px-2 py-1 hidden lg:flex items-center gap-1 text-black font-bold text-[10px] ${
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

                            <div className="flex items-center gap-3 mb-1 lg:mb-6">
                                <div
                                    className={`hidden lg:block p-2 border ${
                                        tier.key === 'free'
                                            ? 'bg-white/10 border-white/20'
                                            : tier.key === 'pro_plus'
                                              ? 'bg-green-500/10 border-green-500/20'
                                              : 'bg-purple-500/10 border-purple-500/20'
                                    }`}
                                >
                                    <Icon icon={tier.icon} className={`text-2xl ${tier.styles.text}`} />
                                </div>
                                <h2 className={`text-lg font-bold ${current.fontClass}`}>{tier.perks.title}</h2>
                            </div>

                            <div
                                className={`flex flex-wrap items-baseline gap-1.5 mb-3 ${
                                    paidTierKey && !isProratedUpgrade ? 'lg:mb-4' : 'lg:mb-6'
                                }`}
                            >
                                <span className={`text-xl lg:text-3xl font-bold ${current.fontClass} ${tier.styles.text}`}>
                                    {displayPrice}
                                </span>
                                <span className={`text-white/50 text-xs ${fontClass}`}>
                                    {unitSuffix}
                                </span>
                                {!isProratedUpgrade && savings > 0 && (
                                    <p className={`m-0 basis-full text-xs leading-relaxed text-[#a6df7a] ${fontClass}`}>
                                        {current.checkout.multiCycleSavings
                                            .replace('{saving}', `$${savings}`)
                                            .replace('{cycles}', String(cycles))
                                            .replace('{regular}', `$${regular}`)}
                                    </p>
                                )}
                            </div>

                            {paidTierKey && !isProratedUpgrade && (
                                <div role="group" aria-label={tier.perks.title} className="grid grid-cols-3 gap-1.5 mb-3 lg:mb-5">
                                    {durationOptions.map((opt) => {
                                        const active = tierDuration === opt.days
                                        return (
                                            <button
                                                key={opt.days}
                                                aria-pressed={active}
                                                disabled={isProcessing}
                                                type="button"
                                                onClick={() =>
                                                    setSelectedDurationByTier((prev) => ({
                                                        ...prev,
                                                        [paidTierKey]: opt.days,
                                                    }))
                                                }
                                                className={`min-w-0 min-h-12 [overflow-wrap:anywhere] px-1.5 py-1.5 border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                                                    active
                                                        ? paidTierKey === 'pro_plus'
                                                            ? 'border-green-500 bg-green-500/15 text-green-300'
                                                            : 'border-purple-500 bg-purple-500/15 text-purple-300'
                                                        : 'border-white/15 bg-white/[0.03] text-white/55 hover:border-white/30 hover:text-white'
                                                } ${current.fontClass}`}
                                            >
                                                <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                                                <span className="text-[11px] leading-tight tabular-nums">
                                                    ${PASS_PRICING[paidTierKey][opt.days]} USD
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}

                            {/* Automatic plan grants and conditional login rewards are separate. */}
                            <div
                                className={`p-2.5 mb-3 lg:p-3.5 lg:mb-6 border flex flex-col gap-2 ${
                                    tier.key === 'free'
                                        ? 'bg-white/[0.03] border-white/10'
                                        : tier.key === 'pro_plus'
                                          ? 'bg-green-500/[0.08] border-green-500/30 shadow-[0_0_15px_rgba(34,197,94,0.06)]'
                                          : 'bg-purple-500/[0.08] border-purple-500/30 shadow-[0_0_15px_rgba(168,85,247,0.06)]'
                                }`}
                            >
                                <div className="hidden lg:flex flex-wrap items-center justify-between gap-2">
                                    <div className={`flex items-center gap-1.5 text-white/70 text-[11px] ${current.fontClass}`}>
                                        <Icon icon="pixelarticons:zap" className={`text-sm shrink-0 ${tier.styles.text}`} />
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
                                    className={`text-xs lg:text-[11px] leading-relaxed text-white/80 lg:pt-2 lg:border-t border-dashed ${current.fontClass} ${
                                        tier.key === 'free'
                                            ? 'border-white/10'
                                            : tier.key === 'pro_plus'
                                              ? 'border-green-500/20'
                                              : 'border-purple-500/20'
                                    }`}
                                >
                                    <div className={`break-words select-text ${current.fontClass}`}>
                                        {tier.perks.creditFormula}
                                    </div>
                                </div>
                            </div>

                            <div className="flex-1 flex flex-col gap-2 mb-3 lg:gap-4 lg:mb-6">
                                {tier.perks.figureRedeem && (
                                    <div className="flex items-start gap-3">
                                        <Icon icon="pixelarticons:gift" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                        <span className={`text-xs text-white/70 leading-relaxed ${fontClass}`}>
                                            {tier.perks.figureRedeem}
                                        </span>
                                    </div>
                                )}
                                <div className="hidden lg:flex items-start gap-3">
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
                                    {!isProratedUpgrade && !isLowerTier && !needsQuote && (
                                        <p className="m-0 text-xs leading-relaxed text-white/75">{current.pro.billingFootnote}</p>
                                    )}
                                    {isProratedUpgrade && (
                                        <p className={`m-0 text-[11px] leading-relaxed text-purple-200/85 bg-purple-500/10 border border-purple-500/30 p-2 ${current.fontClass}`}>
                                            {current.pro.upgradeSummaryNote
                                                .replace('{days}', String(upgradeQuote?.remaining_days ?? 0))
                                                .replace('{credits}', String(upgradeQuote?.immediate_bonus_credits ?? 0))}
                                        </p>
                                    )}
                                    {needsQuote && quoteFailed && (
                                        <div role="alert" className="text-xs text-amber-200">
                                            {current.checkout.quoteFailed}{' '}
                                            <button type="button" className="cursor-pointer underline py-2"
                                                onClick={() => setQuoteRetry(v => v + 1)}>{current.figurePrint.retry}</button>
                                        </div>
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
                                        disabled={isProcessing || awaitingProfile || isLowerTier || needsQuote || isPaymentUnderMaintenance}
                                        className={`w-full min-h-12 py-3 px-3 font-bold transition-colors flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer disabled:cursor-not-allowed ${
                                            isPaymentUnderMaintenance || needsQuote || awaitingProfile
                                                ? 'bg-white/10 text-white/30 border border-white/10'
                                                : isLowerTier
                                                  ? 'bg-white/5 text-white/30 border border-white/10'
                                                  : `${tier.styles.button} border border-black/10`
                                        } ${current.fontClass}`}
                                    >
                                        {checkout.blocked ? (
                                            <span>{checkout.state.phase === 'login' ? current.common.authRequired
                                                : checkout.state.phase === 'confirming' ? current.checkout.confirming : current.checkout.hold}</span>
                                        ) : isPaymentUnderMaintenance || needsQuote || awaitingProfile ? (
                                            <>
                                                <Icon icon="pixelarticons:lock" />
                                                {payment.status === 'checking' ? current.checkout.checking
                                                    : isPaymentUnderMaintenance ? current.common.paymentUnderMaintenanceBtn
                                                    : profileUnavailable || quoteFailed ? current.checkout.priceUnavailable
                                                    : needsQuote ? current.checkout.quoteUnavailable : current.checkout.checking}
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
                                    {payment.isPaymentEnabled && !isLowerTier && !needsQuote && !awaitingProfile && !isProcessing && (
                                        <span className="self-end text-xs text-white/70">Stripe Checkout</span>
                                    )}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            <p className={`m-0 text-xs leading-relaxed text-white/80 ${current.fontClass}`}>
                {current.checkout.licenseLimits}{' '}
                <Link to="/skin/tos" className="underline hover:text-white">
                    {current.terms.tos}
                </Link>{' '}
                ·{' '}
                <Link to="/skin/refund-policy" className="underline hover:text-white">
                    {current.home.footer.links.refundPolicy}
                </Link>
            </p>

            {/* Credits Redirect Tip Banner */}
            <div className="shrink-0 border border-[#a6df7a]/20 bg-[#a6df7a]/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mt-0 mb-6 relative overflow-hidden">
                <div className="flex items-center gap-3">
                    <Icon icon="pixelarticons:zap" className="text-xl text-[#a6df7a] animate-pulse shrink-0" />
                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                        {current.pro.buyCreditsTip}
                    </span>
                </div>
                <Link
                    to="/credits?tab=topup"
                    className={`no-underline flex min-h-12 items-center justify-center gap-1.5 border border-[#a6df7a]/40 bg-[#a6df7a]/12 hover:bg-[#a6df7a]/20 px-4 py-2 text-xs font-bold text-[#a6df7a] hover:text-[#a6df7a] hover:shadow-[0_0_12px_rgba(166,223,122,0.12)] cursor-pointer transition-colors sm:self-center shrink-0 ${current.fontClass}`}
                >
                    <span>{current.pro.buyCreditsBtn}</span>
                    <Icon icon="pixelarticons:arrow-right" className="text-xs" />
                </Link>
            </div>

            <Footer current={current} />
        </PageContainer>
    )
}
