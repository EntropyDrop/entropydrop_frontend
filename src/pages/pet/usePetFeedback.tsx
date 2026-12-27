import { useCallback, useRef } from 'react'

// One small contact mark also acknowledges taps on touchscreens without a cursor.
export function usePetFeedback() {
    const mark = useRef<HTMLSpanElement>(null)
    const onGesture = useCallback((gesture: 'tap' | 'stroke', x: number, y: number) => {
        const target = mark.current
        if (!target?.parentElement) return
        const bounds = target.parentElement.getBoundingClientRect()
        target.style.left = Math.round(x - bounds.left) + 'px'
        target.style.top = Math.round(y - bounds.top) + 'px'
        target.dataset.gesture = gesture
        target.getAnimations().forEach(animation => animation.cancel())
        target.animate([
            { transform: 'translate(-50%, -80%) scale(.45)', opacity: 0 },
            { transform: 'translate(-50%, -135%) scale(1)', opacity: 1, offset: .25 },
            { transform: 'translate(-50%, -175%) scale(1)', opacity: 1, offset: .6 },
            { transform: 'translate(-50%, -220%) scale(.75)', opacity: 0 },
        ], { duration: gesture === 'stroke' ? 660 : 380, easing: 'ease-out' })
    }, [])
    return { onGesture, feedback: <span ref={mark} className="pet-touch-mark" aria-hidden="true" /> }
}
