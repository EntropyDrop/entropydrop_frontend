import { track } from '../utils/analytics'
import { useEffect, useId, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { spaceAgentConnection, spaceAgentPrompt } from '@entropydrop/space/agent-guide'

import { useAuthSession } from '../hooks/useAuthSession'
import { OfflineWorldPet } from './petLibrary/SpacePet'
import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { SpaceWorldBackground, SpaceWorldControls } from '../components/SpaceWorldCarousel'
import {
    SPACE_DEFAULT_ENTRANCE_WORLD,
    SPACE_ENTRANCE_WORLDS,
    SPACE_LAUNCH_UNDER_MAINTENANCE,
    spaceOfflineWorldLaunchUrl,
    spaceWorldLaunchUrl,
    type SpaceEntranceWorld,
} from '../utils/spaceWorlds'
import { SEO } from '../components/SEO'
import { type LangData } from '../constants/lang'
import { DISCORD_INVITE_URL } from '../constants/community'
import { API_BASE_URL } from '../utils/api'

interface SpacePageProps {
    current: LangData
}

const SPACE_WORLD_CAROUSEL_MS = 5_000

interface SpaceImageSlotProps {
    src?: string
    alt: string
    title: string
    recommendSize: string
    aspectRatio?: string
    className?: string
    slotId?: string
    icon?: string
}

/**
 * Reusable visual placeholder slot for Space assets/screenshots.
 * When `src` is provided in the future, it seamlessly displays the image.
 * Otherwise, it displays a sleek cyberpunk HUD placeholder frame with size and slot recommendations.
 */
function SpaceImageSlot({
    src,
    alt,
    title,
    recommendSize,
    aspectRatio = 'aspect-video',
    className = '',
    slotId,
    icon = 'pixelarticons:image'
}: SpaceImageSlotProps) {
    if (src) {
        return (
            <div className={`relative overflow-hidden border border-white/10 bg-black/50 ${aspectRatio} ${className}`}>
                <img
                    src={src}
                    alt={alt}
                    className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                    loading="lazy"
                    decoding="async"
                />
            </div>
        )
    }

    return (
        <div
            className={`group relative flex flex-col items-center justify-center overflow-hidden border border-dashed border-white/20 bg-gradient-to-b from-white/[0.04] to-black/70 p-4 transition-all duration-300 hover:border-green-500/50 hover:bg-white/[0.06] ${aspectRatio} ${className}`}
        >
            {/* Subtle background radar grid */}
            <div className="absolute inset-0 opacity-15 bg-[radial-gradient(#3c8527_1px,transparent_1px)] bg-[size:14px_14px] pointer-events-none" />

            {/* Slot Identifier Badge */}
            {slotId && (
                <div className="absolute top-2.5 left-2.5 text-[9px] uppercase tracking-wider text-green-400/80 border border-green-500/30 bg-black/80 px-2 py-0.5 z-10">
                    SLOT // {slotId}
                </div>
            )}

            {/* Corner crosshairs */}
            <div className="absolute top-2 right-2 text-white/20 text-xs select-none pointer-events-none">+</div>
            <div className="absolute bottom-2 left-2 text-white/20 text-xs select-none pointer-events-none">+</div>
            <div className="absolute bottom-2 right-2 text-white/20 text-xs select-none pointer-events-none">+</div>

            <div className="relative z-10 flex flex-col items-center gap-2 text-center max-w-[90%]">
                <div className="flex h-10 w-10 items-center justify-center border border-green-500/30 bg-green-500/10 text-green-300 shadow-[0_0_15px_rgba(74,222,128,0.15)] transition-transform group-hover:scale-110">
                    <Icon icon={icon} className="text-xl" />
                </div>
                <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-bold text-white/90 group-hover:text-green-300 transition-colors">
                        {title}
                    </span>
                    <span className="text-[10px] text-white/40">
                        Image placeholder · Recommended size {recommendSize}
                    </span>
                </div>
            </div>
        </div>
    )
}

export function SpacePage({ current }: SpacePageProps) {
    const session = useAuthSession()
    const { hash } = useLocation()
    useEffect(() => {
        if (hash === '#space-features') document.getElementById('space-features')?.scrollIntoView()
    }, [hash])
    const data = current.space_page
    const fontClass = current.fontClass || 'font-pixel-hans'
    const defaultSpaceUrl = import.meta.env.DEV ? '/space/app/' : 'https://space.entropydrop.com/'
    const spaceAppUrl = import.meta.env.VITE_SPACE_URL || defaultSpaceUrl
    const [selectedWorld, setSelectedWorld] = useState<SpaceEntranceWorld>(SPACE_DEFAULT_ENTRANCE_WORLD)
    const worldName = SPACE_ENTRANCE_WORLDS.find(world => world.slug === selectedWorld)!.name
    const getSpaceLaunchUrl = () => spaceWorldLaunchUrl(spaceAppUrl, selectedWorld, window.location.href)
    const offlineSpaceLaunchUrl = spaceOfflineWorldLaunchUrl(selectedWorld)

    const agentOrigin = new URL(import.meta.env.VITE_SPACE_API_BASE_URL || API_BASE_URL, window.location.href).origin
    const agentConnection = spaceAgentConnection(agentOrigin, selectedWorld)
    const agentPrompt = spaceAgentPrompt(agentConnection.origin, agentConnection.worldSelector)
    const [agentCopyMessage, setAgentCopyMessage] = useState('')
    const [worldCarouselPaused, setWorldCarouselPaused] = useState(false)
    const maintenanceNoticeId = useId()

    useEffect(() => {
        if (worldCarouselPaused) return
        const timer = window.setInterval(() => {
            if (document.visibilityState === 'hidden') return
            setSelectedWorld(world => {
                const index = SPACE_ENTRANCE_WORLDS.findIndex(entry => entry.slug === world)
                return SPACE_ENTRANCE_WORLDS[(index + 1) % SPACE_ENTRANCE_WORLDS.length].slug
            })
            setAgentCopyMessage('')
        }, SPACE_WORLD_CAROUSEL_MS)
        return () => window.clearInterval(timer)
    }, [selectedWorld, worldCarouselPaused])

    // Pre-allocated image slots:
    const IMAGE_SLOTS = {
        FEATURE_VOXEL: '/images/space_feature_drone.webp',
        FEATURE_PHYSICS: '/images/space_feature_vehicle.webp',
        FEATURE_AI: '/images/space_feature_entity_editor.webp',
        FEATURE_TORUS: '/images/space_world_copper.webp',
    }

    const featureIcons = [
        'pixelarticons:box',
        'pixelarticons:zap',
        'pixelarticons:code',
        'pixelarticons:globe'
    ]

    const featureSlotKeys: (keyof typeof IMAGE_SLOTS)[] = [
        'FEATURE_VOXEL',
        'FEATURE_PHYSICS',
        'FEATURE_AI',
        'FEATURE_TORUS'
    ]

    const featureSizes = [
        '1200×675 (16:9)',
        '1200×675 (16:9)',
        '1200×675 (16:9)',
        '1200×675 (16:9)'
    ]

    return (
        <>
        <SpaceWorldBackground world={selectedWorld} />
        <PageContainer
            alignItems="items-start"
            height="h-full"
            gap="gap-10 sm:gap-14"
            bg="bg-transparent"
            className={`relative space-world-page ${fontClass}`}
        >
            <SEO title={data.title} description={data.description} canonicalUrl="https://entropydrop.com/space/intro" />

            {/* ===================== HERO SECTION ===================== */}
            <section className="space-world-hero flex flex-col gap-6 border-b border-white/10 pb-10 sm:pb-14 shrink-0 w-full">
                {/* Eyebrow */}
                <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="inline-flex items-center gap-2 border border-green-500/40 bg-green-500/10 px-2.5 py-1 text-[11px] uppercase tracking-wider text-green-400">
                        <span className="h-2 w-2 bg-green-400 animate-pulse" />
                        {data.eyebrow}
                    </span>
                </div>

                {/* Title & Tagline */}
                <div className="flex flex-col gap-2.5">
                    <div className="flex items-start gap-3 flex-wrap">
                        <h1 className={`m-0 text-3xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] text-white ${fontClass}`}>
                            {data.title}
                        </h1>
                        <span className="inline-block border border-green-400/40 bg-green-400/15 text-green-400 text-xs sm:text-sm px-2 py-0.5 uppercase tracking-widest font-bold self-start mt-1">
                            BETA
                        </span>
                    </div>
                    <p className={`m-0 text-lg sm:text-2xl font-semibold text-green-400 leading-snug ${fontClass}`}>
                        {data.tagline}
                    </p>
                    <p className={`m-0 max-w-3xl text-sm sm:text-base leading-relaxed text-white/70 ${fontClass}`}>
                        {data.description}
                    </p>
                </div>

                {/* Quick Specs Badges */}
                <div className="grid grid-cols-3 gap-2 sm:gap-4 max-w-xl">
                    <div className="border border-white/10 bg-black/40 p-3 flex flex-col gap-1">
                        <span className="text-[10px] text-green-400 font-bold uppercase tracking-wider">PHYSICS</span>
                        <span className={`text-xs font-bold text-white ${fontClass}`}>{data.stats.physics}</span>
                    </div>
                    <div className="border border-white/10 bg-black/40 p-3 flex flex-col gap-1">
                        <span className="text-[10px] text-blue-400 font-bold uppercase tracking-wider">AI AGENT</span>
                        <span className={`text-xs font-bold text-blue-300 ${fontClass}`}>{data.stats.programmable}</span>
                    </div>
                    <div className="border border-white/10 bg-black/40 p-3 flex flex-col gap-1">
                        <span className="text-[10px] text-yellow-400 font-bold uppercase tracking-wider">WORLDS</span>
                        <span className={`text-xs font-bold text-yellow-300 ${fontClass}`}>{data.stats.worlds}</span>
                    </div>
                </div>

                <SpaceWorldControls
                    current={current}
                    world={selectedWorld}
                    launchUrl={getSpaceLaunchUrl()}
                    offlineLaunchUrl={offlineSpaceLaunchUrl}
                    underMaintenance={SPACE_LAUNCH_UNDER_MAINTENANCE}
                    onPauseChange={setWorldCarouselPaused}
                    onSelect={world => {
                        track('space_world_select', { world })
                        setSelectedWorld(world)
                        setAgentCopyMessage('')
                    }}
                />

                {SPACE_LAUNCH_UNDER_MAINTENANCE ? (
                    <div className="flex flex-col gap-3 max-w-[560px]">
                        {session && <OfflineWorldPet key={session} current={current} session={session} world={selectedWorld} />}
                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                aria-disabled="true"
                                aria-describedby={maintenanceNoticeId}
                                onClick={event => event.preventDefault()}
                                className={`inline-flex min-h-11 items-center justify-center gap-2 border border-amber-400/40 bg-black/60 px-4 py-2 text-xs sm:text-sm font-bold text-amber-200/85 cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${fontClass}`}
                            >
                                <Icon icon="pixelarticons:lock" className="text-base shrink-0 text-amber-300" aria-hidden="true" />
                                <span>{data.maintenanceCta}</span>
                            </button>
                        </div>

                        <div
                            id={maintenanceNoticeId}
                            className="flex items-start gap-2 border border-amber-500/40 bg-black/65 px-4 py-3 text-xs sm:text-sm text-amber-200 backdrop-blur-sm"
                        >
                            <Icon icon="pixelarticons:alert" className="text-base shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
                            <span className={`leading-relaxed ${fontClass}`}>{data.maintenanceNotice}</span>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-wrap items-center gap-3 max-w-[560px]">
                        <a
                            href={offlineSpaceLaunchUrl}
                            onClick={() => track('space_launch', { mode: 'offline', world: selectedWorld })}
                            className={`inline-flex min-h-11 items-center justify-center gap-2 border border-emerald-400/45 bg-emerald-950/60 px-4 py-2 text-xs sm:text-sm font-bold text-emerald-200 hover:bg-emerald-900/70 transition-colors no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${fontClass}`}
                        >
                            <Icon icon="pixelarticons:play" className="text-base shrink-0" aria-hidden="true" />
                            <span>{data.offlineCta} · {worldName}</span>
                        </a>
                    </div>
                )}
            </section>


            {/* ===================== CORE MECHANICS & SYSTEMS ===================== */}
            <section id="space-features" className="scroll-mt-8 flex flex-col gap-6 shrink-0 w-full">
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 text-green-400">
                        <Icon icon="pixelarticons:sparkles" className="text-xl" />
                        <span className="text-xs uppercase tracking-widest text-green-400 font-bold">
                            GAMEPLAY & SYSTEMS
                        </span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                        <h2 className={`m-0 text-2xl sm:text-3xl font-bold text-white ${fontClass}`}>
                            {data.featuresTitle}
                        </h2>
                        <span className={`text-xs text-white/50 ${fontClass}`}>
                            {data.featuresSubtitle}
                        </span>
                    </div>
                </div>

                {/* 2x2 Visual Feature Cards with Image Placeholders */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {data.features.map((feature, index) => {
                        const slotKey = featureSlotKeys[index]
                        const imgSrc = slotKey ? IMAGE_SLOTS[slotKey] : undefined

                        return (
                            <article
                                key={feature.title}
                                className="group flex flex-col border border-white/10 bg-black/40 transition-all duration-300 hover:border-green-500/40 hover:bg-white/[0.04] overflow-hidden"
                            >
                                {/* Feature Image Placeholder */}
                                <SpaceImageSlot
                                    src={imgSrc}
                                    alt={feature.title}
                                    title={feature.placeholderTitle || feature.title}
                                    recommendSize={featureSizes[index] || '1200×675 (16:9)'}
                                    aspectRatio="aspect-[16/9]"
                                    slotId={slotKey}
                                    icon={featureIcons[index]}
                                />

                                {/* Feature Content */}
                                <div className="flex flex-col gap-3 p-5 sm:p-6 flex-1 justify-between">
                                    <div className="flex flex-col gap-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <div className="flex h-8 w-8 items-center justify-center border border-green-500/30 bg-green-500/10 text-green-300">
                                                    <Icon icon={featureIcons[index] || 'pixelarticons:zap'} className="text-lg" />
                                                </div>
                                                <span className="text-xs uppercase text-green-400/80 font-bold tracking-wider">
                                                    {feature.tag}
                                                </span>
                                            </div>
                                            <span className="text-[10px] uppercase tracking-wider text-green-400 border border-green-500/20 bg-green-500/5 px-2 py-0.5">
                                                {feature.badge}
                                            </span>
                                        </div>

                                        <h3 className={`m-0 text-lg font-bold text-white group-hover:text-green-300 transition-colors ${fontClass}`}>
                                            {feature.title}
                                        </h3>
                                        <p className={`m-0 text-xs sm:text-sm leading-relaxed text-white/65 ${fontClass}`}>
                                            {feature.description}
                                        </p>
                                    </div>

                                    <div className="flex items-center justify-between border-t border-white/5 pt-3 text-[10px] text-white/30">
                                        <span>FEATURE // 0{index + 1}</span>
                                        <span className="text-green-400/50 group-hover:text-green-400 transition-colors">ACTIVE</span>
                                    </div>
                                </div>
                            </article>
                        )
                    })}
                </div>
            </section>


            {/* ===================== CREATOR TOOLS & SHORTCUTS ===================== */}
            {data.toolsGuide && (
                <section id="space-tools" className="scroll-mt-8 flex flex-col gap-6 shrink-0 w-full border-t border-white/10 pt-10">
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2 text-green-400">
                            <Icon icon="pixelarticons:sliders" className="text-xl" />
                            <span className="text-xs uppercase tracking-widest text-green-400 font-bold">
                                {data.toolsGuide.eyebrow}
                            </span>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                            <h2 className={`m-0 text-2xl sm:text-3xl font-bold text-white ${fontClass}`}>
                                {data.toolsGuide.title}
                            </h2>
                            <span className={`text-xs text-white/50 ${fontClass}`}>
                                {data.toolsGuide.subtitle}
                            </span>
                        </div>
                    </div>

                    {/* 6 Core Tool Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {data.toolsGuide.tools.map((tool) => (
                            <div
                                key={tool.name}
                                className="group relative flex flex-col gap-3 border border-white/10 bg-black/40 p-4 sm:p-5 transition-all duration-300 hover:border-green-500/40 hover:bg-white/[0.04]"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <div className="flex h-9 w-9 items-center justify-center border border-green-500/30 bg-green-500/10 text-green-300 group-hover:scale-105 transition-transform">
                                            <Icon icon={tool.icon} className="text-xl" />
                                        </div>
                                        <div className="flex flex-col">
                                            <span className="text-sm font-bold text-white group-hover:text-green-300 transition-colors">
                                                {tool.name}
                                            </span>
                                            <span className="text-[10px] text-white/40">
                                                SLOT // {tool.slot}
                                            </span>
                                        </div>
                                    </div>
                                    <span className="text-[10px] uppercase tracking-wider text-green-400 border border-green-500/20 bg-green-500/5 px-2 py-0.5">
                                        {tool.badge}
                                    </span>
                                </div>
                                <p className={`m-0 text-xs leading-relaxed text-white/70 ${fontClass}`}>
                                    {tool.desc}
                                </p>
                            </div>
                        ))}
                    </div>

                    {/* Shortcuts Reference Bar */}
                    <div className="border border-white/10 bg-black/50 p-4 sm:p-6 flex flex-col gap-3">
                        <div className="flex items-center justify-between border-b border-white/10 pb-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-green-400 flex items-center gap-2">
                                <Icon icon="pixelarticons:command" className="text-base" />
                                {data.toolsGuide.shortcutsTitle}
                            </span>
                            <span className="text-[10px] text-white/40 uppercase">
                                QUICK REFERENCE
                            </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                            {data.toolsGuide.shortcuts.map((shortcut) => (
                                <div
                                    key={shortcut.key}
                                    className="flex items-start gap-2.5 bg-white/[0.03] border border-white/5 p-2.5 hover:border-white/20 transition-colors"
                                >
                                    <kbd className={`shrink-0 ${fontClass} text-[11px] font-bold text-green-300 border border-green-500/40 bg-black/80 px-2 py-0.5 shadow-[0_0_8px_rgba(74,222,128,0.15)]`}>
                                        {shortcut.key}
                                    </kbd>
                                    <div className="flex flex-col gap-0.5 min-w-0">
                                        <span className={`text-xs font-bold text-white/90 ${fontClass}`}>
                                            {shortcut.label}
                                        </span>
                                        <span className={`text-[11px] text-white/50 leading-relaxed ${fontClass}`}>
                                            {shortcut.desc}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}


            {/* ===================== AI AGENT & DEVELOPER PROTOCOL ===================== */}
            <section id="space-agents" className="flex flex-col gap-6 shrink-0 w-full border-t border-white/10 pt-10 scroll-mt-24">
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 text-purple-400">
                        <Icon icon="pixelarticons:script" className="text-xl" />
                        <span className="text-xs uppercase tracking-widest text-purple-400 font-bold">
                            AGENT INTEGRATION & PROTOCOL
                        </span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                        <h2 className={`m-0 text-2xl sm:text-3xl font-bold text-white ${fontClass}`}>
                            {data.agentModes.title}
                        </h2>
                        <span className={`text-xs text-white/50 ${fontClass}`}>
                            {data.agentModes.subtitle}
                        </span>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {data.agentModes.cards.map((card, index) => {
                        const isExternal = card.id === 'external'
                        return (
                            <article
                                key={card.id}
                                id={`space-agent-${card.id}`}
                                className={`min-w-0 flex flex-col gap-4 border p-5 sm:p-6 ${
                                    isExternal
                                        ? 'border-purple-400/40 bg-purple-950/20 shadow-[0_0_20px_rgba(168,85,247,0.1)]'
                                        : 'border-purple-400/25 bg-black/40'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-3 text-purple-300">
                                    <Icon icon={card.icon} className="text-2xl" />
                                    <span className="text-xs text-white/40">0{index + 1}</span>
                                </div>
                                <div className="flex flex-col gap-2">
                                    <h3 className={`m-0 text-xl font-bold text-white ${fontClass}`}>{isExternal ? data.agentSetup.title : card.title}</h3>
                                    <span className="self-start border border-green-400/25 bg-green-400/5 px-2 py-1 text-xs leading-relaxed text-green-300">{card.status}</span>
                                </div>
                                <p className={`m-0 text-sm leading-relaxed text-white/80 ${fontClass}`}>{isExternal ? data.agentSetup.description : card.description}</p>

                                {isExternal ? (
                                    <div className="flex flex-col gap-3 my-1">
                                        <ol className="m-0 list-decimal pl-5 space-y-1 text-sm leading-relaxed text-white/80">
                                            {data.agentSetup.steps.map(step => <li key={step}>{step}</li>)}
                                        </ol>
                                        <p className="m-0 text-sm text-white/80">
                                            {data.agentSetup.targetWorld}: <strong>{worldName}</strong>
                                        </p>
                                        <button
                                            type="button"
                                            className={`w-full inline-flex min-h-11 items-center justify-center gap-2 border-2 border-black bg-[#3c8527] px-4 py-2.5 text-sm font-bold text-white shadow-[2px_2px_0_rgba(0,0,0,0.55)] hover:bg-[#4ea632] active:translate-y-0.5 active:shadow-none transition-all cursor-pointer ${fontClass}`}
                                            onClick={() => {
                                                if (!navigator.clipboard?.writeText) {
                                                    setAgentCopyMessage(data.agentSetup.copyFailed)
                                                    return
                                                }
                                                void navigator.clipboard.writeText(agentPrompt).then(
                                                    () => setAgentCopyMessage(data.agentSetup.copied),
                                                    () => setAgentCopyMessage(data.agentSetup.copyFailed),
                                                )
                                            }}
                                        >
                                            <Icon icon="pixelarticons:copy" className="text-lg" />
                                            <span>{data.agentSetup.copy}</span>
                                        </button>
                                        {agentCopyMessage ? (
                                            <div role="status" className="text-xs text-green-300 bg-green-500/10 border border-green-500/30 p-2 text-center">
                                                {agentCopyMessage}
                                            </div>
                                        ) : null}

                                        <p className="m-0 text-xs leading-relaxed text-white/60">{data.agentSetup.note}</p>

                                        <details className="text-xs text-white/80 group">
                                            <summary className="cursor-pointer text-purple-300 text-xs uppercase tracking-wider flex items-center gap-1.5 hover:text-purple-200 select-none py-1">
                                                <Icon icon="pixelarticons:script" className="text-sm" />
                                                <span>{data.agentSetup.example}</span>
                                            </summary>
                                            <div className="relative mt-2">
                                                <pre className={`m-0 whitespace-pre-wrap break-words ${fontClass} text-[11px] leading-relaxed border border-purple-400/20 bg-black/70 p-3 max-h-48 overflow-y-auto text-purple-100/90`}>{agentPrompt}</pre>
                                            </div>
                                            <p className="text-xs text-white/60 break-all">
                                                {data.agentSetup.backend}: <code className={fontClass}>{agentConnection.origin}</code>
                                            </p>
                                            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                                                <a href={agentConnection.spaceApiUrl} target="_blank" rel="noopener noreferrer" className="text-purple-300 underline">{data.agentSetup.guide}</a>
                                                <a href={agentConnection.entityApiUrl} target="_blank" rel="noopener noreferrer" className="text-purple-300 underline">{data.agentSetup.entityGuide}</a>
                                                <a href={agentConnection.skillUrl} target="_blank" rel="noopener noreferrer" className="text-purple-300 underline">Agent Skill</a>
                                            </div>
                                        </details>
                                    </div>
                                ) : (
                                    <>
                                        <dl className="m-0 flex flex-col gap-3 text-sm leading-relaxed">
                                            <div><dt className="text-purple-300">{data.agentModes.scopeLabel}</dt><dd className="m-0 mt-1 text-white/80">{card.scope}</dd></div>
                                            <div><dt className="text-purple-300">{data.agentModes.entryLabel}</dt><dd className="m-0 mt-1 text-white/80">{card.entry}</dd></div>
                                        </dl>
                                        <div className="border-l-2 border-purple-400/40 bg-purple-950/20 p-3 text-sm leading-relaxed">
                                            <p className="m-0 mb-1 text-purple-300">{data.agentModes.exampleLabel}</p>
                                            <p className="m-0 text-white/85">{card.example}</p>
                                        </div>
                                    </>
                                )}

                                {!isExternal ? <div className="mt-auto border-t border-white/10 pt-4 text-sm leading-relaxed">
                                    <p className="m-0 mb-1 font-semibold text-white/85">{data.agentModes.availabilityLabel}</p>
                                    <p className="m-0 text-white/65">{card.availability}</p>
                                </div> : null}
                            </article>
                        )
                    })}
                </div>

                <div className="border-l-2 border-purple-400/40 pl-4 sm:pl-5 flex flex-col gap-2">
                    <h3 className={`m-0 text-lg font-bold text-white ${fontClass}`}>{data.agentModes.sharedTitle}</h3>
                    <p className={`m-0 max-w-5xl text-sm leading-relaxed text-white/75 ${fontClass}`}>{data.agentModes.sharedDescription}</p>
                    <p className={`m-0 max-w-5xl text-sm leading-relaxed text-white/60 ${fontClass}`}>{data.agentModes.authNote}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {data.agentDevCards.map((card) => (
                        <div
                            key={card.title}
                            className="border border-white/10 bg-black/40 p-5 flex flex-col gap-3 hover:border-purple-400/40 transition-all group"
                        >
                            <div className="flex h-10 w-10 items-center justify-center border border-purple-400/30 bg-purple-500/10 text-purple-300 group-hover:scale-110 transition-transform">
                                <Icon icon={card.icon} className="text-xl" />
                            </div>
                            <h3 className={`text-base font-bold text-white m-0 group-hover:text-purple-300 transition-colors ${fontClass}`}>
                                {card.title}
                            </h3>
                            <p className={`text-xs sm:text-sm text-white/60 leading-relaxed m-0 ${fontClass}`}>
                                {card.desc}
                            </p>
                        </div>
                    ))}
                </div>
            </section>


            {/* ===================== CLOSING CTA BANNER ===================== */}
            <section className="relative overflow-hidden border border-green-500/30 bg-gradient-to-r from-green-950/40 via-black/60 to-blue-950/30 p-6 sm:p-10 shrink-0 w-full mt-2">
                <div className="absolute -right-16 -top-16 h-56 w-56 bg-green-500/15 blur-3xl pointer-events-none" />
                <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex max-w-2xl flex-col gap-2">
                        <div className="flex items-center gap-2">
                            <span className="h-2 w-2 bg-green-400 animate-pulse" />
                            <span className="text-xs uppercase tracking-widest text-green-400 font-bold">
                                {SPACE_LAUNCH_UNDER_MAINTENANCE ? 'OFFLINE PLAYABLE · ONLINE MAINTENANCE' : 'LAUNCH PROTOTYPE'}
                            </span>
                        </div>
                        <h2 className={`m-0 text-2xl sm:text-4xl font-bold text-white ${fontClass}`}>
                            {data.closingTitle}
                        </h2>
                        <p className={`m-0 text-sm sm:text-base leading-relaxed text-white/70 ${fontClass}`}>
                            {data.closingSubtitle}
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                        {SPACE_LAUNCH_UNDER_MAINTENANCE ? (
                            <>
                                <a
                                    href={offlineSpaceLaunchUrl}
                                    onClick={() => track('space_launch', { mode: 'offline', world: selectedWorld })}
                                    className={`group inline-flex min-h-12 items-center justify-center gap-2.5 border-2 border-black bg-[#3c8527] px-7 py-3 text-base font-bold text-white shadow-[4px_4px_0_rgba(0,0,0,0.55)] transition-all hover:bg-[#4ea632] hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${fontClass}`}
                                >
                                    <Icon icon="pixelarticons:play" className="text-xl" aria-hidden="true" />
                                    <span>{data.offlineCta} · {worldName}</span>
                                    <Icon icon="pixelarticons:chevron-right" className="text-lg transition-transform group-hover:translate-x-1" aria-hidden="true" />
                                </a>
                                <button
                                    type="button"
                                    aria-disabled="true"
                                    aria-describedby={maintenanceNoticeId}
                                    onClick={event => event.preventDefault()}
                                    className={`inline-flex min-h-12 items-center justify-center gap-2 border-2 border-white/20 bg-white/10 px-5 py-3 text-sm font-bold text-white/65 cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${fontClass}`}
                                >
                                    <Icon icon="pixelarticons:lock" className="text-base shrink-0" aria-hidden="true" />
                                    <span>{data.maintenanceCta}</span>
                                </button>
                            </>
                        ) : (
                            <>
                                <a
                                    href={getSpaceLaunchUrl()}
                                    onClick={() => track('space_launch', { mode: 'online', world: selectedWorld })}
                                    className={`group inline-flex min-h-12 items-center justify-center gap-2.5 border-2 border-black bg-[#3c8527] px-7 py-3 text-base font-bold text-white shadow-[4px_4px_0_rgba(0,0,0,0.55)] transition-all hover:bg-[#4ea632] hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${fontClass}`}
                                >
                                    <Icon icon="pixelarticons:play" className="text-xl" aria-hidden="true" />
                                    <span>{data.primaryCta} · {worldName}</span>
                                    <Icon icon="pixelarticons:chevron-right" className="text-lg transition-transform group-hover:translate-x-1" aria-hidden="true" />
                                </a>
                                <a
                                    href={offlineSpaceLaunchUrl}
                                    onClick={() => track('space_launch', { mode: 'offline', world: selectedWorld })}
                                    className={`inline-flex min-h-12 items-center justify-center gap-2 border-2 border-emerald-400/45 bg-emerald-950/60 px-5 py-3 text-sm font-bold text-emerald-200 hover:bg-emerald-900/70 transition-colors no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${fontClass}`}
                                >
                                    <Icon icon="pixelarticons:device-laptop" className="text-base shrink-0" aria-hidden="true" />
                                    <span>{data.offlineCta} · {worldName}</span>
                                </a>
                            </>
                        )}
                    </div>
                </div>

                {/* Footer Community Links */}
                <div className="relative z-10 border-t border-white/10 mt-6 pt-4 flex flex-wrap items-center gap-4 text-xs text-white/50">
                    <a
                        href="https://github.com/EntropyDrop"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 hover:text-white transition-colors no-underline text-white/60"
                    >
                        <Icon icon="mdi:github" className="text-sm" />
                        <span>{data.communityLinks.github}</span>
                    </a>
                    <span className="text-white/20">/</span>
                    <a
                        href={DISCORD_INVITE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 hover:text-white transition-colors no-underline text-white/60"
                    >
                        <Icon icon="ic:baseline-discord" className="text-sm" />
                        <span>{data.communityLinks.discord}</span>
                    </a>
                </div>
            </section>

            {/* ===================== FOOTER ===================== */}
            <Footer current={current} />
        </PageContainer>
        </>
    )
}
