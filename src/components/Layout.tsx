import { useSiteAnalytics } from '../hooks/useSiteAnalytics'
import { Icon } from '@iconify/react'
import { useState, useEffect, useRef, type ReactNode } from 'react'

import { Link, useLocation } from 'react-router-dom'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { UserMenu } from './UserMenu'
import { MobileNavigation } from './MobileNavigation'
import { ErrorModal } from './ErrorModal'
import { ProfileSetup } from './ProfileSetup'

import { type LangKey, type LangData, getHtmlLang } from '../constants/lang'
import { LanguageContext } from '../context/LanguageContext'

import { TOP_NAV_ITEMS, resolveSubNavLink } from '../constants/nav'

interface LayoutProps {
    children: ReactNode
    lang: LangKey
    setLang: (l: LangKey) => void
    isAuto: boolean
    setIsAuto: (a: boolean) => void
    current: LangData
}

export function Layout({ children, lang, setLang, isAuto, setIsAuto, current }: LayoutProps) {
    const location = useLocation()
    const { user, setUser, isLoading, profileUnavailable } = useCurrentUser()
    useSiteAnalytics(location.pathname, lang, user, isLoading || profileUnavailable)
    const proExpiry = user?.is_pro ? user.pro_expires_at : null
    const [errorModal, setErrorModal] = useState({ isOpen: false, title: '', message: '' })
    const isHomeSection = location.pathname === '/'
    const sectionKey = isHomeSection ? 'home' : location.pathname.split('/')[1]?.toLowerCase()
    const activeSection = TOP_NAV_ITEMS.find(item => item.key === sectionKey)
    const activeSubNavItems = activeSection && 'children' in activeSection ? activeSection.children : []

    const normalizedPath = location.pathname.replace(/\/+$/, '') || '/'
    const pageOwnsGoogleSignIn = normalizedPath === '/space/login' || normalizedPath === '/space/authorize'
    const brandTitle = useRef<HTMLSpanElement>(null)
    const actions = useRef<HTMLDivElement>(null)
    const [compactSignIn, setCompactSignIn] = useState(false)
    const fullRowWidth = useRef(0)

    // Refresh the shared profile once, even when the user stays on the same
    // page through expiry. Only the server decides whether Pro was renewed.
    useEffect(() => {
        if (!proExpiry) return
        const deadline = Date.parse(proExpiry)
        if (!Number.isFinite(deadline)) return
        let timer: number | undefined
        const checkExpiry = () => {
            window.clearTimeout(timer)
            if (document.hidden) return
            const remaining = deadline - Date.now()
            if (remaining > 0) {
                // A prepaid term can outlast the browser's signed 32-bit timer.
                timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647))
                return
            }
            document.removeEventListener('visibilitychange', checkExpiry)
            window.dispatchEvent(new Event('user-updated'))
        }
        document.addEventListener('visibilitychange', checkExpiry)
        checkExpiry()
        return () => {
            window.clearTimeout(timer)
            document.removeEventListener('visibilitychange', checkExpiry)
        }
    }, [proExpiry, user?.id])

    // Google sizes its button after the fonts and the localized iframe load.
    // Keep the last full width while compact so the smaller icon cannot trigger a resize loop.
    useEffect(() => {
        const title = brandTitle.current
        const row = actions.current
        if (!title || !row || user || pageOwnsGoogleSignIn || typeof ResizeObserver === 'undefined') return
        const measure = () => {
            const bounds = row.getBoundingClientRect()
            if (!compactSignIn) fullRowWidth.current = bounds.width
            const available = bounds.right - title.getBoundingClientRect().right - 8
            setCompactSignIn(fullRowWidth.current > available)
        }
        const observer = new ResizeObserver(measure)
        observer.observe(title)
        observer.observe(row)
        window.addEventListener('resize', measure)
        return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
    }, [compactSignIn, pageOwnsGoogleSignIn, user])

    // Keep <html lang> in sync with the current language
    useEffect(() => {
        document.documentElement.lang = getHtmlLang(lang)
    }, [lang])


    useEffect(() => {
        const handleGlobalError = (e: Event) => {
            const { title, message } = (e as CustomEvent<{ title: string; message: string }>).detail
            setErrorModal({
                isOpen: true,
                title,
                message
            });
        };
        window.addEventListener('global-error', handleGlobalError);
        return () => window.removeEventListener('global-error', handleGlobalError);
    }, []);



    const handleBrandClick = () => {
        if (!isHomeSection) return
        const behavior: ScrollBehavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        document.querySelectorAll<HTMLElement>('.overflow-y-auto').forEach((scroller) => {
            if (scroller.scrollTop > 0) {
                scroller.scrollTo({ top: 0, behavior })
            }
        })
        if (window.scrollY > 0) {
            window.scrollTo({ top: 0, behavior })
        }
    }

    const viewport = (
        <div className="relative min-h-0 min-w-0 bg-[#111] overflow-x-hidden overflow-y-auto overscroll-y-none">
            {/* Top Navigation: intentionally no z-index here so UserMenu can stack above MCModal while navbar elements stay below it */}
            <header className="absolute top-0 left-0 right-0 py-3 sm:py-5 pointer-events-none">
                <div className="max-w-7xl mx-auto px-2 min-[360px]:px-4 sm:px-6 lg:px-5 xl:px-8 flex flex-row justify-between items-center gap-2 lg:gap-3 xl:gap-4">
                    <Link
                        to="/"
                        onClick={handleBrandClick}
                        aria-current={isHomeSection ? 'page' : undefined}
                        title={current.nav.home}
                        className={`brand-home-link relative z-[9999] text-white text-left ${current.fontClass} flex flex-col justify-center min-w-0 min-h-10 sm:min-h-0 pointer-events-auto cursor-pointer no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-400`}
                        style={{ textShadow: '2px 2px 0px #000' }}
                    >
                        <span ref={brandTitle} className="w-max whitespace-nowrap text-base min-[360px]:text-xl sm:text-4xl md:text-5xl lg:text-3xl xl:text-4xl min-[1400px]:text-5xl leading-tight">{current.title}</span>
                        {current.subtitle ? <span className="text-balance leading-tight sm:text-base md:text-xl lg:text-sm xl:text-lg min-[1400px]:text-xl text-gray-400 hidden sm:block">{current.subtitle}</span> : null}
                        <span className="sr-only">{current.nav.home}</span>
                    </Link>

                    <div className="flex items-center gap-2 sm:gap-4 xl:gap-6 shrink-0">
                        {/* Stacked Navigation Container */}
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                            {/* Top Row: Switcher and UserMenu */}
                            <div ref={actions} className="flex items-center gap-2 xl:gap-4 shrink-0">
                                {/* First-Level Navigation Switcher */}
                                <nav aria-label={current.nav.menu} className="relative z-[9999] hidden lg:flex items-center border border-white/10 p-0.5 bg-black/40 backdrop-blur-md gap-0.5 pointer-events-auto shrink-0">
                                    {TOP_NAV_ITEMS.map((item) => {
                                        const isCurrentSection = item === activeSection
                                        return (
                                            <Link
                                                key={item.key}
                                                to={item.path}
                                                title={item.key === 'pet' ? current.pet.title : undefined}
                                                aria-current={isCurrentSection ? 'page' : undefined}
                                                className={`px-2 xl:px-2.5 py-1.5 text-xs xl:text-[13px] min-[1400px]:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors flex items-center gap-1 xl:gap-1.5 no-underline border-none ${isCurrentSection
                                                    ? 'bg-[#3c8527] text-white shadow-sm'
                                                    : 'text-white/60 hover:text-white hover:bg-white/5'
                                                    } ${current.fontClass}`}
                                            >
                                                <Icon icon={item.icon} aria-hidden="true" className="hidden min-[70rem]:block text-xs xl:text-sm min-[1400px]:text-base shrink-0" />
                                                <span>{current.nav[item.key as keyof typeof current.nav]}</span>
                                            </Link>
                                        )
                                    })}
                                </nav>

                                {!pageOwnsGoogleSignIn && <UserMenu
                                    current={current}
                                    compactSignIn={compactSignIn}
                                    lang={lang}
                                    setLang={setLang}
                                    isAuto={isAuto}
                                    setIsAuto={setIsAuto}
                                />}
                            </div>

                            {/* Second-Level Sub-Navigation */}
                            <div className="relative z-[9999] hidden lg:flex gap-5 sm:gap-7 shrink-0 pointer-events-auto items-center h-8">
                                {activeSubNavItems.map((item) => {
                                    const { target, isActive } = resolveSubNavLink(item.path, location, user?.id)
                                    const label = current.nav[item.key as keyof typeof current.nav]
                                    return (
                                        <Link
                                            key={item.key}
                                            to={target}
                                            aria-current={isActive ? 'page' : undefined}
                                            className={`group flex items-center gap-2 text-white transition-all no-underline transform hover:scale-105 active:scale-95 ${isActive ? 'opacity-100' : 'opacity-65 hover:opacity-100'
                                                }`}
                                        >
                                            <Icon
                                                icon={item.icon}
                                                className="text-base sm:text-xl"
                                                style={{ imageRendering: 'pixelated' }}
                                            />
                                            <span className={`text-xs sm:text-base ${current.fontClass}`}>{label}</span>
                                            {isActive && (
                                                <div className="w-1.5 h-1.5 bg-green-500 animate-pulse ml-0.5" />
                                            )}
                                        </Link>
                                    )
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </header>

            <div className="absolute inset-0 z-0"><LightweightBackground /></div>
            <LanguageContext value={{ lang, setLang, isAuto, setIsAuto, current }}>
                <main className="min-h-full">{children}</main>
                {user?.profile_setup_completed === false && <ProfileSetup key={user.id} user={user} current={current} onSaved={setUser} />}
            </LanguageContext>

            <ErrorModal
                isOpen={errorModal.isOpen}
                title={errorModal.title}
                message={errorModal.message}
                onClose={() => setErrorModal({ ...errorModal, isOpen: false })}
                current={current}
            />
        </div>
    )

    // Absolute page panels and their independent scrollers end above the navigation.
    return (
        <div className="grid h-screen max-lg:h-dvh grid-rows-[minmax(0,1fr)_auto]">
            {viewport}
            {!pageOwnsGoogleSignIn && (
                <MobileNavigation key={location.key} current={current} userId={user?.id} />
            )}
        </div>
    )
}

function LightweightBackground() {
    return (
        <div className="absolute inset-0 bg-[#111]">
            <div className="absolute inset-0 opacity-25 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.7)_1px,transparent_1.5px)] bg-[length:32px_32px]" />
        </div>
    )
}
