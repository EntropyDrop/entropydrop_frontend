import { getAuthSubject } from './authSession'

type Product = 'credits' | 'pro'
type Attempt = { key: string; quote: string; session?: string }
const memory = new Map<string, Attempt[]>()

// Keep different quotes separate, including after back navigation or a lost POST response.
function attempts(product: Product, auth: string) {
    const subject = getAuthSubject()
    const storageKey = subject && subject === auth ? `checkout:${product}:${subject}` : null
    const memoryKey = JSON.stringify([product, auth])
    let rows = memory.get(memoryKey) ?? []
    if (storageKey && !memory.has(memoryKey)) {
        try {
            const saved = JSON.parse(window.sessionStorage.getItem(storageKey) ?? '[]')
            if (Array.isArray(saved)) rows = saved.filter(row =>
                typeof row?.quote === 'string' && typeof row.key === 'string' && /^[0-9a-f-]{36}$/.test(row.key))
        } catch { /* Storage may be unavailable. Keep the in-memory retry key. */ }
    }
    function save(next: Attempt[]) {
        if (storageKey) {
            try {
                if (next.length) window.sessionStorage.setItem(storageKey, JSON.stringify(next))
                else window.sessionStorage.removeItem(storageKey)
                memory.delete(memoryKey)
                return
            } catch { /* Reading storage can succeed even when writes are blocked. */ }
        }
        if (next.length || storageKey) memory.set(memoryKey, next)
        else memory.delete(memoryKey)
    }
    return { rows, save }
}

export function beginAttempt(product: Product, auth: string, values: Record<string, string | number>) {
    const quote = JSON.stringify(values, Object.keys(values).sort())
    const { rows, save } = attempts(product, auth)
    const existing = rows.find(row => row.quote === quote)
    const key = existing?.key ?? window.crypto.randomUUID()
    if (!existing) save([...rows, { key, quote }])
    function update(session?: string) {
        const current = attempts(product, auth)
        if (!current.rows.some(row => row.key === key)) return
        const rest = current.rows.filter(row => row.key !== key)
        current.save(session ? [...rest, { key, quote, session }] : rest)
    }
    return { key, remember: (session: string) => update(session), discard: () => update() }
}

export function finishAttempt(product: Product, auth: string, session: string) {
    const { rows, save } = attempts(product, auth)
    save(rows.filter(row => row.session !== session))
}
