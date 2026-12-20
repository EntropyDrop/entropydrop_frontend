import { useRef, useState } from 'react'
import { useModalDialog } from '../hooks/useModalDialog'
import { type LangData } from '../constants/lang'

interface ConfirmModalProps {
    isOpen: boolean;
    title: string;
    message: string;
    onClose: () => void;
    onConfirm?: () => void | Promise<void>; // If not provided, it serves as a single-button Alert modal
    current: LangData;
    type?: 'info' | 'error' | 'warning' | 'success'; 
    confirmText?: string;
    cancelText?: string;
}

export function ConfirmModal({ 
    isOpen, 
    title, 
    message, 
    onClose, 
    onConfirm, 
    current, 
    type = 'info', 
    confirmText, 
    cancelText 
}: ConfirmModalProps) {
    const dialog = useModalDialog(isOpen)
    const confirming = useRef(false)
    const [pending, setPending] = useState(false)
    if (!isOpen) return null

    const confirm = async () => {
        if (confirming.current) return
        if (!onConfirm) return onClose()
        confirming.current = true
        setPending(true)
        try {
            await onConfirm()
        } finally {
            confirming.current = false
            setPending(false)
        }
    }

    const buttonStyles = {
        info: "bg-blue-800 hover:bg-blue-600",
        error: "bg-red-800 hover:bg-red-600",
        warning: "bg-yellow-700 hover:bg-yellow-600",
        success: "bg-green-800 hover:bg-green-600"
    };

    const confirmBtnStyle = buttonStyles[type] || buttonStyles.info;

    return (
        <dialog ref={dialog} role="dialog" aria-modal="true" aria-label={title} aria-busy={pending}
            onCancel={event => { event.preventDefault(); if (!confirming.current) onClose() }}
            className="m-auto p-0 w-[calc(100%-2rem)] max-w-sm bg-transparent backdrop:bg-black/60 backdrop:backdrop-blur-sm">
            <div className="w-full max-w-sm bg-[#1a1a1a] border-2 border-white/10 p-6 flex flex-col gap-6 shadow-2xl">
                <h3 className={`text-white text-xl m-0 ${current.fontClass}`}>
                    {title}
                </h3>
                
                <p className={`text-white/60 text-sm ${current.fontClass}`}>
                    {message}
                </p>

                <div className="flex gap-3 justify-end mt-1">
                    {onConfirm && (
                        <button type="button" disabled={pending}
                            onClick={onClose}
                            className={`px-5 py-2 bg-neutral-800 hover:bg-neutral-700 text-white/60 hover:text-white border-2 border-black cursor-pointer text-xs transition-all active:translate-y-0.5 ${current.fontClass}`}
                        >
                            {cancelText || current.modal.cancel}
                        </button>
                    )}
                    <button type="button" disabled={pending} onClick={confirm}
                        className={`px-6 py-2 ${confirmBtnStyle} text-white border-2 border-black cursor-pointer text-xs transition-all active:translate-y-0.5 ${current.fontClass}`}
                    >
                        {confirmText || current.modal.confirm}
                    </button>
                </div>
            </div>
        </dialog>
    );
}
