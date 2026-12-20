import { useEffect, useEffectEvent } from 'react'

/** Run immediately on scope change, then wait a full interval after each completion. */
export function useVisiblePolling(load: () => Promise<void>, delay: number, scope: string | number | null) {
    const refresh = useEffectEvent(load)
    useEffect(() => {
        if (scope === null) return
        const hidden = () => document.visibilityState === 'hidden'
        let stopped = false
        let active = false
        let timer: number | undefined
        async function tick() {
            window.clearTimeout(timer)
            if (stopped || active || hidden()) return
            active = true
            try {
                await refresh()
            } finally {
                active = false
                if (!stopped && !hidden()) timer = window.setTimeout(tick, delay)
            }
        }
        void tick()
        document.addEventListener('visibilitychange', tick)
        return () => {
            stopped = true
            window.clearTimeout(timer)
            document.removeEventListener('visibilitychange', tick)
        }
    }, [scope, delay])
}
