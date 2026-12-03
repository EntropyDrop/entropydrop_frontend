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

export function normalizePublicLedger(payload: unknown): { entries: LedgerEntry[]; sync?: LedgerSync } {
    const data = payload && typeof payload === 'object' ? (payload as { entries?: unknown; sync?: LedgerSync }) : {}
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
    return { entries, sync: data.sync }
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
