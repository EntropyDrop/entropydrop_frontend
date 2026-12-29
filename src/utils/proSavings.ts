import { getIntlLocale, type LangData } from '../constants/lang'
import {
    CREDIT_RATE, FREE_LOGIN_CREDITS, PASS_PRICING, PRO_CYCLE_CREDITS, PRO_CYCLE_DAYS, type DurationDays,
} from '../constants/products'

export function getProSavingsNote(current: LangData) {
    return current.checkout.savingsNote
        .replace('{freeCredits}', current.credits.creditsFor.replace('{credits}', String(FREE_LOGIN_CREDITS)))
        .replace('{days}', String(PRO_CYCLE_DAYS))
}

// A Free account can claim a sign-in reward each cycle. Price only the difference
// at the pack unit rate, without rounding up to the next purchasable pack.
export function getProPackSavings(current: LangData, tier: keyof typeof PASS_PRICING, days: DurationDays) {
    const cycles = days / PRO_CYCLE_DAYS
    const extraCredits = (PRO_CYCLE_CREDITS[tier] - FREE_LOGIN_CREDITS) * cycles
    const packPrice = extraCredits / CREDIT_RATE
    const saving = packPrice - PASS_PRICING[tier][days]
    if (saving <= 0) return null

    const locale = getIntlLocale(current.lang)
    const percent = (saving / packPrice).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })
    const credits = current.credits.creditsFor.replace('{credits}', extraCredits.toLocaleString(locale))
    return {
        badge: current.checkout.savePercent.replace('{percent}', percent),
        summary: current.checkout.creditPackComparison
            .replace('{credits}', credits)
            .replace('{packPrice}', `$${packPrice}`)
            .replace('{saving}', `$${saving}`),
    }
}
