import { useLayoutEffect, useRef } from 'react'

/** Mount in the top layer so Tab, Escape and background inertness are native. */
export function useModalDialog(open: boolean) {
    const ref = useRef<HTMLDialogElement>(null)
    useLayoutEffect(() => {
        const element = ref.current
        if (!open || !element) return
        const trigger = element.ownerDocument.activeElement as HTMLElement | null
        if (element.showModal) element.showModal()
        else {
            element.setAttribute('open', '')
            element.querySelector<HTMLElement>('button:not([disabled])')?.focus()
        }
        return () => {
            if (element.close) element.close()
            else element.removeAttribute('open')
            if (trigger?.isConnected) trigger.focus?.({ preventScroll: true })
        }
    }, [open])
    return ref
}
