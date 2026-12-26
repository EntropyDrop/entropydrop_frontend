import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../../constants/lang'
import './dialog.css'

export function Dialog({ current, title, close, busy, children }: {
    current: LangData, title: string, close: () => void, busy?: boolean, children: ReactNode
}) {
    const label = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    useLayoutEffect(() => {
        const node = dialog.current!
        node.showModal()
        node.querySelector<HTMLElement>('[data-focus]')?.focus()
        return () => node.close()
    }, [])
    return createPortal(<dialog ref={dialog} aria-labelledby={label} className={'pet-dialog ' + current.fontClass}
        onCancel={e => { e.preventDefault(); if (!busy) close() }}>
        <header>
            <h2 id={label} dir="auto">{title}</h2>
            <button className="vp-btn vp-icon" type="button" aria-label={current.petLibrary.close} disabled={busy} onClick={close}>
                <Icon icon="pixelarticons:close" aria-hidden="true" />
            </button>
        </header>
        {children}
    </dialog>, document.body)
}
