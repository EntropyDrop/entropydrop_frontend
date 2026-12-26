interface PetSvgIconProps {
    markup?: string
    className?: string
}

export function PetSvgIcon({ markup, className = '' }: PetSvgIconProps) {
    if (!markup) return null
    return (
        <span
            aria-hidden="true"
            className={`pet-svg-icon ${className}`.trim()}
            dangerouslySetInnerHTML={{ __html: markup }}
        />
    )
}
