import { Icon } from '@iconify/react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { LangData } from '../constants/lang'
import { PUBLIC_NAV_ITEMS, TOP_NAV_ITEMS, resolveSubNavLink } from '../constants/nav'

const primary = TOP_NAV_ITEMS.filter(item => item.key !== 'pro' && item.key !== 'public')
const more = [...TOP_NAV_ITEMS.filter(item => item.key === 'pro'), ...PUBLIC_NAV_ITEMS]

export function MobileNavigation({ current, userId }: { current: LangData, userId?: string }) {
    const location = useLocation()
    const section = location.pathname.split('/')[1].toLowerCase() || 'home'
    const active = primary.find(item => item.key === section)
    const links = active && 'children' in active ? active.children : []
    const [expanded, setExpanded] = useState(false)
    const trigger = useRef<HTMLButtonElement>(null)
    const navigation = useRef<HTMLElement>(null)
    const panelId = useId()

    useEffect(() => {
        if (!expanded) return
        const dismiss = (event: Event) => {
            if (!navigation.current?.contains(event.target as Node)) setExpanded(false)
        }
        const desktop = window.matchMedia?.('(min-width: 64rem)')
        const close = () => setExpanded(false)
        desktop?.addEventListener('change', close)
        document.addEventListener('pointerdown', dismiss)
        document.addEventListener('focusin', dismiss)
        return () => {
            desktop?.removeEventListener('change', close)
            document.removeEventListener('pointerdown', dismiss)
            document.removeEventListener('focusin', dismiss)
        }
    }, [expanded])

    return (
        <nav ref={navigation} aria-label={current.nav.menu}
            className={`mobile-navigation lg:hidden ${current.fontClass}`}
            onKeyDown={event => {
                if (event.key !== 'Escape' || !expanded) return
                event.preventDefault()
                setExpanded(false)
                trigger.current?.focus()
            }}>
            <div className="mobile-primary">
                {primary.map(item => (
                    <Link key={item.key} to={item.path}
                        aria-current={!expanded && active === item ? 'location' : undefined}
                        onClick={() => setExpanded(false)}>
                        <Icon icon={item.icon} aria-hidden="true" />
                        <span>{current.nav[item.key]}</span>
                    </Link>
                ))}
                <button ref={trigger} type="button" aria-expanded={expanded} aria-controls={panelId}
                    aria-current={section === 'public' || section === 'pro' ? 'location' : undefined}
                    onClick={() => setExpanded(!expanded)}>
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M2 10h4v4H2zM10 10h4v4h-4zM18 10h4v4h-4z" />
                    </svg>
                    <span>{current.nav.more}</span>
                </button>
            </div>
            <div id={panelId} className="mobile-more" hidden={!expanded}>
                {more.map(item => {
                    const { target, isActive } = resolveSubNavLink(item.path, location)
                    return (
                        <Link key={item.key} to={target} aria-current={isActive ? 'page' : undefined}
                            onClick={() => setExpanded(false)}>
                            <Icon icon={item.icon} aria-hidden="true" />
                            {current.nav[item.key]}
                        </Link>
                    )
                })}
            </div>
            {links.length > 1 && (
                <div className="mobile-secondary" inert={expanded}>
                    {links.map(item => {
                        const { target, isActive } = resolveSubNavLink(item.path, location, userId)
                        return (
                            <Link key={item.key} to={target} aria-current={isActive ? 'page' : undefined}>
                                <Icon icon={item.icon} aria-hidden="true" />
                                <span>{current.nav[item.key]}</span>
                            </Link>
                        )
                    })}
                </div>
            )}
        </nav>
    )
}
