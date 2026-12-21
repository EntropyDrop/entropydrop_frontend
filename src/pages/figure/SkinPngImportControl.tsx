import { useId } from 'react'
import { Icon } from '@iconify/react'
import { SKIN_PNG_ACCEPT } from './localSkinImport'

interface SkinPngImportControlProps {
    label: string
    className: string
    wrapperClassName?: string
    iconClassName?: string
    describedBy?: string
    invalid?: boolean
    disabled?: boolean
    onFileSelected: (file: File) => void
}

export function SkinPngImportControl({
    label,
    className,
    wrapperClassName = 'relative inline-flex shrink-0',
    iconClassName = 'text-base shrink-0',
    describedBy,
    invalid = false,
    disabled = false,
    onFileSelected,
}: SkinPngImportControlProps) {
    const inputId = useId()

    return (
        <span className={wrapperClassName}>
            <input
                id={inputId}
                name="skinPng"
                type="file"
                accept={SKIN_PNG_ACCEPT}
                disabled={disabled}
                aria-describedby={describedBy}
                aria-invalid={invalid ? 'true' : undefined}
                onChange={event => {
                    const file = event.target.files?.[0]
                    // Clear immediately so re-selecting the same file always triggers onChange.
                    event.target.value = ''
                    if (file && !disabled) {
                        onFileSelected(file)
                    }
                }}
                className="peer absolute h-px w-px -m-px overflow-hidden border-0 p-0 whitespace-nowrap [clip-path:inset(50%)]"
            />
            <label
                htmlFor={inputId}
                className={`${className} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#a6df7a] ${disabled ? 'opacity-35 pointer-events-none cursor-not-allowed' : 'cursor-pointer'}`}
            >
                <Icon icon="pixelarticons:upload" aria-hidden="true" className={iconClassName} />
                <span>{label}</span>
            </label>
        </span>
    )
}
