import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import './dialog.css'

export function Dialog({ current, title, close, busy, children, preview, className = '' }: {
    current: LangData, title: string, close: () => void, busy?: boolean, children: ReactNode, preview?: ReactNode, className?: string
}) {
    const label = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const pressedOutside = useRef(false)
    useLayoutEffect(() => {
        const node = dialog.current!
        node.showModal()
        node.querySelector<HTMLElement>('[data-focus]')?.focus()
        return () => node.close()
    }, [])
    const dismiss = <button className="vp-btn vp-icon vp-close" type="button" aria-label={current.petLibrary.close} disabled={busy} onClick={close}>
        <Icon icon="pixelarticons:close" aria-hidden="true" />
    </button>
    return createPortal(<dialog ref={dialog} aria-labelledby={preview ? undefined : label} aria-label={preview ? title : undefined}
        className={'pet-dialog ' + (preview ? 'vp-detail ' : '') + current.fontClass + ' ' + className}
        closedby={busy ? 'none' : preview ? 'any' : 'closerequest'}
        onCancel={e => {
            // Portals still bubble through React. Escape closes the top dialog only.
            e.stopPropagation()
            e.preventDefault()
            if (!busy) close()
        }}
        onPointerDown={e => {
            // Older browsers lack light dismiss. A canvas drag ending outside must never close the preview.
            pressedOutside.current = !!preview && !('closedBy' in HTMLDialogElement.prototype) && outside(e)
        }}
        onClick={e => {
            if (pressedOutside.current && outside(e) && !busy) close()
            pressedOutside.current = false
        }}>
        {preview ? <>{dismiss}{preview}</> : <header>
            <h2 id={label} dir="auto">{title}</h2>
            {dismiss}
        </header>}
        {children}
    </dialog>, document.body)
}

function outside(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false
    const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect()
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
}
