import { type ReactNode, useLayoutEffect, useRef } from 'react'

interface PageContainerProps {
    children: ReactNode
    alignItems?: string // e.g., 'items-center', 'items-start lg:items-center'
    maxWidth?: string // e.g., 'max-w-7xl', 'max-w-4xl'
    height?: string // e.g., 'h-full', 'h-auto'
    bg?: string // e.g., 'bg-black/40 backdrop-blur-md', 'bg-black/60 backdrop-blur-xl'
    gap?: string // e.g., 'gap-6', 'gap-4'
    overflow?: string // e.g., 'overflow-y-auto custom-scrollbar'
    scrollKey?: string // Reset the card's scroll position when switching views.
    animate?: string // e.g., 'animate-in fade-in duration-300'
    innerPadding?: string // overrides the default inner card padding
    className?: string // extra class names for the inner card container
    outerClassName?: string // extra class names for the outer wrapper container
    pointerEvents?: string // defaults to 'pointer-events-auto' so scrolling works in non-center margins
    outerSpacing?: string // overrides the default outer spacing (e.g., pt-20 sm:pt-28 lg:pt-32)
}

export function PageContainer({
    children,
    alignItems = 'items-center',
    maxWidth = 'max-w-7xl',
    height = 'h-full',
    bg = 'bg-black/40 backdrop-blur-md',
    gap = 'gap-6',
    overflow = 'overflow-y-auto custom-scrollbar',
    scrollKey,
    animate = 'animate-in fade-in duration-300',
    innerPadding = 'p-3 sm:p-6',
    className = '',
    outerClassName = '',
    pointerEvents = 'pointer-events-auto',
    outerSpacing = 'p-1 sm:p-2 lg:p-3 pt-20 sm:pt-28 lg:pt-32'
}: PageContainerProps) {
    const innerRef = useRef<HTMLDivElement>(null)

    useLayoutEffect(() => {
        if (scrollKey !== undefined && innerRef.current) innerRef.current.scrollTop = 0
    }, [scrollKey])

    const handleOuterWheel = (e: React.WheelEvent<HTMLDivElement>) => {
        const inner = innerRef.current
        if (!inner) return
        const target = e.target as Node | null
        // Ignore wheel events bubbled across React portals (e.g., modal dialogs/drawers mounted in document.body).
        if (!target || !e.currentTarget.contains(target)) return

        // If the inner card is the scrollable container and the mouse wheel event occurred in the non-center margin, forward the scroll to it
        if (inner.scrollHeight > inner.clientHeight && !inner.contains(target)) {
            inner.scrollTop += e.deltaY
        }
    }

    return (
        <div
            onWheel={handleOuterWheel}
            className={`absolute inset-0 z-10 flex justify-center box-border overflow-y-auto overflow-x-hidden ${pointerEvents} ${alignItems} ${outerSpacing} ${outerClassName}`}
        >
            <div
                ref={innerRef}
                className={`w-full ${maxWidth} ${height} flex flex-col border border-white/10 pointer-events-auto text-white ${bg} ${innerPadding} ${gap} ${overflow} ${animate} ${className}`}
            >
                {children}
            </div>
        </div>
    )
}

