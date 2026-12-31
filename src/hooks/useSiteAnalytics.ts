import { useEffect, useLayoutEffect } from 'react'
import type { CurrentUser } from './useCurrentUser'
import { canMeasure, entryChannel, recordPage, setAnalyticsAudience } from '../utils/analytics'
import { apiFetch } from '../utils/api'

let last: { account: string; day: string } | undefined

export function useSiteAnalytics(path: string, language: string, user: CurrentUser | null, pending: boolean) {
    const group = pending ? 'pending' : user?.is_admin ? 'excluded' : !user ? 'guest'
        : user.is_pro ? user.pro_level || 'pro' : 'free'
    useLayoutEffect(() => {
        setAnalyticsAudience(group, language)
        recordPage()
    }, [group, language, path, pending])

    const account = user?.id
    useEffect(() => {
        if (!account || pending || group === 'excluded' || !canMeasure()) return
        let timer: number
        let stopped = false
        let retries = 0
        function observe() {
            window.clearTimeout(timer)
            if (stopped || !account || document.hidden || !canMeasure()) return
            const now = new Date()
            const day = now.toISOString().slice(0,10)
            timer = window.setTimeout(observe, 86400000 - now.valueOf() % 86400000 + 500)
            // Same-origin account reference stays in memory. The request body has only an enum.
            if (last?.account === account && last.day === day) return
            const attempt = { account, day }
            last = attempt
            void apiFetch('/api/users/me/activity', {
                method: 'POST', auth: 'required', skipGlobalError: true, cache: 'no-store',
                body: JSON.stringify({ source: entryChannel() }),
            }).then(response => {
                if (!response.ok) throw new Error('Activity unavailable')
                retries = 0
            }).catch(() => {
                if (last !== attempt) return
                last = undefined
                if (!stopped && retries++ < 1) {
                    window.clearTimeout(timer)
                    timer = window.setTimeout(observe, 60_000)
                }
            })
        }
        document.addEventListener('visibilitychange', observe)
        observe()
        return () => {
            stopped = true
            window.clearTimeout(timer)
            document.removeEventListener('visibilitychange', observe)
        }
    }, [account, group, pending, path])
}
