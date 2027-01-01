import './pet/petWorkshop.css'
import { PET_SHORT_NAME } from '../constants/petBrand'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import {
    ANIMATION_OPTIONS as DOG_ANIMATION_OPTIONS,
    COAT_OPTIONS as DOG_COAT_OPTIONS,
    OPTIONAL_SHAPES as DOG_STYLES,
    SHAPE_OPTIONS as DOG_SHAPE_OPTIONS,
    exportDogGLB,
    icon as dogIcon,
    presetDog,
    randomDog,
    selectOption as selectDogOption,
    shoulderHeightCm,
    usesTrim,
    type DogConfig,
} from '@entropydrop/voxel-pet/dog'
import {
    ANIMATION_OPTIONS as CAT_ANIMATION_OPTIONS,
    COAT_OPTIONS as CAT_COAT_OPTIONS,
    OPTIONAL_COLORS as CAT_REGION_COLORS,
    OPTIONAL_PATTERNS as CAT_PATTERNS,
    SHAPE_OPTIONS as CAT_SHAPE_OPTIONS,
    distinctColors,
    encodeCatGLB,
    icon as catIcon,
    presetCat,
    randomCat,
    type CatConfig,
} from '@entropydrop/voxel-pet/cat'
import {
    EXPRESSION_OPTIONS,
    type ExpressionId,
    type StageTheme,
    type WorkshopHandle,
} from '@entropydrop/voxel-pet/workshop'
import { PageContainer } from '../components/PageContainer'
import type { ReactNode } from 'react'
import type { PetHost } from './pet/petHost'
import {
    applyHistoryEdit,
    withPhotoJob,
    photoJob,
    canRedo,
    canUndo,
    commitHistoryDraft,
    createHistoryState,
    previewHistoryDraft,
    redoHistory,
    samePetConfig,
    undoHistory,
    type PetHistoryState,
} from './pet/petHistory'
import type { PetLocale } from './pet/petLocaleHelpers'
import { resolveSpeciesFromLocation, speciesPath, type PetSpecies } from '../utils/petRoute'
import { loadSavedCat, loadSavedDog, migrateSavedPet, saveSavedCat, saveSavedDog } from './pet/petStorage'
import { PetViewportStage, type PetConfigUnion } from './pet/PetViewportStage'
import { PetSvgIcon } from './pet/PetSvgIcon'
import { PetFiles } from './pet/PetFiles'
import { PetPhoto } from './pet/PetPhoto'
import { PetCoatEditor } from './pet/PetCoatEditor'
import { hasCoatPixel } from './pet/dogCoat'
import type { ApplyPhoto, PetProject } from './pet/petProject'
import {
    PetInspector,
    type PetFieldOverride,
    type PetInspectorTabSpec,
    type PetOptionGroupSpec,
} from './pet/PetInspector'

const BACKDROP_ORDER: readonly StageTheme[] = ['teal', 'light', 'dark']

// Keep the desktop pickup clip out of the web preview.
const MOTIONS = {
    dog: DOG_ANIMATION_OPTIONS.filter(([id]) => id !== 'none' && id !== 'grab'),
    cat: CAT_ANIMATION_OPTIONS.filter(([id]) => id !== 'none'),
}

const DOG_FIELD_MAP = new Map<string, PetOptionGroupSpec>(
    [...DOG_SHAPE_OPTIONS, ...DOG_COAT_OPTIONS].map(group => [group.key, group]),
)

function pickDogGroups(keys: readonly string[]): PetOptionGroupSpec[] {
    return keys
        .map(key => DOG_FIELD_MAP.get(key))
        .filter((group): group is PetOptionGroupSpec => Boolean(group))
}

const DOG_SHAPE_PANEL_GROUPS = pickDogGroups(['head', 'ears', 'fur', 'body', 'tail'])
const DOG_COAT_PANEL_GROUPS = pickDogGroups(['pattern', 'coat', 'accent', 'trim'])
const DOG_FACE_PANEL_GROUPS = pickDogGroups([
    'head', 'muzzle', 'eyeMode', 'eyes', 'leftEye', 'nose', 'accessory', 'accessoryColor',
])

export function PetWorkshop({ current, host, onInteraction, seo, footer, initialProject, accountTools, photoTool, compactSpecies }: {
    current: { pet: PetLocale, fontClass: string }
    host?: PetHost
    onInteraction?: (
        event: 'pet_motion' | 'pet_expression' | 'pet_workshop' | 'pet_edit' | 'pet_preview_failed' | 'pet_export',
        properties: Record<string, string>,
    ) => void
    initialProject?: PetProject
    compactSpecies?: boolean
    photoTool?: (apply: ApplyPhoto) => ReactNode
    accountTools?: (species: PetSpecies, pet: PetConfigUnion) => ReactNode
    seo?: ReactNode
    footer?: ReactNode
}) {
    const location = useLocation()
    const navigate = useNavigate()
    const species: PetSpecies = resolveSpeciesFromLocation(location.pathname, location.search)
    const petT: PetLocale = current.pet

    const [dogHistory, setDogHistory] = useState<PetHistoryState<DogConfig>>(() =>
        createHistoryState(initialProject?.species === 'dog' ? initialProject.pet : host?.initial.dog ?? loadSavedDog()),
    )
    const [catHistory, setCatHistory] = useState<PetHistoryState<CatConfig>>(() =>
        createHistoryState(initialProject?.species === 'cat' ? initialProject.pet : host?.initial.cat ?? loadSavedCat()),
    )

    const [activeTabBySpecies, setActiveTabBySpecies] = useState<Record<PetSpecies, string>>({
        dog: 'shape',
        cat: 'shape',
    })
    const [motion, setMotion] = useState(() => {
        const playing = typeof window !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        return { dog: { id: 'auto', playing }, cat: { id: 'auto', playing } }
    })
    useEffect(() => {
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
        const pauseAuto = () => {
            if (!preference?.matches) return
            setMotion(prev => ({
                dog: prev.dog.id === 'auto' ? { ...prev.dog, playing: false } : prev.dog,
                cat: prev.cat.id === 'auto' ? { ...prev.cat, playing: false } : prev.cat,
            }))
        }
        preference?.addEventListener?.('change', pauseAuto)
        return () => preference?.removeEventListener?.('change', pauseAuto)
    }, [])
    const [expressionBySpecies, setExpressionBySpecies] = useState<Record<PetSpecies, ExpressionId>>({
        dog: 'auto',
        cat: 'auto',
    })
    const [backdrop, setBackdrop] = useState<StageTheme>('teal')
    const [showGrid, setShowGrid] = useState(false)
    const [trueScale, setTrueScale] = useState(false)
    const [legacyScale, setLegacyScale] = useState(false)
    const [isExporting, setIsExporting] = useState(false)
    const [toastMessage, setToastMessage] = useState('')
    const [dogSaveFailed, setDogSaveFailed] = useState(false)
    const [catSaveFailed, setCatSaveFailed] = useState(false)

    const viewportRef = useRef<WorkshopHandle<PetConfigUnion> | null>(null)
    const toastTimerRef = useRef<number | null>(null)

    const announce = useCallback((message: string) => {
        if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current)
        }
        setToastMessage(message)
        toastTimerRef.current = window.setTimeout(() => {
            setToastMessage('')
            toastTimerRef.current = null
        }, 2600)
    }, [])

    useEffect(() => () => {
        if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current)
        }
    }, [])

    const activeDog = dogHistory.current
    const activeCat = catHistory.current
    const activePet = species === 'cat' ? activeCat : activeDog
    const undoAvailable = species === 'cat' ? canUndo(catHistory) : canUndo(dogHistory)
    const redoAvailable = species === 'cat' ? canRedo(catHistory) : canRedo(dogHistory)

    // Native hosts omit the callback. A draft or automatic import is not a manual edit.
    const visited = useRef<string | null>(null)
    const edited = useRef(new Set<string>())
    const history = species === 'cat' ? catHistory : dogHistory
    useEffect(() => {
        if (!onInteraction) return
        const props = { species, breed: activePet.preset, source: 'workshop' }
        if (visited.current !== species) {
            visited.current = species
            onInteraction('pet_workshop', props)
        }
        if (history.past.length && !history.draft && !edited.current.has(species)
            && (!photoJob(activePet) || history.past.length > 1)) {
            edited.current.add(species)
            onInteraction('pet_edit', props)
        }
    }, [onInteraction, species, activePet, history])

    useEffect(() => {
        if (!host && !initialProject) migrateSavedPet(species)
    }, [host, initialProject, species])

    // Write only the edited pet. An untouched tab must not overwrite another tab's save.
    const savedDog = useRef(activeDog)
    const savedCat = useRef(activeCat)
    const lastSpecies = useRef(host?.initial.species)
    const writeNumber = useRef(0)
    const persist = useEffectEvent((flushDraft = false) => {
        // Editing a cloud save must never replace the browser's independent local draft.
        if (initialProject) return
        if (host) {
            const cat = species === 'cat'
            const saved = cat ? savedCat : savedDog
            const draft = cat ? catHistory.draft : dogHistory.draft
            if (!flushDraft && draft) return
            if (lastSpecies.current === species && saved.current === activePet) return
            saved.current = activePet
            lastSpecies.current = species
            const number = ++writeNumber.current
            const setFailure = cat ? setCatSaveFailed : setDogSaveFailed
            void host.save(species, activePet).then(() => {
                if (number === writeNumber.current) setFailure(false)
            }, () => {
                if (number !== writeNumber.current) return
                lastSpecies.current = undefined
                setFailure(true)
            })
            return
        }
        if ((activeDog !== savedDog.current || dogSaveFailed) && (flushDraft || !dogHistory.draft)) {
            const failed = !saveSavedDog(activeDog)
            if (!failed) savedDog.current = activeDog
            if (dogSaveFailed !== failed) setDogSaveFailed(failed)
        }
        if ((activeCat !== savedCat.current || catSaveFailed) && (flushDraft || !catHistory.draft)) {
            const failed = !saveSavedCat(activeCat)
            if (!failed) savedCat.current = activeCat
            if (catSaveFailed !== failed) setCatSaveFailed(failed)
        }
    })
    useEffect(() => { persist() }, [dogHistory, catHistory, species])

    const commitDraft = useCallback(() => {
        setDogHistory(prev => commitHistoryDraft(prev))
        setCatHistory(prev => commitHistoryDraft(prev))
    }, [])

    useEffect(() => {
        // A page can freeze before React runs a queued state update.
        const flush = () => {
            persist(true)
            commitDraft()
        }
        const handleVisibility = () => {
            if (document.hidden) flush()
        }
        const detach = host?.onFinish(flush)
        window.addEventListener('pointerup', commitDraft)
        window.addEventListener('pointercancel', commitDraft)
        window.addEventListener('pagehide', flush)
        document.addEventListener('visibilitychange', handleVisibility)
        return () => {
            detach?.()
            window.removeEventListener('pointerup', commitDraft)
            window.removeEventListener('pointercancel', commitDraft)
            window.removeEventListener('pagehide', flush)
            document.removeEventListener('visibilitychange', handleVisibility)
            persist(true)
        }
    }, [commitDraft, host])

    const handleUndo = useCallback(() => {
        if (!undoAvailable) return
        if (species === 'cat') setCatHistory(prev => undoHistory(prev))
        else setDogHistory(prev => undoHistory(prev))
        announce(petT.toast.undone)
    }, [species, undoAvailable, announce, petT.toast.undone])

    const handleRedo = useCallback(() => {
        if (!redoAvailable) return
        if (species === 'cat') setCatHistory(prev => redoHistory(prev))
        else setDogHistory(prev => redoHistory(prev))
        announce(petT.toast.redone)
    }, [species, redoAvailable, announce, petT.toast.redone])

    // Keyboard Undo/Redo shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y).
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing || (!event.ctrlKey && !event.metaKey) || event.altKey || event.defaultPrevented) {
                return
            }
            const target = event.target as HTMLElement | null
            if (target instanceof HTMLElement && (
                target.isContentEditable || target.closest('dialog, [role="dialog"], textarea, input:not([type=range],[type=radio],[type=checkbox],[type=color])')
            )) return
            const key = event.key.toLowerCase()
            if (key === 'z' || key === 'y') {
                event.preventDefault()
                if (key === 'y' || event.shiftKey) handleRedo()
                else handleUndo()
            }
        }
        document.addEventListener('keydown', handleKeyDown)
        return () => document.removeEventListener('keydown', handleKeyDown)
    }, [handleUndo, handleRedo])

    const dogShoulderCm = useMemo(
        () => (species === 'dog' ? parseFloat(shoulderHeightCm(activeDog).toFixed(1)) : null),
        [species, activeDog],
    )

    const inspectorTabs = useMemo<PetInspectorTabSpec[]>(() => {
        if (species === 'cat') {
            // Reuse the localized coat swatches. Auto removes the optional override.
            const coat = CAT_COAT_OPTIONS.find(group => group.key === 'coat')!
            const items: PetOptionGroupSpec['items'] = [
                ...coat.items.map(([hex, label]) => [hex, petT.cat.options.coat[hex] ?? label] as const),
                ['auto', petT.cat.options.nose.auto],
            ]
            const regions = CAT_REGION_COLORS.map(key => ({ key, label: petT.cat.groups[key], items }))
            const calicoFace: PetOptionGroupSpec = {
                key: 'calicoFace',
                label: petT.cat.groups.calicoFace,
                items: ['auto', ...CAT_PATTERNS.calicoFace].map(id => [id, petT.cat.options.calicoFace[id]] as const),
            }
            return [
                {
                    id: 'shape',
                    label: petT.inspector.tabs.shape,
                    icon: 'pixelarticons:frame',
                    groups: CAT_SHAPE_OPTIONS,
                    includeScaleSliders: true,
                },
                {
                    id: 'coat',
                    label: petT.inspector.tabs.catCoat,
                    icon: 'pixelarticons:colors-swatch',
                    groups: CAT_COAT_OPTIONS.flatMap(group => group.key === 'pattern' ? [group, calicoFace, ...regions] : [group]),
                },
            ]
        }
        const dogStyle = (key: 'headHeight' | 'bodyLength' | 'faceStyle'): PetOptionGroupSpec => ({
            key,
            label: petT.dog.groups[key],
            items: ['auto', ...DOG_STYLES[key]].map(id => [id, petT.dog.options[key][id]] as const),
        })
        const earStyles = DOG_STYLES.earStyle.map(id => [id, petT.dog.options.ears[id], `ear-${id}`] as const)
        return [
            {
                id: 'shape',
                label: petT.inspector.tabs.shape,
                icon: 'pixelarticons:frame',
                groups: DOG_SHAPE_PANEL_GROUPS.flatMap(group => {
                    if (group.key === 'head') return [group, dogStyle('headHeight')]
                    if (group.key === 'body') return [group, dogStyle('bodyLength')]
                    if (group.key === 'ears') return [{ ...group, items: [...group.items, ...earStyles] }]
                    return [group]
                }),
                includeScaleSliders: true,
            },
            {
                id: 'coat',
                label: petT.inspector.tabs.coat,
                icon: 'pixelarticons:colors-swatch',
                groups: DOG_COAT_PANEL_GROUPS,
            },
            {
                id: 'face',
                label: petT.inspector.tabs.face,
                icon: 'pixelarticons:mood-happy',
                groups: [dogStyle('faceStyle'), ...DOG_FACE_PANEL_GROUPS],
            },
        ]
    }, [species, petT.inspector.tabs, petT.cat, petT.dog])

    const fieldOverrides = useMemo<Record<string, PetFieldOverride>>((): Record<string, PetFieldOverride> => {
        if (species === 'cat') {
            const solid = activeCat.pattern === 'solid'
            const separateFaceColors = ['tabby', 'spotted', 'tuxedo'].includes(activeCat.pattern)
            const tufted = activeCat.ears === 'tufted'
            const ragdoll = presetCat('ragdoll')
            const isRagdoll = samePetConfig(activeCat, ragdoll)
            const patternHint = solid
                ? (tufted ? petT.hints.catSolidTufted : petT.hints.catSolidNoAccent)
                : distinctColors(activeCat.coat, activeCat.accent)
                    ? ''
                    : petT.hints.catLowContrast

            return {
                face: {
                    action: (
                        <button
                            type="button"
                            className="pet-tool-btn"
                            aria-disabled={isRagdoll || undefined}
                            onClick={() => {
                                if (isRagdoll) return
                                viewportRef.current?.prepareRandomize(ragdoll)
                                setCatHistory(prev => applyHistoryEdit(prev, ragdoll))
                                announce(petT.files.opened)
                            }}
                        >
                            {petT.inspector.applyRagdoll}
                        </button>
                    ),
                },
                accent: {
                    hidden: solid && !tufted,
                    legend: solid && tufted ? petT.cat.groups.accentEarTip : petT.cat.groups.accent,
                },
                pattern: {
                    hint: patternHint || undefined,
                },
                calicoFace: {
                    hidden: activeCat.pattern !== 'calico',
                    defaultValue: 'auto',
                },
                bellyColor: {
                    hidden: activeCat.pattern !== 'tabby' && activeCat.pattern !== 'spotted',
                    defaultValue: 'auto',
                },
                pawColor: {
                    hidden: activeCat.pattern !== 'tabby',
                    defaultValue: 'auto',
                },
                backColor: {
                    hidden: activeCat.pattern !== 'tuxedo',
                    defaultValue: 'auto',
                },
                muzzleColor: {
                    hidden: !separateFaceColors,
                    defaultValue: 'auto',
                },
                cheekColor: {
                    hidden: !separateFaceColors,
                    defaultValue: 'auto',
                    legend: activeCat.pattern === 'tuxedo' ? petT.cat.groups.faceBaseColor : petT.cat.groups.cheekColor,
                },
                accessoryColor: {
                    hidden: activeCat.accessory === 'none',
                },
            }
        }

        const split = activeDog.eyeMode === 'split'
        const sameColors = activeDog.coat === activeDog.accent ||
            (usesTrim(activeDog.pattern) && [activeDog.coat, activeDog.accent].includes(activeDog.trim))

        return {
            faceStyle: { defaultValue: 'auto' },
            headHeight: { defaultValue: 'auto' },
            bodyLength: { defaultValue: 'auto' },
            ears: { displayValue: activeDog.earStyle },
            eyes: {
                legend: split ? petT.dog.groups.eyesRight : petT.dog.groups.eyes,
            },
            eyeMode: {
                hint: split
                    ? (activeDog.eyes === activeDog.leftEye ? petT.hints.splitEyeSame : petT.hints.splitEyeSide)
                    : petT.hints.sameEyeMode,
            },
            leftEye: {
                hidden: !split,
            },
            accent: {
                hidden: activeDog.pattern === 'solid' && !hasCoatPixel(activeDog, 'A'),
            },
            trim: {
                hidden: !usesTrim(activeDog.pattern) && !hasCoatPixel(activeDog, 'T'),
            },
            pattern: {
                hint: activeDog.pattern !== 'solid' && sameColors
                    ? petT.hints.dogSameColor
                    : (petT.hints.dogPatterns[activeDog.pattern] ?? undefined),
            },
            accessoryColor: {
                hidden: activeDog.accessory === 'none',
            },
        }
    }, [species, activeCat, activeDog, petT, announce])

    const handleOpenProject = (project: PetProject) => {
        commitDraft()
        if (project.species === 'dog') {
            setDogHistory(prev => applyHistoryEdit(prev, project.pet))
        } else {
            setCatHistory(prev => applyHistoryEdit(prev, project.pet))
        }
        if (species !== project.species) void navigate(speciesPath(project.species))
        else viewportRef.current?.reset()
    }

    const applyPhoto: ApplyPhoto = (project, jobId, licenseCode, isPublic, mode) => {
        commitDraft()
        if (project.species === species) viewportRef.current?.prepareRandomize(project.pet)
        if (project.species === 'dog') {
            const next = withPhotoJob(project.pet, jobId, licenseCode, isPublic, mode)
            setDogHistory(prev => applyHistoryEdit(prev, next))
        } else {
            const next = withPhotoJob(project.pet, jobId, licenseCode, isPublic, mode)
            setCatHistory(prev => applyHistoryEdit(prev, next))
        }
        if (species !== project.species) void navigate(speciesPath(project.species))
        announce(petT.fromPhoto.applied)
    }

    const handleSelectOption = useCallback((key: string, value: string) => {
        if (species === 'cat') {
            setCatHistory(prev => {
                const next = { ...prev.current, [key]: value }
                const region = CAT_REGION_COLORS.find(field => field === key)
                if (value === 'auto' && region) delete next[region]
                if (value === 'auto' && key === 'calicoFace') delete next.calicoFace
                return applyHistoryEdit(prev, next)
            })
        } else {
            setDogHistory(prev => {
                // Select the closest legacy shape alongside each extended ear style.
                const earStyle = key === 'ears' ? DOG_STYLES.earStyle.find(id => id === value) : undefined
                const next = earStyle
                    ? selectDogOption(prev.current, 'earStyle', earStyle)
                    : selectDogOption(prev.current, key as keyof DogConfig, value as never)
                return applyHistoryEdit(prev, next)
            })
        }
    }, [species])

    const handlePreviewEdit = useCallback((key: string, value: string | number) => {
        if (species === 'cat') {
            setCatHistory(prev => previewHistoryDraft(prev, key, value))
        } else {
            setDogHistory(prev => previewHistoryDraft(prev, key, value))
        }
    }, [species])

    const handleRandomize = useCallback(() => {
        if (species === 'cat') {
            const next = randomCat()
            viewportRef.current?.prepareRandomize(next)
            setCatHistory(prev => applyHistoryEdit(prev, next))
        } else {
            const next = randomDog()
            viewportRef.current?.prepareRandomize(next)
            setDogHistory(prev => applyHistoryEdit(prev, next))
        }
        announce(petT.toast.randomized)
    }, [species, announce, petT.toast.randomized])

    const handleReset = useCallback(() => {
        if (species === 'cat') {
            setCatHistory(prev => applyHistoryEdit(prev, presetCat(prev.current.preset)))
        } else {
            setDogHistory(prev => applyHistoryEdit(prev, presetDog(prev.current.preset)))
        }
        announce(petT.toast.resetDone)
    }, [species, announce, petT.toast.resetDone])

    const handleExportGlb = useCallback(async () => {
        if (!host || isExporting) return
        commitDraft()
        setIsExporting(true)
        try {
            const file = species === 'cat'
                ? await encodeCatGLB(activeCat)
                : await exportDogGLB(activeDog, { studioUnits: legacyScale })
            const filename = species === 'cat' ? `voxelcat-${activeCat.preset}.glb` : `voxelpup-${activeDog.preset}.glb`
            announce(await host.exportFile(filename, file))
            onInteraction?.('pet_export', { species, format: 'glb' })
        } catch (error) {
            console.error('Pet GLB export failed', error)
            announce(petT.toast.exportFailed)
        } finally {
            setIsExporting(false)
        }
    }, [host, onInteraction, isExporting, commitDraft, species, activeCat, activeDog, legacyScale, announce, petT.toast.exportFailed])

    const handleCycleBackdrop = useCallback(() => {
        setBackdrop(prev => BACKDROP_ORDER[(BACKDROP_ORDER.indexOf(prev) + 1) % BACKDROP_ORDER.length])
    }, [])

    const handleToggleTrueScale = useCallback(() => {
        setTrueScale(!trueScale)
        announce(trueScale ? petT.toast.trueScaleOff : petT.toast.trueScaleOn)
    }, [trueScale, announce, petT.toast.trueScaleOn, petT.toast.trueScaleOff])

    // Pressing the current motion toggles playback without losing the selection.
    const selectMotion = (id: string) => {
        if (motion[species].id !== id || !motion[species].playing) {
            onInteraction?.('pet_motion', { species, motion: id, source: 'workshop' })
        }
        setMotion(prev => ({
            ...prev,
            [species]: { id, playing: prev[species].id !== id || !prev[species].playing },
        }))
    }

    const activeTabId = inspectorTabs.some(tab => tab.id === activeTabBySpecies[species])
        ? activeTabBySpecies[species]
        : inspectorTabs[0].id

    const historyTools = (
        <div role="group" aria-label={petT.toolbar.historyLabel} className="pet-history">
            <button
                type="button"
                aria-label={petT.toolbar.undo}
                title={petT.toolbar.undo}
                aria-disabled={!undoAvailable || undefined}
                onClick={handleUndo}
                className="pet-tool-btn"
            >
                <Icon icon="pixelarticons:undo" aria-hidden="true" className="text-base" />
            </button>
            <button
                type="button"
                aria-label={petT.toolbar.redo}
                title={petT.toolbar.redo}
                aria-disabled={!redoAvailable || undefined}
                onClick={handleRedo}
                className="pet-tool-btn"
            >
                <Icon icon="pixelarticons:redo" aria-hidden="true" className="text-base" />
            </button>
        </div>
    )

    return (
        <PageContainer
            outerSpacing={host ? "pet-native" : undefined}
            innerPadding="p-2 sm:p-4"
            gap="gap-3"
            outerClassName="max-h-dvh"
            className={`pet-workshop ${current.fontClass}`}
        >
            {seo}

            <div className="flex min-h-full shrink-0 flex-col gap-3">
                <header className="pet-header">
                    <div className="pet-header-title">
                        <PetSvgIcon markup={dogIcon('paw')} />
                        <h1 className="m-0 text-lg sm:text-2xl font-bold text-white">
                            {PET_SHORT_NAME}
                        </h1>
                    </div>
                    {!initialProject && <nav aria-label={petT.species.switcherLabel}
                        className={compactSpecies ? 'pet-species pet-compact-only' : 'pet-species'}>
                        {(['dog', 'cat'] as const).map(kind => (
                            <Link
                                key={kind}
                                to={speciesPath(kind)}
                                title={petT.species[kind]}
                                aria-current={species === kind ? 'page' : undefined}
                                onClick={commitDraft}
                                className="pet-tool-btn no-underline"
                            >
                                <Icon icon={`pixelarticons:pet-${kind}`} aria-hidden="true" className="text-lg" />
                                <span>{petT.species[kind]}</span>
                            </Link>
                        ))}
                    </nav>}

                    <div className="pet-header-actions">
                        {historyTools}
                        <button
                            type="button"
                            onClick={handleRandomize}
                            title={petT.toolbar.randomize}
                            className="pet-tool-btn pet-random"
                        >
                            <Icon icon="pixelarticons:shuffle" aria-hidden="true" className="text-base text-[#a6df7a]" />
                            <span>{petT.toolbar.randomize}</span>
                        </button>
                        {!host && !initialProject && photoTool?.(applyPhoto)}
                        {host && <PetFiles
                            fixedSpecies={initialProject?.species}
                            host={host}
                            species={species}
                            pet={activePet}
                            labels={petT.files}
                            onOpen={handleOpenProject}
                            announce={announce}
                        />}
                        {accountTools?.(species, activePet)}
                        {host && <button
                            type="button"
                            disabled={isExporting}
                            onClick={handleExportGlb}
                            className="pet-tool-btn pet-primary"
                        >
                            <Icon icon="pixelarticons:download" aria-hidden="true" className="text-base" />
                            <span>{isExporting ? petT.toolbar.exporting : petT.toolbar.exportGlb}</span>
                        </button>}
                    </div>
                </header>
                {(species === 'dog' ? dogSaveFailed : catSaveFailed) && (
                    <p role="alert" className="m-0 border border-amber-400/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-100">
                        {petT.files.storageFailed}
                    </p>
                )}

                <div className="pet-workbench">
                    <PetViewportStage
                        key={species}
                        species={species}
                        petT={petT}
                        pet={activePet}
                        historyTools={historyTools}
                        shoulderHeightCmValue={dogShoulderCm}
                        hasAccessory={activePet.accessory !== 'none'}
                        backdrop={backdrop}
                        showGrid={showGrid}
                        trueScale={trueScale}
                        motion={motion[species]}
                        activeExpression={expressionBySpecies[species]}
                        animationOptions={MOTIONS[species]}
                        expressionOptions={EXPRESSION_OPTIONS}
                        getIconMarkup={species === 'cat' ? catIcon : dogIcon}
                        viewportRef={viewportRef}
                        onCycleBackdrop={handleCycleBackdrop}
                        onToggleGrid={() => setShowGrid(prev => !prev)}
                        onToggleTrueScale={handleToggleTrueScale}
                        onSelectAnimation={selectMotion}
                        onRenderError={() => onInteraction?.('pet_preview_failed', { species, source: 'workshop' })}
                        onSelectExpression={id => {
                            onInteraction?.('pet_expression', { species, expression: id, source: 'workshop' })
                            setExpressionBySpecies(prev => ({ ...prev, [species]: id }))
                        }}
                    />

                    <PetInspector
                        species={species}
                        petT={petT}
                        pet={activePet}
                        tabs={inspectorTabs}
                        activeTabId={activeTabId}
                        onSelectTab={tabId => setActiveTabBySpecies(prev => ({ ...prev, [species]: tabId }))}
                        getIconMarkup={species === 'cat' ? catIcon : dogIcon}
                        fieldOverrides={fieldOverrides}
                        photoTool={host && species === 'dog' && (
                            <PetPhoto dog={activeDog} labels={petT.photo} onApply={next => {
                                setDogHistory(prev => applyHistoryEdit(prev, next))
                                setActiveTabBySpecies(prev => ({ ...prev, dog: 'coat' }))
                                announce(petT.photo.applied)
                            }} />
                        )}
                        coatTools={species === 'dog' && (
                            <PetCoatEditor
                                dog={activeDog}
                                petT={petT}
                                onChange={next => setDogHistory(prev => applyHistoryEdit(prev, next))}
                                onPreview={marks => setDogHistory(prev => previewHistoryDraft(prev, 'marks', marks))}
                                onCommit={commitDraft}
                            />
                        )}
                        legacyScale={host && species === 'dog' ? legacyScale : undefined}
                        onToggleLegacyScale={host && species === 'dog' ? setLegacyScale : undefined}
                        onSelectOption={handleSelectOption}
                        onPreviewEdit={handlePreviewEdit}
                        onCommitEdit={commitDraft}
                        onReset={handleReset}
                    />
                </div>

                {footer && <div className="shrink-0 mt-auto">{footer}</div>}
            </div>

            {/* Always-mounted live region for status toast notifications */}
            {typeof document !== 'undefined' && createPortal(<div
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className={`${current.fontClass} pointer-events-none fixed bottom-4 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 border border-[#84c96b]/55 bg-[#0d0d0f]/95 px-4 py-2 text-center text-xs text-[#d7ffca] shadow-2xl transition-opacity ${
                    toastMessage ? 'opacity-100' : 'opacity-0'
                }`}
            >
                {toastMessage}
            </div>, document.body)}
        </PageContainer>
    )
}
