import { useCurrentUser } from '../hooks/useCurrentUser'
import { isTrustedStripeUrl } from '../hooks/useOrderPayment'
import { usePaymentStatus } from '../hooks/usePaymentStatus'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { Icon } from '@iconify/react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { type LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'
import { activateSubscriptionWithRetry } from '../utils/subscription'
import { SEO } from '../components/SEO'

interface ProPageProps {
    current: LangData
}

interface Plan {
    key: string
    duration: string
    price: number
    popular?: boolean
}

const RECOVERY_SUBSCRIPTION_STATUSES = new Set([
    'checkout_open',
    'incomplete',
    'past_due',
    'unpaid',
    'paused',
    'cancellation_pending',
])

export function ProPage({ current }: ProPageProps) {
    const navigate = useNavigate()
    const { user: userProfile } = useCurrentUser()
    const { isPaymentUnderMaintenance } = usePaymentStatus()
    const [isProcessing, setIsProcessing] = useState(false)
    const [isCancelling, setIsCancelling] = useState(false)

    const plans: Plan[] = [
        { key: 'pro_plus', duration: current.pro.plansData.pro_plus, price: 8, popular: true },
        { key: 'pro_max', duration: current.pro.plansData.pro_max, price: 20 },
    ]

    const isStripeActive =
        userProfile?.stripe_subscription_status === 'active' &&
        !userProfile?.subscription_cancel_at_period_end

    const handleSubscribe = async (tier: Pick<Plan, 'key' | 'price'>, isUpgrade: boolean) => {
        const token = localStorage.getItem('token')
        if (!token) {
            alert(current.common.authRequired)
            return
        }

        if (isUpgrade && !confirm(current.pro.upgradeConfirm)) {
            return
        }

        const width = 600
        const height = 720
        const left = window.screenX + (window.innerWidth - width) / 2
        const top = window.screenY + (window.innerHeight - height) / 2
        const popup = window.open(
            '',
            '_blank',
            `width=${width},height=${height},left=${left},top=${top}`,
        )
        if (!popup) {
            alert(current.orders.popupBlocked)
            return
        }

        setIsProcessing(true)
        try {
            popup.document.title = current.pro.title
            popup.document.body.textContent = current.orders.openingPayment

            const returnUrl = window.location.origin + '/credits?payment_redirect=1'
            const res = await apiFetch('/api/orders/subscription/create', {
                method: 'POST',
                body: JSON.stringify({
                    tier: tier.key,
                    return_url: returnUrl,
                }),
            })

            if (!res.ok) {
                popup.close()
                const err = await apiResponseJson(res)
                throw new Error(err.detail || 'Failed to create subscription')
            }

            const data = await apiResponseJson(res)
            window.dispatchEvent(new Event('user-updated'))

            if (data.upgraded && data.subscription_id) {
                popup.close()
                const activateRes = await activateSubscriptionWithRetry({
                    subscriptionId: data.subscription_id,
                })
                if (activateRes.ok) {
                    window.dispatchEvent(new Event('user-updated'))
                    alert(current.pro.successMessage)
                    navigate('/skin/')
                } else {
                    const err = await apiResponseJson(activateRes)
                    alert(err.detail || 'Activation Failed')
                }
                setIsProcessing(false)
                return
            }

            const checkoutUrl = isTrustedStripeUrl(data.checkout_url)
            if (!checkoutUrl) {
                popup.close()
                throw new Error('Invalid Stripe checkout URL')
            }
            popup.location.href = checkoutUrl

            const sessionId = data.session_id as string | undefined
            const subscriptionId = data.subscription_id as string | undefined
            const pollTimer = setInterval(async () => {
                if (popup.closed) {
                    clearInterval(pollTimer)
                    try {
                        const activateRes = await activateSubscriptionWithRetry({
                            sessionId,
                            subscriptionId,
                        })

                        if (activateRes.ok) {
                            window.dispatchEvent(new Event('user-updated'))
                            alert(current.pro.successMessage)
                            navigate('/skin/')
                        } else {
                            const err = await apiResponseJson(activateRes)
                            if (err.detail !== 'Subscription checkout was not completed') {
                                alert(err.detail || 'Activation Failed')
                            }
                        }
                    } catch {
                        alert('Payment Confirmation Failed')
                    } finally {
                        setIsProcessing(false)
                    }
                }
            }, 800)
        } catch (e) {
            popup.close()
            alert(e instanceof Error ? e.message : 'Payment initialization failed')
            setIsProcessing(false)
        }
    }

    const handleCancelSubscription = async () => {
        if (!confirm(current.pro.cancelConfirm)) return
        setIsCancelling(true)
        try {
            const res = await apiFetch('/api/users/me/cancel_subscription', { method: 'POST' })
            if (res.ok) {
                alert(current.pro.cancelSuccess)
                window.dispatchEvent(new Event('user-updated'))
            } else {
                const err = await apiResponseJson(res)
                alert(err.detail || current.pro.cancelFailed)
            }
        } catch {
            alert(current.common.connectError)
        } finally {
            setIsCancelling(false)
        }
    }

    return (
        <PageContainer>
            <SEO title={current.nav.pro} description={current.pro.benefits} />

            {/* Header */}
            <div className="flex flex-col gap-2 border-b border-white/10 pb-6">
                <h1 className={`text-2xl sm:text-3xl font-bold ${current.fontClass}`}>
                    {current.pro.title}
                </h1>
                <p className={`text-white/60 text-sm ${current.fontClass}`}>
                    {current.pro.benefits}
                </p>
            </div>

            {/* Payment Maintenance Notice */}
            {isPaymentUnderMaintenance && (
                <div className="flex items-center gap-3 p-4 my-6 border border-amber-500/30 bg-amber-500/10 text-amber-300 text-sm animate-in fade-in duration-200">
                    <Icon icon="pixelarticons:alert" className="text-xl shrink-0 text-amber-400" />
                    <span className={current.fontClass}>{current.pro.paymentUnderMaintenance}</span>
                </div>
            )}

            {RECOVERY_SUBSCRIPTION_STATUSES.has(userProfile?.stripe_subscription_status ?? '') && (
                <div className="flex justify-end my-4">
                    <button
                        type="button"
                        onClick={handleCancelSubscription}
                        disabled={isCancelling}
                        className={`border border-red-400 bg-red-500 px-4 py-3 text-sm font-bold text-black disabled:opacity-50 ${current.fontClass}`}
                    >
                        {current.pro.cancel}
                    </button>
                </div>
            )}

            {/* Tiers Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                {[
                    {
                        key: 'free',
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
                        key: 'pro_plus',
                        perks: current.pro.perks.pro_plus,
                        icon: 'pixelarticons:zap',
                        popular: true,
                        isCurrent: userProfile?.pro_level === 'pro-plus' && isStripeActive,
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
                        key: 'pro_max',
                        perks: current.pro.perks.pro_max,
                        icon: 'pixelarticons:zap',
                        isCurrent: userProfile?.pro_level === 'pro-max' && isStripeActive,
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
                    const isUpgrade =
                        tier.key === 'pro_max' &&
                        userProfile?.pro_level === 'pro-plus' &&
                        isStripeActive
                    const userLevel = isStripeActive
                        ? userProfile?.pro_level === 'pro-max'
                            ? 2
                            : userProfile?.pro_level === 'pro-plus'
                              ? 1
                              : 0
                        : 0
                    const tierLevel = tier.key === 'pro_max' ? 2 : tier.key === 'pro_plus' ? 1 : 0
                    const isLowerTier = tierLevel < userLevel
                    const formattedPrice =
                        tier.key === 'free' ? '$0' : `$${Number(tier.perks.price).toFixed(2)}`

                    return (
                        <div
                            key={tier.key}
                            className={`relative flex flex-col p-6 border transition-all duration-300 ${
                                tier.isCurrent
                                    ? `${tier.styles.activeBorder} ${tier.styles.activeBg} ring-1 ${tier.styles.ring}`
                                    : `${tier.styles.border} ${tier.styles.bg} hover:border-white/30`
                            }`}
                        >
                            {tier.popular && (
                                <span
                                    className={`absolute -top-3 left-1/2 -translate-x-1/2 bg-green-500 text-black font-bold text-[10px] px-3 py-1 uppercase tracking-wider ${current.fontClass}`}
                                >
                                    {current.pro.recommended}
                                </span>
                            )}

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

                            <div className="flex items-baseline gap-1.5 mb-6">
                                <span className={`text-3xl font-bold ${current.fontClass} ${tier.styles.text}`}>
                                    {formattedPrice}
                                </span>
                                <span className={`text-white/50 text-xs ${current.fontClass}`}>
                                    USD / {current.pro.plansData.month}
                                </span>
                            </div>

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
                                        {tier.perks.dailyLogin}
                                    </span>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Icon icon="pixelarticons:image" className={`text-lg mt-0.5 ${tier.styles.icon}`} />
                                    <span className={`text-xs text-white/70 leading-relaxed ${current.fontClass}`}>
                                        {tier.perks.quota}
                                    </span>
                                </div>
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
                                    <p className={`m-0 text-[11px] leading-relaxed text-white/55 ${current.fontClass}`}>
                                        {current.pro.autoRenewNotice.replace('{price}', formattedPrice)}{' '}
                                        <Link to="/skin/tos" className="underline hover:text-white">
                                            {current.terms.tos}
                                        </Link>{' '}
                                        ·{' '}
                                        <Link to="/skin/refund-policy" className="underline hover:text-white">
                                            {current.home.footer.links.refundPolicy}
                                        </Link>
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (tier.isCurrent) {
                                                void handleCancelSubscription()
                                            } else {
                                                const planData = plans.find((p) => p.key === tier.key) || {
                                                    key: tier.key,
                                                    price: tier.key === 'pro_max' ? 20 : 8,
                                                }
                                                void handleSubscribe(planData, isUpgrade)
                                            }
                                        }}
                                        disabled={
                                            isCancelling ||
                                            isProcessing ||
                                            isLowerTier ||
                                            (!tier.isCurrent && isPaymentUnderMaintenance)
                                        }
                                        className={`w-full py-3 px-3 font-bold transition-all flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer disabled:cursor-not-allowed ${
                                            tier.isCurrent
                                                ? 'bg-red-500 hover:bg-red-600 text-black border border-red-400'
                                                : !tier.isCurrent && isPaymentUnderMaintenance
                                                  ? 'bg-white/10 text-white/30 border border-white/10'
                                                  : isLowerTier
                                                    ? 'bg-white/5 text-white/30 border border-white/10'
                                                    : `${tier.styles.button} border border-black/10`
                                        } ${current.fontClass}`}
                                    >
                                        {tier.isCurrent ? (
                                            <>
                                                <Icon icon="pixelarticons:close" className={isCancelling ? 'animate-spin' : ''} />
                                                {current.pro.cancel}
                                            </>
                                        ) : isPaymentUnderMaintenance ? (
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
                                                    {isUpgrade ? current.pro.upgrade : current.pro.subscribe} · {formattedPrice} USD/
                                                    {current.pro.plansData.month}
                                                </span>
                                            </>
                                        )}
                                    </button>
                                    <div className="flex items-center justify-end gap-1.5 px-1.5 py-0.5 opacity-60 hover:opacity-90 transition-opacity text-[10px] select-none font-mono">
                                        <span>via</span>
                                        <Icon icon="fa6-brands:stripe" className="text-[#635BFF] text-base shrink-0" />
                                        <span className="font-bold text-white/80">Stripe</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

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
