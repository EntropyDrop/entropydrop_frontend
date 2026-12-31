import { track } from '../utils/analytics'
import { useAnalyticsExposure } from '../hooks/useAnalyticsExposure'
import { useState, useEffect, useRef, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'

export interface HomeHeroCarouselProps {
    data: LangData['home']['carousels']['hero']
    fontClass: string
    petPhotoAction?: { text: string; link: string }
}

interface SlideItem {
    id: 'space' | 'skin' | 'figure' | 'pet'
    badge: string
    title: string
    desc: string
    image: string
    imageAlt: string
    ctaText: string
    ctaLink: string
    secondaryCta?: { text: string; link: string }
    accentColor: 'sky' | 'emerald' | 'amber'
}

const ctaClass = 'inline-flex min-h-9 items-center justify-center gap-1.5 px-2.5 py-1.5 text-center font-bold text-xs md:gap-2 md:px-5 md:py-2.5 md:text-sm border backdrop-blur-md transition-all active:scale-95 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'

export function HomeHeroCarousel({ data, fontClass, petPhotoAction }: HomeHeroCarouselProps) {
    const navigate = useNavigate()

    const slides: SlideItem[] = [
        {
            id: 'skin',
            badge: data.skin.badge,
            title: data.skin.title,
            desc: data.skin.desc,
            image: '/images/home_carousel_skin.webp',
            imageAlt: data.skin.imageAlt,
            ctaText: data.skin.ctaText,
            ctaLink: '/skin/generate',
            secondaryCta: { text: data.skin.discoverCta, link: '/skin/' },
            accentColor: 'emerald'
        },
        {
            id: 'pet',
            badge: data.pet.badge,
            title: data.pet.title,
            desc: data.pet.desc,
            image: '/images/home_carousel_pet.webp',
            imageAlt: data.pet.imageAlt,
            ctaText: petPhotoAction?.text ?? data.pet.ctaText,
            ctaLink: petPhotoAction?.link ?? '/pet/discover',
            secondaryCta: petPhotoAction ? { text: data.pet.ctaText, link: '/pet/discover' } : undefined,
            accentColor: 'amber'
        },
        {
            id: 'space',
            badge: data.space.badge,
            title: data.space.title,
            desc: data.space.desc,
            image: '/images/home_carousel_space.webp',
            imageAlt: data.space.imageAlt,
            ctaText: data.space.ctaText,
            ctaLink: '/space/intro',
            accentColor: 'sky'
        },
        {
            id: 'figure',
            badge: data.figure.badge,
            title: data.figure.title,
            desc: data.figure.desc,
            image: '/images/home_carousel_figure.webp',
            imageAlt: data.figure.imageAlt,
            ctaText: data.figure.ctaText,
            ctaLink: '/figure/3dprint',
            accentColor: 'amber'
        }
    ]

    // 3 complete cycles for seamless infinite horizontal loop
    const extendedSlides = [...slides, ...slides, ...slides]
    const count = slides.length
    const [currentIndex, setCurrentIndex] = useState(count)
    const [reducedMotion, setReducedMotion] = useState(() =>
        globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
    useEffect(() => {
        const query = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
        if (!query) return
        const sync = () => setReducedMotion(query.matches)
        query.addEventListener('change', sync)
        return () => query.removeEventListener('change', sync)
    }, [])
    const [isAnimating, setIsAnimating] = useState(false)
    const [enableTransition, setEnableTransition] = useState(true)
    const [isPaused, setIsPaused] = useState(false)
    const touchStartX = useRef<number | null>(null)
    const carouselRef = useRef<HTMLDivElement>(null)
    const activeSlide = slides[currentIndex % count]
    useAnalyticsExposure(activeSlide.id, () => track('carousel_view', { product: activeSlide.id, target: activeSlide.ctaLink }), carouselRef)
    const trackRef = useRef<HTMLDivElement>(null)
    const restoreIndicatorFocus = useRef(false)
    useEffect(() => {
        if (!restoreIndicatorFocus.current) return
        restoreIndicatorFocus.current = false
        carouselRef.current?.querySelector<HTMLButtonElement>('[data-slide-current]')?.focus({ preventScroll: true })
    }, [currentIndex])
    const animationTimeoutRef = useRef<number | null>(null)

    const SLIDE_DURATION = 5000 // 5 seconds per slide
    const slideWidthPercent = 82 // Active slide occupies 82% width; 9% peek on each side (~110px peeking)
    const gapPx = 20 // 20px gap between slides

    const nextSlide = useCallback(() => {
        if (isAnimating || !enableTransition) return
        setIsAnimating(true)
        setEnableTransition(true)
        setCurrentIndex(prev => prev + 1)
    }, [isAnimating, enableTransition])

    const prevSlide = useCallback(() => {
        if (isAnimating || !enableTransition) return
        setIsAnimating(true)
        setEnableTransition(true)
        setCurrentIndex(prev => prev - 1)
    }, [isAnimating, enableTransition])

    const goToSlide = (targetModIndex: number) => {
        if (isAnimating || !enableTransition) return
        const currentMod = currentIndex % slides.length
        const diff = targetModIndex - currentMod
        if (diff === 0) return
        setIsAnimating(true)
        setEnableTransition(true)
        setCurrentIndex(prev => prev + diff)
    }

    // Safety timeout in case transitionEnd event is dropped
    useEffect(() => {
        if (isAnimating && reducedMotion) {
            const frame = requestAnimationFrame(() => {
                setIsAnimating(false)
                setCurrentIndex(index => count + index % count)
            })
            return () => cancelAnimationFrame(frame)
        }
        if (isAnimating) {
            animationTimeoutRef.current = window.setTimeout(() => {
                setIsAnimating(false)
                setEnableTransition(false)
                setCurrentIndex(index => count + index % count)
            }, 800)
        }
        return () => {
            if (animationTimeoutRef.current) {
                clearTimeout(animationTimeoutRef.current)
                animationTimeoutRef.current = null
            }
        }
    }, [isAnimating, reducedMotion, count])

    // Pause timer when browser tab is hidden to prevent pile-up
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.hidden) {
                setIsPaused(true)
            } else {
                setIsPaused(false)
            }
        }
        document.addEventListener('visibilitychange', handleVisibilityChange)
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
    }, [])

    // Keep focused slide controls in place for keyboard users.
    useEffect(() => {
        if (isPaused || reducedMotion) return
        const timer = setInterval(() => {
            if (!carouselRef.current?.contains(document.activeElement)) nextSlide()
        }, SLIDE_DURATION)
        return () => clearInterval(timer)
    }, [isPaused, reducedMotion, nextSlide])

    // Reset without transition when reaching boundaries
    const handleTransitionEnd = (e: React.TransitionEvent) => {
        if (e.target !== trackRef.current || e.propertyName !== 'transform') return
        setIsAnimating(false)
        if (currentIndex >= 2 * count) {
            setEnableTransition(false)
            setCurrentIndex(currentIndex - count)
        } else if (currentIndex < count) {
            setEnableTransition(false)
            setCurrentIndex(currentIndex + count)
        }
    }

    // Re-enable transition after boundary snap
    useEffect(() => {
        if (!enableTransition) {
            // Force synchronous layout reflow so the transform jump is committed with transition: none
            if (trackRef.current) {
                void trackRef.current.offsetWidth
            }
            const raf1 = requestAnimationFrame(() => {
                const raf2 = requestAnimationFrame(() => {
                    setEnableTransition(true)
                })
                return () => cancelAnimationFrame(raf2)
            })
            return () => cancelAnimationFrame(raf1)
        }
    }, [enableTransition])

    // Touch swipe handlers
    const handleTouchStart = (e: React.TouchEvent) => {
        touchStartX.current = e.touches[0].clientX
    }

    const handleTouchEnd = (e: React.TouchEvent) => {
        if (touchStartX.current === null) return
        const touchEndX = e.changedTouches[0].clientX
        const deltaX = touchEndX - touchStartX.current
        if (Math.abs(deltaX) > 40) {
            if (deltaX > 0) {
                prevSlide()
            } else {
                nextSlide()
            }
        }
        touchStartX.current = null
    }

    function positionOf(index: number) {
        const distance = index - currentIndex
        const otherCopy = currentIndex >= 2 * count ? distance + count : currentIndex < count ? distance - count : distance
        return {
            isCycleActive: distance === 0 || otherCopy === 0,
            isCyclePrev: distance === -1 || otherCopy === -1,
            isCycleNext: distance === 1 || otherCopy === 1,
        }
    }

    const handleSlideClick = (index: number, link: string) => {
        if (isAnimating || !enableTransition) return
        const { isCycleActive, isCyclePrev, isCycleNext } = positionOf(index)

        if (isCycleActive) {
            track('carousel_click', { product: slides[index % count].id, target: link })
            navigate(link)
        } else if (isCyclePrev) {
            prevSlide()
        } else if (isCycleNext) {
            nextSlide()
        } else {
            goToSlide(index % slides.length)
        }
    }

    const activeModIndex = currentIndex % slides.length

    const getAccentClasses = (color: SlideItem['accentColor']) => {
        switch (color) {
            case 'sky':
                return {
                    badge: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
                    cta: 'bg-sky-500 hover:bg-sky-400 text-black border-sky-300 shadow-lg shadow-sky-950/50',
                    glow: 'rgba(14, 165, 233, 0.3)'
                }
            case 'amber':
                return {
                    badge: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
                    cta: 'bg-amber-500 hover:bg-amber-400 text-black border-amber-300 shadow-lg shadow-amber-950/50',
                    glow: 'rgba(245, 158, 11, 0.3)'
                }
            case 'emerald':
            default:
                return {
                    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
                    cta: 'bg-[#3c8527] hover:bg-[#4ea632] text-white border-black shadow-lg shadow-emerald-950/50',
                    glow: 'rgba(16, 185, 129, 0.3)'
                }
        }
    }

    return (
        <div
            ref={carouselRef} data-carousel="hero"
            className={`relative w-full max-w-7xl mx-auto overflow-visible select-none ${fontClass}`}
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
        >
            {/* Sliding Track */}
            <div
                ref={trackRef}
                onTransitionEnd={handleTransitionEnd}
                className="flex items-stretch md:items-center"
                style={{
                    gap: `${gapPx}px`,
                    transform: `translateX(calc(${(100 - slideWidthPercent) / 2}% - ${currentIndex} * (${slideWidthPercent}% + ${gapPx}px)))`,
                    transition: enableTransition && !reducedMotion ? 'transform 650ms cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
                    willChange: 'transform'
                }}
            >
                {extendedSlides.map((slide, index) => {
                    const { isCycleActive, isCyclePrev, isCycleNext } = positionOf(index)
                    const isFar = !isCycleActive && !isCyclePrev && !isCycleNext
                    const slideAccent = getAccentClasses(slide.accentColor)

                    return (
                        <div
                            key={`${slide.id}-${index}`}
                            onClick={() => handleSlideClick(index, slide.ctaLink)}
                            aria-hidden={index !== currentIndex}
                            className={`flex-none w-[82%] flex flex-col bg-[#0d0d0f]/95 md:block md:aspect-video md:bg-transparent relative select-none overflow-hidden cursor-pointer ${
                                isFar
                                    ? 'opacity-0 pointer-events-none invisible z-0'
                                    : isCycleActive
                                        ? 'opacity-100 z-20 border border-white/20'
                                        : 'opacity-70 hover:opacity-95 z-10 border border-white/10 hover:border-white/20'
                            }`}
                            style={{
                                transition: enableTransition && !reducedMotion
                                    ? 'transform 700ms ease-out, opacity 700ms ease-out, filter 700ms ease-out, border-color 700ms ease-out, box-shadow 700ms ease-out'
                                    : 'none',
                                transform: isCycleActive
                                    ? 'scale(1) perspective(1200px) rotateY(0deg)'
                                    : isCyclePrev
                                        ? 'scale(0.92) perspective(1200px) rotateY(3.5deg)'
                                        : 'scale(0.92) perspective(1200px) rotateY(-3.5deg)',
                                transformOrigin: isCyclePrev ? 'right center' : isCycleNext ? 'left center' : 'center center',
                                maskImage: isCyclePrev
                                    ? 'linear-gradient(to left, rgba(0,0,0,1) 0%, rgba(0,0,0,0.85) 15%, rgba(0,0,0,0.45) 30%, rgba(0,0,0,0.08) 44%, transparent 50%, transparent 100%)'
                                    : isCycleNext
                                        ? 'linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0.85) 15%, rgba(0,0,0,0.45) 30%, rgba(0,0,0,0.08) 44%, transparent 50%, transparent 100%)'
                                        : 'none',
                                WebkitMaskImage: isCyclePrev
                                    ? 'linear-gradient(to left, rgba(0,0,0,1) 0%, rgba(0,0,0,0.85) 15%, rgba(0,0,0,0.45) 30%, rgba(0,0,0,0.08) 44%, transparent 50%, transparent 100%)'
                                    : isCycleNext
                                        ? 'linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0.85) 15%, rgba(0,0,0,0.45) 30%, rgba(0,0,0,0.08) 44%, transparent 50%, transparent 100%)'
                                        : 'none',
                                boxShadow: isCycleActive
                                    ? `0 25px 60px -12px rgba(0, 0, 0, 0.95), 0 0 45px -5px ${slideAccent.glow}, 0 0 0 1px rgba(255, 255, 255, 0.15)`
                                    : '0 10px 30px -10px rgba(0, 0, 0, 0.7)',
                                filter: isCycleActive ? 'brightness(1) saturate(1)' : 'brightness(0.65) saturate(0.85)'
                            }}
                            title={`${slide.badge} - ${slide.title}`}
                        >
                            <div className="relative w-full aspect-video md:h-full overflow-hidden shrink-0">
                                <img
                                    src={slide.image}
                                    alt={slide.imageAlt}
                                    loading={isFar ? 'lazy' : 'eager'}
                                    fetchPriority={index === count ? 'high' : isFar ? 'low' : undefined}
                                    decoding="async"
                                    className="w-full h-full object-contain bg-[#0d0d0f]"
                                />
                            </div>

                            {/* Cinema Depth Vignette for peeking slides */}
                            <div
                                className={`absolute inset-0 z-40 pointer-events-none ${
                                    isCycleActive
                                        ? 'opacity-0'
                                        : isCyclePrev
                                            ? 'opacity-100 bg-gradient-to-r from-black/80 via-black/30 to-transparent'
                                            : 'opacity-100 bg-gradient-to-l from-black/80 via-black/30 to-transparent'
                                }`}
                                style={{
                                    transition: enableTransition && !reducedMotion ? 'opacity 500ms ease-out' : 'none'
                                }}
                            />

                            {/* Slide Bottom Dock: below image on mobile (< md), overlaid on desktop (md+) */}
                            <div
                                inert={index !== currentIndex}
                                className={`relative z-30 flex flex-1 flex-col items-start justify-between gap-2.5 p-3 bg-[#0d0d0f]/95 border-t border-white/10 md:flex-initial md:absolute md:bottom-4 md:inset-x-4 md:flex-row md:items-center md:gap-3 md:p-4 md:bg-black/80 md:backdrop-blur-md md:border md:border-white/10 md:shadow-2xl ${
                                    isCycleActive
                                        ? 'opacity-100 translate-y-0 pointer-events-auto'
                                        : 'opacity-100 translate-y-0 pointer-events-none md:opacity-0 md:translate-y-4'
                                }`}
                                style={{
                                    transition: enableTransition && !reducedMotion ? 'opacity 500ms ease-out, transform 500ms ease-out' : 'none'
                                }}
                            >
                                <div className="flex min-w-0 flex-col gap-1 md:gap-1.5 max-w-xl text-left w-full md:w-auto">
                                    <div className="flex flex-wrap items-center gap-x-2">
                                        <span className={`inline-block px-1.5 md:px-2 py-0.5 text-[10px] md:text-xs font-mono tracking-wider border backdrop-blur-md ${slide.id === 'pet' ? '' : 'uppercase'} ${slideAccent.badge}`}>
                                            {slide.badge}
                                        </span>
                                        {/* Slide Indicators */}
                                        <div className="flex items-center">
                                            {slides.map((item, idx) => (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation()
                                                        if (!e.detail && !isAnimating && enableTransition && idx !== activeModIndex) {
                                                            restoreIndicatorFocus.current = true
                                                        }
                                                        goToSlide(idx)
                                                    }}
                                                    className="group inline-grid size-7 place-items-center cursor-pointer border-none bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-white"
                                                    aria-label={`${idx + 1} / ${slides.length} · ${item.title}`}
                                                    aria-pressed={idx === activeModIndex}
                                                    data-slide-current={index === currentIndex && idx === activeModIndex ? '' : undefined}
                                                >
                                                    <span className={`h-1.5 transition-all ${idx === activeModIndex
                                                        ? 'w-5 bg-white'
                                                        : 'w-2 bg-white/40 group-hover:bg-white/70'}`} />
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <h2 className={`m-0 text-sm sm:text-base md:text-xl lg:text-2xl font-bold text-white tracking-wide leading-tight ${fontClass}`}>
                                        {slide.title}
                                    </h2>

                                    <p className={`m-0 text-xs md:text-sm text-white/75 leading-normal ${fontClass}`}>
                                        {slide.desc}
                                    </p>
                                </div>

                                <div className={`flex max-w-full justify-end gap-2 self-end md:self-auto shrink-0 ${
                                    slide.id === 'pet' && slide.secondaryCta
                                        ? 'md:max-w-[48%] max-[360px]:*:px-1 md:max-lg:*:px-2 md:max-lg:*:text-xs'
                                        : 'flex-wrap items-center'
                                }`}>
                                    <Link
                                        to={slide.ctaLink}
                                        onClick={(e) => { e.stopPropagation(); track('carousel_click', { product: slide.id, target: slide.ctaLink }) }}
                                        className={`${ctaClass} ${slideAccent.cta} ${fontClass}`}
                                    >
                                        <span>{slide.ctaText}</span>
                                        <Icon icon="pixelarticons:chevron-right" className="text-sm md:text-base" aria-hidden="true" />
                                    </Link>
                                    {slide.secondaryCta && (
                                        <Link
                                            to={slide.secondaryCta.link}
                                            onClick={(e) => { e.stopPropagation(); track('carousel_click', { product: slide.id, target: slide.secondaryCta?.link }) }}
                                            className={`${ctaClass} border-white/25 bg-white/5 text-white hover:border-white/50 hover:bg-white/15 ${fontClass}`}
                                        >
                                            <span>{slide.secondaryCta.text}</span>
                                            <Icon icon="pixelarticons:chevron-right" className="text-sm md:text-base" aria-hidden="true" />
                                        </Link>
                                    )}
                                </div>
                            </div>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
