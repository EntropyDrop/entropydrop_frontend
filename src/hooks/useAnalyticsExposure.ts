import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'

/** A mounted element may still be off screen or in a background tab. */
export function useAnalyticsExposure(key: string | undefined, report: () => void, target?: RefObject<HTMLElement | null>) {
    const emit = useEffectEvent(report)
    const last = useRef<string | undefined>(undefined)
    useEffect(() => {
        if (!key || last.current === key) return
        const element = target?.current
        if (target && !element) return
        let active = true
        const page = element?.ownerDocument ?? (typeof document === 'undefined' ? undefined : document)
        if (!page) return
        let visible = !element || typeof IntersectionObserver === 'undefined'
        const check = () => {
            if (!active || !visible || page.hidden || last.current === key) return
            last.current = key
            observer?.disconnect()
            page.removeEventListener('visibilitychange', check)
            emit()
        }
        const observer = element && !visible ? new IntersectionObserver(entries => {
            visible = entries.some(entry => entry.isIntersecting)
            check()
        }) : null
        if (element) observer?.observe(element)
        page.addEventListener('visibilitychange', check)
        check()
        return () => {
            active = false
            observer?.disconnect()
            page.removeEventListener('visibilitychange', check)
        }
    }, [key, target])
}
