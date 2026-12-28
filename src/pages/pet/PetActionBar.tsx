import './petActionBar.css'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { ExpressionId, ExpressionOptionTuple } from '@entropydrop/voxel-pet/workshop'
import type { PetLocale } from './petLocaleHelpers'
import type { PetSpecies } from '../../utils/petRoute'
import { PetSvgIcon } from './PetSvgIcon'
import { useToolbarFocusGroupFallback } from './useFocusGroupFallback'

export type PetOptionTuple<Id extends string = string> = readonly [id: Id, defaultLabel: string, symbol: string]

export interface PetMotion {
    id: string
    playing: boolean
}

interface PreviewControls {
    canvasId: string
    disabled: boolean
    getIconMarkup: (symbol: string) => string
}

interface PetActionBarProps extends PreviewControls {
    species: PetSpecies
    petT: PetLocale
    animationOptions: ReadonlyArray<PetOptionTuple>
    expressionOptions: ReadonlyArray<ExpressionOptionTuple>
    motion: PetMotion
    activeExpression: ExpressionId
    onSelectAnimation: (id: string) => void
    onSelectExpression: (id: ExpressionId) => void
}

interface OptionRowProps<Id extends string> extends PreviewControls {
    copy: PetLocale['actions']
    options: ReadonlyArray<PetOptionTuple<Id>>
    labels: Readonly<Record<string, string>>
    selected: Id
    playing?: boolean
    onSelect: (id: Id) => void
}

function OptionRow<Id extends string>({
    copy, options, labels, selected, playing = true, onSelect, disabled, canvasId, getIconMarkup,
}: OptionRowProps<Id>) {
    const id = useId()
    const strip = useRef<HTMLDivElement>(null)
    const current = useRef<HTMLButtonElement>(null)
    const [edges, setEdges] = useState({ start: true, end: false })
    useToolbarFocusGroupFallback(strip, id)

    // Reveal the saved choice on a species switch without scrolling the page or the other row.
    useLayoutEffect(() => {
        const bar = strip.current
        const button = current.current
        if (!bar || !button) return
        const left = button.offsetLeft
        const right = left + button.offsetWidth
        if (left < bar.scrollLeft || right > bar.scrollLeft + bar.clientWidth) {
            bar.scrollLeft = (left + right - bar.clientWidth) / 2
        }
    }, [selected])

    useLayoutEffect(() => {
        const bar = strip.current
        if (!bar) return
        const update = () => {
            const start = bar.scrollLeft < 1
            const end = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1
            setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end })
        }
        update()
        const observer = window.ResizeObserver && new ResizeObserver(update)
        observer?.observe(bar)
        bar.addEventListener('scroll', update)
        return () => {
            observer?.disconnect()
            bar.removeEventListener('scroll', update)
        }
    }, [labels])

    function scrollPage(direction: number) {
        const bar = strip.current
        if (bar) bar.scrollBy({ left: direction * bar.clientWidth * 0.85 })
    }

    return (
        <div className="pet-motion-row">
            <div className="pet-motion-caption">
                <span>{copy.label}</span>
                <div className="pet-scroll-buttons">
                    <button type="button" aria-controls={id} aria-label={copy.previous}
                        disabled={edges.start} onClick={() => scrollPage(-1)}>
                        <Icon icon="pixelarticons:chevron-left" aria-hidden="true" />
                    </button>
                    <button type="button" aria-controls={id} aria-label={copy.next}
                        disabled={edges.end} onClick={() => scrollPage(1)}>
                        <Icon icon="pixelarticons:chevron-right" aria-hidden="true" />
                    </button>
                </div>
            </div>
            <div
                ref={strip}
                id={id}
                role="toolbar"
                aria-label={copy.groupLabel}
                aria-controls={canvasId}
                {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
                className="pet-motion-strip"
            >
                {options.map(([value, fallback, symbol]) => (
                    <button
                        key={value}
                        ref={value === selected ? current : undefined}
                        type="button"
                        value={value}
                        className="pet-tool-btn"
                        aria-pressed={playing && value === selected}
                        aria-disabled={disabled || undefined}
                        onClick={() => { if (!disabled) onSelect(value) }}
                    >
                        <PetSvgIcon markup={getIconMarkup(symbol)} />
                        <span>{labels[value] ?? fallback}</span>
                    </button>
                ))}
            </div>
        </div>
    )
}

export function PetActionBar({
    species, petT, animationOptions, expressionOptions, motion, activeExpression,
    onSelectAnimation, onSelectExpression, ...controls
}: PetActionBarProps) {
    return (
        <div className="pet-action-rows">
            <OptionRow
                {...controls}
                copy={petT.actions}
                options={[['auto', petT.expressions.items.auto, 'expr-auto'] as const, ...animationOptions]}
                labels={petT[species].animations}
                selected={motion.id}
                playing={motion.playing}
                onSelect={onSelectAnimation}
            />
            <OptionRow
                {...controls}
                copy={petT.expressions}
                options={expressionOptions}
                labels={petT.expressions.items}
                selected={activeExpression}
                onSelect={onSelectExpression}
            />
        </div>
    )
}
