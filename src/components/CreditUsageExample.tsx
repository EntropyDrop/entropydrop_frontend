import { formatCreditAmount } from '../utils/creditAmount'
import { useEffect, useState } from 'react'
import type { LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'

export function CreditUsageExample({ current, credits }: { current: LangData; credits: number }) {
    const [example, setExample] = useState<{ model: string; credits: number } | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        void apiFetch('/api/credits/usage-example', {
            auth: 'none', signal: controller.signal, cache: 'no-store', skipGlobalError: true,
        }).then(async response => {
            const data = response.ok ? await apiResponseJson(response) : null
            if (typeof data?.model === 'string' && data.model && Number.isSafeInteger(data.credits) && data.credits > 0) {
                setExample(data)
            }
        }).catch(() => { /* No estimate is safer than a stale or invented rate. */ })
        return () => controller.abort()
    }, [])
    return (
        <div className="space-y-1.5 text-xs leading-relaxed text-white/80 [overflow-wrap:anywhere]">
            {example && (
                <p className="m-0 text-[#c9faa8]" aria-live="polite">
                    {current.checkout.usageExample.replace('{model}', () => example.model)
                        .replace('{cost}', formatCreditAmount(current, example.credits)).replace('{credits}', String(credits))
                        .replace('{count}', String(Math.floor(credits / example.credits)))}
                </p>
            )}
            <p className="m-0">{current.checkout.packDelivery}</p>
        </div>
    )
}
