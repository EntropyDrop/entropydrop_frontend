import type { LangData } from '../constants/lang'

// Fixed packs always contain at least 50 credits. Gifts and per-use prices can be one.
export function formatCreditAmount(current: LangData, amount: number | string) {
    const count = Number(amount)
    if (current.lang === 'ru') {
        const form = new Intl.PluralRules('ru').select(count)
        if (form === 'one') return `${amount} кредит`
        if (form === 'few') return `${amount} кредита`
    } else if (count === 1) {
        if (current.lang === 'en' || current.lang === 'de') return '1 Credit'
        if (current.lang === 'es') return '1 crédito'
        if (current.lang === 'fr') return '1 crédit'
    }
    return current.credits.creditsFor.replace('{credits}', String(amount))
}
