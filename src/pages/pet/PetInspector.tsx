import { useEffect, useId, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '@iconify/react'
import { formatPetTemplate, type PetLocale } from './petLocaleHelpers'
import type { PetSpecies } from '../../utils/petRoute'
import { PetColorInput } from './PetColorInput'
import { PetSvgIcon } from './PetSvgIcon'
import { hasNativeFocusGroup } from './useFocusGroupFallback'

export interface PetOptionGroupSpec {
    readonly key: string
    readonly label: string
    readonly items: ReadonlyArray<readonly [value: string, defaultLabel: string, symbol?: string]>
}

export interface PetInspectorTabSpec {
    readonly id: string
    readonly label: string
    readonly icon: string
    readonly groups: ReadonlyArray<PetOptionGroupSpec>
    readonly includeScaleSliders?: boolean
}

export interface PetFieldOverride {
    readonly hidden?: boolean
    readonly defaultValue?: string
    readonly displayValue?: string
    readonly legend?: string
    readonly hint?: string
    readonly action?: ReactNode
}

interface PetInspectorProps {
    species: PetSpecies
    petT: PetLocale
    pet: object
    tabs: ReadonlyArray<PetInspectorTabSpec>
    activeTabId: string
    onSelectTab: (tabId: string) => void
    getIconMarkup: (symbol: string) => string
    fieldOverrides: Readonly<Record<string, PetFieldOverride>>
    photoTool?: ReactNode
    coatTools?: ReactNode
    legacyScale?: boolean
    onToggleLegacyScale?: (checked: boolean) => void
    onSelectOption: (key: string, value: string) => void
    onPreviewEdit: (key: string, value: string | number) => void
    onCommitEdit: () => void
    onReset: () => void
}

const HEX_COLOR = /^#[a-f\d]{6}$/i

export function PetInspector({
    species,
    petT,
    pet,
    tabs,
    activeTabId,
    onSelectTab,
    getIconMarkup,
    fieldOverrides,
    photoTool,
    coatTools,
    legacyScale = false,
    onToggleLegacyScale,
    onSelectOption,
    onPreviewEdit,
    onCommitEdit,
    onReset,
}: PetInspectorProps) {
    const uid = useId()
    const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const panelRefs = useRef<Record<string, HTMLDivElement | null>>({})
    const nativeFocusGroup = hasNativeFocusGroup()

    const petRecord = pet as Record<string, unknown>
    const speciesLocale = species === 'cat' ? petT.cat : petT.dog
    const bodyScale = typeof petRecord.bodyScale === 'number' ? petRecord.bodyScale : 100
    const legScale = typeof petRecord.legScale === 'number' ? petRecord.legScale : 100

    // Sync active tab when browser Find-in-Page reveals a hidden="until-found" panel.
    useEffect(() => {
        const cleanups: Array<() => void> = []
        for (const tab of tabs) {
            const panel = panelRefs.current[tab.id]
            if (!panel) continue
            const onBeforeMatch = () => onSelectTab(tab.id)
            panel.addEventListener('beforematch', onBeforeMatch)
            cleanups.push(() => panel.removeEventListener('beforematch', onBeforeMatch))
        }
        return () => {
            for (const cleanup of cleanups) cleanup()
        }
    }, [tabs, onSelectTab])

    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
        if (nativeFocusGroup) return
        if (event.altKey || event.ctrlKey || event.metaKey) return
        let nextIndex = -1
        if (event.key === 'Home') nextIndex = 0
        else if (event.key === 'End') nextIndex = tabs.length - 1
        else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            const rtl = typeof getComputedStyle === 'function' &&
                getComputedStyle(event.currentTarget).direction === 'rtl'
            const delta = event.key === 'ArrowRight' ? (rtl ? -1 : 1) : (rtl ? 1 : -1)
            nextIndex = (currentIndex + delta + tabs.length) % tabs.length
        }
        if (nextIndex < 0) return
        event.preventDefault()
        const nextTab = tabs[nextIndex]
        onSelectTab(nextTab.id)
        tabRefs.current[nextTab.id]?.focus()
    }

    const bodySliderId = `${uid}-body-scale`
    const legSliderId = `${uid}-leg-scale`
    const legacyScaleId = `${uid}-legacy-scale`

    return (
        <section key={species} className="pet-inspector flex flex-col border border-white/10 bg-[#0d0d0f] min-w-0">
            {/* Header */}
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-white/10">
                <div className="flex items-center gap-2 min-w-0 me-auto">
                    <Icon icon="pixelarticons:sliders" aria-hidden="true" className="text-[#71bc56] text-base shrink-0" />
                    <h2 className="m-0 text-sm font-semibold text-white">{petT.inspector.title}</h2>
                </div>
                {photoTool}
                <button
                    type="button"
                    onClick={onReset}
                    title={petT.toolbar.resetTitle}
                    className="pet-tool-btn pet-reset"
                >
                    <Icon icon="pixelarticons:reload" aria-hidden="true" className="text-xs" />
                    <span>{petT.toolbar.reset}</span>
                </button>
            </div>

            {/* Tablist */}
            <div
                role="tablist"
                aria-label={petT.inspector.tabsLabel}
                {...({ focusgroup: 'tablist nomemory' } as Record<string, string>)}
                className="pet-tablist"
            >
                {tabs.map((tab, index) => {
                    const selected = tab.id === activeTabId
                    const tabDomId = `${uid}-tab-${tab.id}`
                    return (
                        <button
                            key={tab.id}
                            ref={el => { tabRefs.current[tab.id] = el }}
                            id={tabDomId}
                            type="button"
                            role="tab"
                            aria-controls={`${uid}-panel-${tab.id}`}
                            aria-selected={selected}
                            tabIndex={nativeFocusGroup ? undefined : (selected ? 0 : -1)}
                            {...(selected ? ({ focusgroupstart: '' } as Record<string, string>) : {})}
                            onClick={() => onSelectTab(tab.id)}
                            onFocus={() => {
                                if (nativeFocusGroup && !selected) onSelectTab(tab.id)
                            }}
                            onKeyDown={event => handleTabKeyDown(event, index)}
                            className="pet-tab"
                        >
                            <Icon icon={tab.icon} aria-hidden="true" className="text-sm shrink-0" />
                            <span>{tab.label}</span>
                        </button>
                    )
                })}
            </div>

            {/* Tabpanels: no padding/borders/gap on [role="tabpanel"] so hidden="until-found" leaves zero empty strips */}
            <div className="pet-tabpanel-stack">
                {tabs.map(tab => {
                    const selected = tab.id === activeTabId
                    const tabDomId = `${uid}-tab-${tab.id}`
                    return (
                        <div
                            key={tab.id}
                            id={`${uid}-panel-${tab.id}`}
                            ref={el => {
                                panelRefs.current[tab.id] = el
                                // React serializes hidden as a boolean attribute. Set its
                                // searchable value on the element for supporting browsers.
                                if (el && !selected) el.setAttribute('hidden', 'until-found')
                            }}
                            role="tabpanel"
                            aria-labelledby={tabDomId}
                            hidden={!selected}
                            className="pet-tabpanel"
                        >
                            <div className="pet-tabpanel-inner flex flex-col gap-4">
                                {tab.id === 'coat' && coatTools}
                                {tab.groups.map(group => {
                                    const override = fieldOverrides[group.key]
                                    if (override?.hidden) return null
                                    // Shared settings use one pet value but separate radio groups in each tab.
                                    const fieldId = `${uid}-${tab.id}-${group.key}`
                                    const legendId = override?.action ? `${fieldId}-legend` : undefined
                                    const isColor = group.items[0]?.[0]?.startsWith('#') ?? false
                                    const currentValue = String(override?.displayValue ?? petRecord[group.key] ?? override?.defaultValue ?? '')
                                    const legendText = override?.legend ?? speciesLocale.groups[group.key] ?? group.label
                                    const optionLabels = speciesLocale.options[group.key] ?? {}
                                    const hintText = override?.hint
                                    const hintId = hintText ? `${fieldId}-hint` : undefined
                                    const matchedSwatch = group.items.some(([val]) => val === currentValue)
                                    const isCustomHex = isColor && HEX_COLOR.test(currentValue)
                                    const customPickerSelected = isCustomHex && !matchedSwatch
                                    const customColorLabel = formatPetTemplate(petT.inspector.customColor, { label: legendText })

                                    return (
                                        <fieldset key={group.key} aria-labelledby={legendId} className="m-0 p-0 border-0 min-w-0">
                                            <legend className="w-full p-0 mb-2 text-xs font-semibold text-white/90">
                                                {override?.action ? (
                                                    <span className="flex flex-wrap items-center justify-between gap-2">
                                                        <span id={legendId}>{legendText}</span>
                                                        {override.action}
                                                    </span>
                                                ) : legendText}
                                            </legend>

                                            {isColor ? (
                                                <div className="pet-swatch-row">
                                                    {group.items.map(([value, fallbackLabel], idx) => {
                                                        const inputId = `${fieldId}-${idx}`
                                                        const itemLabel = optionLabels[value] ?? fallbackLabel
                                                        const checked = currentValue === value
                                                        const swatchStyle = {
                                                            '--pet-swatch': value === 'odd'
                                                                ? 'linear-gradient(135deg, #48a3f0 50%, #eca62b 50%)'
                                                                : value,
                                                        } as CSSProperties

                                                        return (
                                                            <div key={value} className="relative">
                                                                <input
                                                                    id={inputId}
                                                                    type="radio"
                                                                    name={fieldId}
                                                                    value={value}
                                                                    checked={checked}
                                                                    aria-describedby={hintId}
                                                                    onChange={() => onSelectOption(group.key, value)}
                                                                    className="pet-choice-input pet-sr-only"
                                                                />
                                                                {value === 'auto' ? (
                                                                    <label htmlFor={inputId} className="pet-choice-label pet-swatch-auto">
                                                                        {itemLabel}
                                                                    </label>
                                                                ) : (
                                                                    <label
                                                                        htmlFor={inputId}
                                                                        title={itemLabel}
                                                                        style={swatchStyle}
                                                                        className="pet-swatch-label"
                                                                    >
                                                                        <span className="pet-swatch-chip" aria-hidden="true" />
                                                                        <span className="pet-sr-only">{itemLabel}</span>
                                                                        <span className="pet-swatch-check" aria-hidden="true">
                                                                            <Icon icon="pixelarticons:check" className="text-[11px]" />
                                                                        </span>
                                                                    </label>
                                                                )}
                                                            </div>
                                                        )
                                                    })}

                                                    <label
                                                        htmlFor={`${fieldId}-custom`}
                                                        title={customColorLabel}
                                                        style={isCustomHex ? ({ '--pet-swatch': currentValue } as CSSProperties) : undefined}
                                                        className={`pet-color-picker ${customPickerSelected ? 'is-custom-selected' : ''}`.trim()}
                                                    >
                                                        <span className="pet-swatch-chip" aria-hidden="true" />
                                                        <span className="pet-sr-only">{customColorLabel}</span>
                                                        <PetColorInput
                                                            id={`${fieldId}-custom`}
                                                            value={isCustomHex ? currentValue : '#888888'}
                                                            onPreview={color => onPreviewEdit(group.key, color)}
                                                            onCommit={onCommitEdit}
                                                        />
                                                    </label>
                                                </div>
                                            ) : (
                                                <div
                                                    className="pet-choice-grid"
                                                    data-count={group.items.length}
                                                >
                                                    {group.items.map(([value, fallbackLabel, symbol], idx) => {
                                                        const inputId = `${fieldId}-${idx}`
                                                        const itemLabel = optionLabels[value] ?? fallbackLabel
                                                        const checked = currentValue === value
                                                        return (
                                                            <div key={value} className="pet-choice">
                                                                <input
                                                                    id={inputId}
                                                                    type="radio"
                                                                    name={fieldId}
                                                                    value={value}
                                                                    checked={checked}
                                                                    aria-describedby={hintId}
                                                                    onChange={() => onSelectOption(group.key, value)}
                                                                    className="pet-choice-input pet-sr-only"
                                                                />
                                                                <label
                                                                    htmlFor={inputId}
                                                                    className={`pet-choice-label ${symbol ? 'has-icon' : ''}`.trim()}
                                                                >
                                                                    {symbol && <PetSvgIcon markup={getIconMarkup(symbol)} />}
                                                                    <span>{itemLabel}</span>
                                                                </label>
                                                            </div>
                                                        )
                                                    })}
                                                </div>
                                            )}

                                            {hintText && (
                                                <p id={hintId} className="mt-1.5 mb-0 text-[11px] leading-relaxed text-white/60">
                                                    {hintText}
                                                </p>
                                            )}
                                        </fieldset>
                                    )
                                })}

                                {tab.includeScaleSliders && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 border-t border-white/10 pt-3.5">
                                        <div className="min-w-0">
                                            <div className="flex items-center justify-between gap-2 text-xs">
                                                <label htmlFor={bodySliderId} className="font-semibold text-white/90">
                                                    {petT.inspector.sliders.bodyScale}
                                                </label>
                                                <output
                                                    htmlFor={bodySliderId}
                                                    aria-live="off"
                                                    className="border border-[#71bc56]/35 bg-[#3c8527]/20 px-1.5 py-0.5 text-[11px] text-[#a6df7a]"
                                                >
                                                    {bodyScale}%
                                                </output>
                                            </div>
                                            <input
                                                id={bodySliderId}
                                                type="range"
                                                min={70}
                                                max={145}
                                                step={5}
                                                value={bodyScale}
                                                aria-valuetext={`${bodyScale}%`}
                                                style={{
                                                    '--attr-min': 70,
                                                    '--attr-max': 145,
                                                    '--control-value': bodyScale,
                                                } as CSSProperties}
                                                onChange={event => onPreviewEdit('bodyScale', Number(event.target.value))}
                                                onPointerUp={onCommitEdit}
                                                onKeyUp={onCommitEdit}
                                                onBlur={onCommitEdit}
                                                className="pet-range"
                                            />
                                            <div className="flex justify-between text-[10px] text-white/50" aria-hidden="true">
                                                <span>{petT.inspector.sliders.bodySlim}</span>
                                                <span>{petT.inspector.sliders.bodyPlump}</span>
                                            </div>
                                        </div>

                                        <div className="min-w-0">
                                            <div className="flex items-center justify-between gap-2 text-xs">
                                                <label htmlFor={legSliderId} className="font-semibold text-white/90">
                                                    {petT.inspector.sliders.legScale}
                                                </label>
                                                <output
                                                    htmlFor={legSliderId}
                                                    aria-live="off"
                                                    className="border border-[#71bc56]/35 bg-[#3c8527]/20 px-1.5 py-0.5 text-[11px] text-[#a6df7a]"
                                                >
                                                    {legScale}%
                                                </output>
                                            </div>
                                            <input
                                                id={legSliderId}
                                                type="range"
                                                min={55}
                                                max={155}
                                                step={5}
                                                value={legScale}
                                                aria-valuetext={`${legScale}%`}
                                                style={{
                                                    '--attr-min': 55,
                                                    '--attr-max': 155,
                                                    '--control-value': legScale,
                                                } as CSSProperties}
                                                onChange={event => onPreviewEdit('legScale', Number(event.target.value))}
                                                onPointerUp={onCommitEdit}
                                                onKeyUp={onCommitEdit}
                                                onBlur={onCommitEdit}
                                                className="pet-range"
                                            />
                                            <div className="flex justify-between text-[10px] text-white/50" aria-hidden="true">
                                                <span>{petT.inspector.sliders.legShort}</span>
                                                <span>{petT.inspector.sliders.legLong}</span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                })}
            </div>

            {onToggleLegacyScale && (
                <label htmlFor={legacyScaleId} className="flex items-center gap-2 border-t border-white/10 bg-black/25 px-4 py-3 text-xs text-white/85 cursor-pointer">
                    <input
                        id={legacyScaleId}
                        type="checkbox"
                        checked={legacyScale}
                        onChange={event => onToggleLegacyScale(event.target.checked)}
                        className="h-4 w-4 accent-[#4ea632] cursor-pointer"
                    />
                    <span>{petT.toolbar.legacyScaleLabel}</span>
                </label>
            )}
        </section>
    )
}
