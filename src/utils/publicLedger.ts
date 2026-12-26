import { apiFetch } from './api'

export interface LedgerEntry {
    id: string
    date: string
    type: 'revenue' | 'expense'
    provider: string
    category?: string
    aggregation?: 'monthly'
    source?: string
    desc: string
    amount: string
    amount_value: number
    revenue_value?: number
    expense_value?: number
    currency: string
    status?: string
}

export interface LedgerSync {
    generated_at?: string
    aws?: { last_synced_at?: string | null }
    stripe?: { last_synced_at?: string | null }
}

const ALLOWED_LEDGER_PROVIDERS = new Set(['aws', 'stripe', 'bank'])

function parseAmount(value: unknown): number {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0
    const amount = Number(String(value ?? '').replace(/[^\d.+-]/g, ''))
    return Number.isFinite(amount) ? amount : 0
}

export function formatLedgerMoney(value: number, currency: string, signed = true): string {
    const sign = value < 0 ? '-' : signed ? '+' : ''
    return `${sign}${currency} ${Math.abs(value).toFixed(2)}`
}

export function ledgerFlows(entry: LedgerEntry) {
    return {
        revenue: entry.revenue_value ?? Math.max(entry.amount_value, 0),
        expense: entry.expense_value ?? Math.min(entry.amount_value, 0),
    }
}

export type LedgerProvider = 'all' | 'aws' | 'stripe'
interface PublicLedger {
    entries: LedgerEntry[]
    sync?: LedgerSync
    summaries?: Partial<Record<LedgerProvider, ReturnType<typeof summarizeLedger>>>
}

function readSummary(value: unknown) {
    if (!value || typeof value !== 'object') return
    const { count, by_currency } = value as { count?: number; by_currency?: Record<string, { total_value?: number }> }
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 ||
        !by_currency || typeof by_currency !== 'object') return
    const totals = []
    for (const currency of Object.keys(by_currency).sort()) {
        const amount = by_currency[currency]?.total_value
        if (!/^[A-Z]{3}$/.test(currency) || typeof amount !== 'number' || !Number.isFinite(amount)) return
        totals.push({ currency, value: amount })
    }
    if (count && !totals.length) return
    return { count, totals }
}

export function normalizePublicLedger(payload: unknown): PublicLedger {
    const data = payload && typeof payload === 'object'
        ? (payload as { entries?: unknown; sync?: LedgerSync; summaries?: Record<string, unknown> }) : {}
    const rawEntries = Array.isArray(payload) ? payload : Array.isArray(data.entries) ? data.entries : []
    const entries: LedgerEntry[] = []
    for (const value of rawEntries) {
        if (!value || typeof value !== 'object') continue
        const row = value as Partial<LedgerEntry>
        if (!ALLOWED_LEDGER_PROVIDERS.has(row.provider ?? '')) continue
        const currency = /^[A-Z]{3}$/.test(row.currency ?? '') ? row.currency! : 'USD'
        const amount = parseAmount(row.amount_value ?? row.amount)
        entries.push({
            ...row,
            id: String(row.id ?? ''),
            date: String(row.date ?? ''),
            provider: row.provider!,
            type: amount < 0 ? 'expense' : 'revenue',
            desc: String(row.desc ?? ''),
            currency,
            amount_value: amount,
            amount: formatLedgerMoney(amount, currency),
        })
    }
    const all = readSummary(data.summaries?.all)
    const summaries = all && {
        all,
        aws: readSummary(data.summaries?.aws),
        stripe: readSummary(data.summaries?.stripe),
    }
    return { entries, sync: data.sync, summaries }
}

export async function fetchLedgerPage(signal: AbortSignal, offset = 0, provider: LedgerProvider = 'all') {
    const params = new URLSearchParams()
    if (provider !== 'all') params.set('provider', provider)
    if (offset) params.set('offset', String(offset))
    const url = '/api/public/ledger' + (params.size ? '?' + params : '')
    const response = await apiFetch(url, { auth: 'none', cache: 'no-store', signal, skipGlobalError: true })
    if (!response.ok) throw new Error('Ledger request failed')
    return normalizePublicLedger(await response.json())
}

export function summarizeLedger(entries: LedgerEntry[], provider?: string) {
    const scoped = entries.filter((entry) => !provider || entry.provider === provider)
    const totals = new Map<string, number>()
    for (const entry of scoped) {
        totals.set(entry.currency, (totals.get(entry.currency) ?? 0) + Math.round(entry.amount_value * 100))
    }
    return {
        count: scoped.length,
        totals: Array.from(totals, ([currency, cents]) => ({ currency, value: cents / 100 })).sort((a, b) =>
            a.currency.localeCompare(b.currency),
        ),
    }
}
