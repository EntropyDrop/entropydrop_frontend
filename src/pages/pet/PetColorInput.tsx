import { useEffect, useRef } from 'react'

export function PetColorInput({ id, value, onPreview, onCommit }: {
    id: string
    value: string
    onPreview: (value: `#${string}`) => void
    onCommit: () => void
}) {
    const ref = useRef<HTMLInputElement>(null)
    // React's onChange also fires for every native input event. Only a native
    // change (or leaving the picker) ends one continuous colour adjustment.
    useEffect(() => {
        const input = ref.current
        if (!input) return
        input.addEventListener('change', onCommit)
        return () => input.removeEventListener('change', onCommit)
    }, [onCommit])

    return <input
        ref={ref}
        id={id}
        type="color"
        value={value}
        onInput={event => onPreview(event.currentTarget.value.toLowerCase() as `#${string}`)}
        onBlur={onCommit}
    />
}
