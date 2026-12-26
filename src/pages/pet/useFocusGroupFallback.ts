import { useEffect, type RefObject } from 'react'

export function hasNativeFocusGroup(): boolean {
    return typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype
}

/**
 * Installs a roving-tabindex + ArrowLeft/ArrowRight/Home/End keyboard fallback
 * for horizontal `role="toolbar"` containers ONLY when native HTML `focusgroup`
 * is unsupported by the browser.
 */
export function useToolbarFocusGroupFallback(
    containerRef: RefObject<HTMLElement | null>,
    depsKey: string,
) {
    useEffect(() => {
        if (hasNativeFocusGroup()) return
        const bar = containerRef.current
        if (!bar) return

        const getItems = () =>
            Array.from(bar.querySelectorAll<HTMLElement>('button:not([hidden])'))
                .filter(el => el.offsetParent !== null || el.getClientRects().length > 0)

        const items = getItems()
        if (items.length === 0) return

        // New buttons default to tabIndex 0, including replaced shortcut buttons.
        const active = items.find(item => item === document.activeElement)
            ?? items.find(item => item.getAttribute('tabindex') === '0')
            ?? items[0]
        for (const item of items) {
            item.tabIndex = item === active ? 0 : -1
        }

        const handleFocusIn = (event: FocusEvent) => {
            const currentItems = getItems()
            const target = event.target as HTMLElement | null
            if (!target || !currentItems.includes(target)) return
            for (const item of currentItems) {
                item.tabIndex = item === target ? 0 : -1
            }
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return
            const currentItems = getItems()
            const target = event.target as HTMLElement | null
            if (!target) return
            const index = currentItems.indexOf(target)
            if (index < 0) return

            const rtl = getComputedStyle(bar).direction === 'rtl'
            const step = event.key === 'ArrowRight'
                ? (rtl ? -1 : 1)
                : event.key === 'ArrowLeft'
                    ? (rtl ? 1 : -1)
                    : 0

            let next: HTMLElement | undefined
            if (event.key === 'Home') next = currentItems[0]
            else if (event.key === 'End') next = currentItems[currentItems.length - 1]
            else if (step !== 0) {
                next = currentItems[(index + step + currentItems.length) % currentItems.length]
            }
            if (!next) return

            event.preventDefault()
            for (const item of currentItems) {
                item.tabIndex = item === next ? 0 : -1
            }
            next.focus()
        }

        bar.addEventListener('focusin', handleFocusIn)
        bar.addEventListener('keydown', handleKeyDown)
        return () => {
            bar.removeEventListener('focusin', handleFocusIn)
            bar.removeEventListener('keydown', handleKeyDown)
        }
    }, [containerRef, depsKey])
}
