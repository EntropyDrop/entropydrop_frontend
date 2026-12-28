import { Icon } from '@iconify/react'
import { useState, useEffect, type ReactNode } from 'react'

import { Link, useLocation } from 'react-router-dom'
import { isPetNavCurrent, petNavTarget } from '../utils/petRoute'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { UserMenu } from './UserMenu'
import { ErrorModal } from './ErrorModal'
import { ProfileSetup } from './ProfileSetup'

import { type LangKey, type LangData, getHtmlLang } from '../constants/lang'
import { LanguageContext } from '../context/LanguageContext'

import { SPACE_NAV_ITEMS, SKIN_NAV_ITEMS, PET_NAV_ITEMS, FIGURE_NAV_ITEMS, TOP_NAV_ITEMS, PUBLIC_NAV_ITEMS } from '../constants/nav'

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
    const { user, setUser } = useCurrentUser()
    const [errorModal, setErrorModal] = useState({ isOpen: false, title: '', message: '' })
    const isHomeSection = location.pathname === '/'
    const isPetSection = /^\/pet(?:\/|$)/i.test(location.pathname)
    const isSpaceSection = location.pathname === '/space' || location.pathname.startsWith('/space/')
    const isFigureSection = location.pathname.startsWith('/figure')
    const isSkinSection = location.pathname.startsWith('/skin')
    const isProSection = location.pathname === '/pro' || location.pathname.startsWith('/pro/')
    const isPublicSection = location.pathname.startsWith('/public')

    const activeSubNavItems = isHomeSection
        ? []
        : isPetSection
        ? PET_NAV_ITEMS
        : isSpaceSection
        ? SPACE_NAV_ITEMS
        : isFigureSection
        ? FIGURE_NAV_ITEMS
        : isSkinSection
            ? SKIN_NAV_ITEMS
            : isPublicSection
                ? PUBLIC_NAV_ITEMS
                : []

    const normalizedPath = location.pathname.replace(/\/+$/, '') || '/'
    const pageOwnsGoogleSignIn = normalizedPath === '/space/login' || normalizedPath === '/space/authorize'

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

    return (
        <div className="relative w-screen h-screen bg-[#111] overflow-x-hidden overflow-y-auto overscroll-y-none">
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
                        <span className="whitespace-nowrap text-base min-[360px]:text-xl sm:text-4xl md:text-5xl lg:text-3xl xl:text-4xl min-[1400px]:text-5xl leading-tight">{current.title}</span>
                        {current.subtitle ? <span className="text-balance leading-tight sm:text-base md:text-xl lg:text-sm xl:text-lg min-[1400px]:text-xl text-gray-400 hidden sm:block">{current.subtitle}</span> : null}
                        <span className="sr-only">{current.nav.home}</span>
                    </Link>

                    <div className="flex items-center gap-2 sm:gap-4 xl:gap-6 shrink-0">
                        {/* Stacked Navigation Container */}
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                            {/* Top Row: Switcher and UserMenu */}
                            <div className="flex items-center gap-2 xl:gap-4 shrink-0">
                                {/* First-Level Navigation Switcher */}
                                <nav aria-label={current.nav.menu} className="relative z-[9999] hidden lg:flex items-center border border-white/10 p-0.5 bg-black/40 backdrop-blur-md gap-0.5 pointer-events-auto shrink-0">
                                    {TOP_NAV_ITEMS.map((item) => {
                                        const isCurrentSection = item.key === 'home'
                                            ? isHomeSection
                                            : item.key === 'pet'
                                            ? isPetSection
                                            : item.key === 'space'
                                            ? isSpaceSection
                                            : item.key === 'skin'
                                            ? isSkinSection
                                            : item.key === 'figure'
                                            ? isFigureSection
                                            : item.key === 'pro'
                                            ? isProSection
                                            : location.pathname.startsWith(item.path)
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
                                    lang={lang}
                                    setLang={setLang}
                                    isAuto={isAuto}
                                    setIsAuto={setIsAuto}
                                />}
                            </div>

                            {/* Second-Level Sub-Navigation */}
                            <div className="relative z-[9999] hidden lg:flex gap-5 sm:gap-7 shrink-0 pointer-events-auto items-center h-8">
                                {activeSubNavItems.map((item) => {
                                    const target = petNavTarget(item.path, location, user?.id)
                                    const isActive = isPetSection
                                        ? isPetNavCurrent(target, location.pathname)
                                        : item.path === '/skin/'
                                        ? (location.pathname === '/skin/' || location.pathname === '/skin')
                                        : (location.pathname === item.path || location.pathname.startsWith(item.path + '/'))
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
}

function LightweightBackground() {
    return (
        <div className="absolute inset-0 bg-[#111]">
            <div className="absolute inset-0 opacity-25 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.7)_1px,transparent_1.5px)] bg-[length:32px_32px]" />
        </div>
    )
}
