import { useEffect, useRef, useState } from 'react'
import { readLocal, savePreference } from '../../utils/browserStorage'

const STORAGE_KEY = 'skinEditor.palette.v1'
const RECENT_LIMIT = 10
const DEFAULT_PALETTE = { currentColor: '#ff0000', recentColors: [] as string[] }

function isColor(value: unknown): value is string {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function recentPalette(colors: unknown[]): string[] {
    const unique = new Set<string>()
    for (const color of colors) {
        if (isColor(color)) unique.add(color.toLowerCase())
        if (unique.size === RECENT_LIMIT) break
    }
    return [...unique]
}

function loadPalette(): typeof DEFAULT_PALETTE {
    const raw = readLocal(STORAGE_KEY)
    if (!raw) return DEFAULT_PALETTE
    try {
        const saved = JSON.parse(raw)
        return {
            currentColor: isColor(saved?.currentColor) ? saved.currentColor.toLowerCase() : DEFAULT_PALETTE.currentColor,
            recentColors: Array.isArray(saved?.recentColors) ? recentPalette(saved.recentColors) : [],
        }
    } catch {
        return DEFAULT_PALETTE
    }
}

export function useEditorPalette() {
    const [palette, setPalette] = useState(loadPalette)
    const previous = useRef(palette)

    useEffect(() => {
        if (previous.current === palette) return
        previous.current = palette
        savePreference(STORAGE_KEY, JSON.stringify(palette))
    }, [palette])

    function setCurrentColor(color: string) {
        const currentColor = color.toLowerCase()
        setPalette(prev => prev.currentColor === currentColor ? prev : { ...prev, currentColor })
    }

    function rememberPaintColor() {
        const { currentColor } = palette
        setPalette(prev => prev.recentColors[0] === currentColor ? prev : {
            ...prev, recentColors: recentPalette([currentColor, ...prev.recentColors]),
        })
    }

    return { ...palette, setCurrentColor, rememberPaintColor }
}
