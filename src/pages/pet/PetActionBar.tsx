import { useId, useMemo, useRef, useState } from 'react'
import type { ExpressionId } from '@entropydrop/voxel-pet/workshop'
import type { PetLocale } from './petLocaleHelpers'
import type { PetSpecies } from '../../utils/petRoute'
import { PetSvgIcon } from './PetSvgIcon'
import { useToolbarFocusGroupFallback } from './useFocusGroupFallback'

export type PetOptionTuple = readonly [id: string, defaultLabel: string, symbol?: string]

const ACTION_CATEGORIES: ReadonlyArray<{
    key: keyof PetLocale['actions']['categories']
    ids: readonly string[]
}> = [
    { key: 'movement', ids: ['walk', 'run', 'spin', 'stalk', 'bat', 'happy', 'roll', 'dig', 'sniff'] },
    { key: 'daily', ids: ['idle', 'sit', 'loaf', 'sleep', 'eat', 'pant', 'groom', 'stretch', 'yawn', 'scratch', 'shakeoff', 'sneeze'] },
    { key: 'interactive', ids: ['shake', 'beg', 'knead', 'listen', 'tilt', 'bow', 'belly', 'grab'] },
    { key: 'expressive', ids: ['bark', 'howl', 'guilty', 'playdead'] },
]

const EXPRESSION_CATEGORIES: ReadonlyArray<{
    key: keyof PetLocale['expressions']['categories']
    ids: readonly string[]
}> = [
    { key: 'mode', ids: ['auto', 'normal'] },
    { key: 'joy', ids: ['happy', 'grin', 'sparkle', 'love', 'wink'] },
    { key: 'mood', ids: ['teary', 'shy', 'surprised', 'sleepy', 'smug'] },
    { key: 'playful', ids: ['angry', 'dizzy'] },
]

const FIXED_ACTION_SHORTCUTS = new Set(['idle', 'walk'])
const FIXED_EXPRESSION_SHORTCUTS = new Set(['auto', 'normal', 'happy', 'sparkle', 'love'])

export interface PetMotion {
    id: string
    playing: boolean
}

interface PetActionBarProps {
    species: PetSpecies
    petT: PetLocale
    canvasId: string
    animationOptions: ReadonlyArray<PetOptionTuple>
    expressionOptions: ReadonlyArray<PetOptionTuple>
    motion: PetMotion
    activeExpression: ExpressionId
    disabled: boolean
    getIconMarkup: (symbol: string) => string
    onSelectAnimation: (id: string) => void
    onSelectExpression: (id: ExpressionId) => void
}

export function PetActionBar({
    species,
    petT,
    canvasId,
    animationOptions,
    expressionOptions,
    motion: { id: activeAnimation, playing },
    activeExpression,
    disabled,
    getIconMarkup,
    onSelectAnimation,
    onSelectExpression,
}: PetActionBarProps) {
    const motionSelectId = useId()
    const exprSelectId = useId()
    const actionToolbarRef = useRef<HTMLDivElement>(null)
    const exprToolbarRef = useRef<HTMLDivElement>(null)

    const [lastSpecialAnim, setLastSpecialAnim] = useState<{ dog: string; cat: string }>({
        dog: 'tilt',
        cat: 'groom',
    })
    const [lastSpecialExpr, setLastSpecialExpr] = useState<ExpressionId>('angry')

    const animMap = useMemo(
        () => new Map(animationOptions.map(option => [option[0], option])),
        [animationOptions],
    )
    const exprMap = useMemo(
        () => new Map(expressionOptions.map(option => [option[0], option])),
        [expressionOptions],
    )

    const animLabels = species === 'cat' ? petT.cat.animations : petT.dog.animations
    const getAnimLabel = (id: string) => animLabels[id] ?? animMap.get(id)?.[1] ?? id
    const getExprLabel = (id: string) => petT.expressions.items[id] ?? exprMap.get(id)?.[1] ?? id

    const defaultDynamicAnim = animMap.has('groom') ? 'groom' : 'tilt'
    const dynamicAnimId = !FIXED_ACTION_SHORTCUTS.has(activeAnimation) && animMap.has(activeAnimation)
        ? activeAnimation
        : animMap.has(lastSpecialAnim[species])
            ? lastSpecialAnim[species]
            : defaultDynamicAnim

    const dynamicExprId: ExpressionId = !FIXED_EXPRESSION_SHORTCUTS.has(activeExpression) && exprMap.has(activeExpression)
        ? activeExpression
        : exprMap.has(lastSpecialExpr)
            ? lastSpecialExpr
            : 'angry'

    const playShortcuts = useMemo(
        () => ['idle', 'walk', dynamicAnimId].filter(id => animMap.has(id)),
        [animMap, dynamicAnimId],
    )
    const exprGroupShortcuts = useMemo<ExpressionId[]>(
        () => (['happy', 'sparkle', 'love', dynamicExprId] as ExpressionId[]).filter(id => exprMap.has(id)),
        [exprMap, dynamicExprId],
    )

    const actionGroups = useMemo(() => {
        const seen = new Set<string>()
        const grouped = ACTION_CATEGORIES.map(({ key, ids }) => {
            const available = ids.filter(id => {
                if (!animMap.has(id) || seen.has(id)) return false
                seen.add(id)
                return true
            })
            return { key, label: petT.actions.categories[key], ids: available }
        }).filter(group => group.ids.length > 0)

        const extras = animationOptions.map(([id]) => id).filter(id => !seen.has(id))
        if (extras.length > 0) {
            grouped.push({ key: 'daily', label: petT.actions.allLabel, ids: extras })
        }
        return grouped
    }, [animMap, animationOptions, petT.actions.allLabel, petT.actions.categories])

    const expressionGroups = useMemo(() => {
        const seen = new Set<string>()
        const grouped = EXPRESSION_CATEGORIES.map(({ key, ids }) => {
            const available = ids.filter(id => {
                if (!exprMap.has(id) || seen.has(id)) return false
                seen.add(id)
                return true
            })
            return { key, label: petT.expressions.categories[key], ids: available }
        }).filter(group => group.ids.length > 0)

        const extras = expressionOptions.map(([id]) => id).filter(id => !seen.has(id))
        if (extras.length > 0) {
            grouped.push({ key: 'mode', label: petT.expressions.allLabel, ids: extras })
        }
        return grouped
    }, [exprMap, expressionOptions, petT.expressions.allLabel, petT.expressions.categories])

    const handleSelectAnim = (id: string) => {
        if (disabled || !animMap.has(id)) return
        if (!FIXED_ACTION_SHORTCUTS.has(id)) {
            setLastSpecialAnim(prev => (prev[species] === id ? prev : { ...prev, [species]: id }))
        }
        onSelectAnimation(id)
    }

    const handleSelectExpr = (id: string) => {
        if (disabled || !exprMap.has(id)) return
        const exprId = id as ExpressionId
        if (!FIXED_EXPRESSION_SHORTCUTS.has(exprId)) {
            setLastSpecialExpr(exprId)
        }
        onSelectExpression(exprId)
    }

    useToolbarFocusGroupFallback(actionToolbarRef, `${species}:${playShortcuts.join(',')}`)
    useToolbarFocusGroupFallback(exprToolbarRef, `${species}:${exprGroupShortcuts.join(',')}`)

    return (
        <div className="flex flex-col border-t border-white/10 bg-[#0d0d0f]">
            {/* Animation row */}
            <div
                role="group"
                aria-label={petT.actions.groupLabel}
                className="pet-motion-row"
            >
                <div className="flex items-center gap-2 min-w-0">
                    <label
                        htmlFor={motionSelectId}
                        className="text-[11px] text-white/60 shrink-0"
                    >
                        {petT.actions.allLabel}
                    </label>
                    <select
                        id={motionSelectId}
                        value={activeAnimation}
                        disabled={disabled}
                        aria-controls={canvasId}
                        onChange={event => handleSelectAnim(event.target.value)}
                        className="pet-select"
                    >
                        {actionGroups.map(group => (
                            <optgroup key={`${group.key}-${group.label}`} label={group.label}>
                                {group.ids.map(id => (
                                    <option key={id} value={id}>
                                        {getAnimLabel(id)}
                                    </option>
                                ))}
                            </optgroup>
                        ))}
                    </select>
                </div>

                <div
                    ref={actionToolbarRef}
                    role="toolbar"
                    aria-label={petT.actions.quickLabel}
                    aria-controls={canvasId}
                    {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
                    className="flex flex-wrap items-center gap-1.5"
                >
                    {playShortcuts.map(id => {
                        const symbol = animMap.get(id)?.[2]
                        return (
                            <button
                                key={id}
                                type="button"
                                className="pet-tool-btn"
                                title={getAnimLabel(id)}
                                aria-pressed={playing && activeAnimation === id}
                                aria-disabled={disabled ? 'true' : undefined}
                                onClick={() => handleSelectAnim(id)}
                            >
                                {symbol && <PetSvgIcon markup={getIconMarkup(symbol)} />}
                                <span>{getAnimLabel(id)}</span>
                            </button>
                        )
                    })}
                </div>
            </div>

            {/* Expression row */}
            <div
                role="group"
                aria-label={petT.expressions.groupLabel}
                className="pet-motion-row border-t border-white/10"
            >
                <div className="flex items-center gap-2 min-w-0">
                    <label
                        htmlFor={exprSelectId}
                        className="text-[11px] text-white/60 shrink-0"
                    >
                        {petT.expressions.allLabel}
                    </label>
                    <select
                        id={exprSelectId}
                        value={activeExpression}
                        disabled={disabled}
                        aria-controls={canvasId}
                        onChange={event => handleSelectExpr(event.target.value)}
                        className="pet-select"
                    >
                        {expressionGroups.map(group => (
                            <optgroup key={`${group.key}-${group.label}`} label={group.label}>
                                {group.ids.map(id => (
                                    <option key={id} value={id}>
                                        {getExprLabel(id)}
                                    </option>
                                ))}
                            </optgroup>
                        ))}
                    </select>
                </div>

                <div
                    ref={exprToolbarRef}
                    role="toolbar"
                    aria-label={petT.expressions.quickLabel}
                    aria-controls={canvasId}
                    {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
                    className="flex flex-wrap items-center gap-1.5"
                >
                    {exprMap.has('auto') && (
                        <>
                            <button
                                type="button"
                                className="pet-tool-btn"
                                title={getExprLabel('auto')}
                                aria-pressed={activeExpression === 'auto'}
                                aria-disabled={disabled ? 'true' : undefined}
                                onClick={() => handleSelectExpr('auto')}
                            >
                                {exprMap.get('auto')?.[2] && (
                                    <PetSvgIcon markup={getIconMarkup(exprMap.get('auto')![2]!)} />
                                )}
                                <span>{getExprLabel('auto')}</span>
                            </button>
                            <span role="separator" aria-orientation="vertical" className="pet-toolbar-sep" />
                        </>
                    )}
                    <div
                        role="group"
                        aria-label={petT.expressions.pixelGroupLabel}
                        className="flex flex-wrap items-center gap-1.5"
                    >
                        {exprGroupShortcuts.map(id => {
                            const symbol = exprMap.get(id)?.[2]
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    className="pet-tool-btn"
                                    title={getExprLabel(id)}
                                    aria-pressed={activeExpression === id}
                                    aria-disabled={disabled ? 'true' : undefined}
                                    onClick={() => handleSelectExpr(id)}
                                >
                                    {symbol && <PetSvgIcon markup={getIconMarkup(symbol)} />}
                                    <span>{getExprLabel(id)}</span>
                                </button>
                            )
                        })}
                    </div>
                </div>
            </div>
        </div>
    )
}
