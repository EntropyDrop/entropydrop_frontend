import { getIntlLocale, type LangData } from '../constants/lang'
import {
    CREDIT_RATE, FREE_LOGIN_CREDITS, PASS_PRICING, PRO_CYCLE_CREDITS, PRO_CYCLE_DAYS, type DurationDays,
} from '../constants/products'

type ProTier = keyof typeof PASS_PRICING

export function getProSavingsNote(current: LangData) {
    return current.checkout.savingsNote
        .replace('{freeCredits}', current.credits.creditsFor.replace('{credits}', String(FREE_LOGIN_CREDITS)))
        .replace('{days}', String(PRO_CYCLE_DAYS))
}

// A Free account can claim a sign-in reward each cycle. Price only the difference
// at the pack unit rate, without rounding up to the next purchasable pack.
function comparePackPrice(tier: ProTier, days: DurationDays) {
    const cycles = days / PRO_CYCLE_DAYS
    const extraCredits = (PRO_CYCLE_CREDITS[tier] - FREE_LOGIN_CREDITS) * cycles
    const packPrice = extraCredits / CREDIT_RATE
    const saving = packPrice - PASS_PRICING[tier][days]
    if (saving <= 0) return null
    return { extraCredits, packPrice, saving, rate: saving / packPrice }
}

const maxSavingsRate = Math.max(...(Object.keys(PASS_PRICING) as ProTier[]).flatMap(tier =>
    Object.keys(PASS_PRICING[tier]).map(days => comparePackPrice(tier, Number(days) as DurationDays)?.rate ?? 0)
))

function formatSavingsRate(rate: number, locale: string) {
    return rate.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })
}

export function getProUpsellText(current: LangData) {
    if (maxSavingsRate <= 0) return current.pro.plans
    return current.credits.proUpsell.text.replace('{percent}', formatSavingsRate(maxSavingsRate, getIntlLocale(current.lang)))
}

export function getProPackSavings(current: LangData, tier: ProTier, days: DurationDays) {
    const comparison = comparePackPrice(tier, days)
    if (!comparison) return null
    const { extraCredits, packPrice, saving, rate } = comparison
    const locale = getIntlLocale(current.lang)
    const percent = formatSavingsRate(rate, locale)
    const credits = current.credits.creditsFor.replace('{credits}', extraCredits.toLocaleString(locale))
    return {
        badge: current.checkout.savePercent.replace('{percent}', percent),
        summary: current.checkout.creditPackComparison
            .replace('{credits}', credits)
            .replace('{packPrice}', `$${packPrice}`)
            .replace('{saving}', `$${saving}`),
    }
}
