import { useEffect, useRef } from 'react'
import { track } from '../utils/analytics'
import { analyticsPath } from '../utils/analyticsPolicy'

export function useHomeAnalytics() {
    const root = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const node = root.current
        if (!node) return
        const viewed = new Set<string>()
        const visible = new Set<Element>()
        const report = (link: Element, click = false) => {
            if (document.hidden || link.closest('[data-carousel]')) return
            const section = link.closest('section')
            const href = link.getAttribute('href')
            if (!section || !href?.startsWith('/')) return
            const target = analyticsPath(href.split(/[?#]/)[0])
            const placement = section.id.slice(8) || 'closing'
            if (!target || placement === 'opensource') return
            const key = placement + target
            if (!viewed.has(key)) {
                viewed.add(key)
                track('home_view', { target, placement })
            }
            if (click) track('home_click', { target, placement })
        }
        const observer = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(entries => {
            for (const item of entries) {
                if (item.isIntersecting && item.intersectionRatio >= 0.5) {
                    visible.add(item.target)
                    report(item.target)
                } else visible.delete(item.target)
            }
        }, { threshold: 0.5 }) : null
        node.querySelectorAll('section a[href]').forEach(link => observer?.observe(link))
        const show = () => visible.forEach(link => report(link))
        const click = (event: Event) => {
            const link = event.target instanceof Element && event.target.closest('a')
            if (link) report(link, true)
        }
        node.addEventListener('click', click, true)
        document.addEventListener('visibilitychange', show)
        return () => {
            observer?.disconnect()
            node.removeEventListener('click', click, true)
            document.removeEventListener('visibilitychange', show)
        }
    }, [])
    return root
}
