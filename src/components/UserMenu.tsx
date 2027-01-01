import { track } from '../utils/analytics'
import { formatCreditAmount } from '../utils/creditAmount'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { useVisiblePolling } from '../hooks/useVisiblePolling'
import { FigureOrderNotification } from './FigureOrderNotification'
import { NotificationActionLink } from './NotificationActionLink'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useSkinAvatar } from '../hooks/useSkinAvatar'
import { Icon } from '@iconify/react'
import { useState, useRef, useId, useEffect, lazy, Suspense, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getGoogleSignInLocale, getIntlLocale, type LangData, type LangKey } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'
import { revokeAuthSession } from '../utils/authClient'
import { TOP_NAV_ITEMS, resolveSubNavLink } from '../constants/nav'
import { SkinAvatarDisplay, SkinAvatarImage } from './SkinAvatarImage'

const GoogleSignInButton = lazy(() => import('./GoogleSignInButton').then(m => ({ default: m.GoogleSignInButton })))

interface UserMenuProps {
    current: LangData
    compactSignIn?: boolean
    lang?: LangKey
    setLang?: (l: LangKey) => void
    isAuto?: boolean
    setIsAuto?: (a: boolean) => void
}

interface GoogleCredentialResponse {
    credential?: string
}

interface NotificationInfo {
    id: string | number
    senderAvatar?: string
    senderSkinUrl?: string
    senderName: string
    type: string
    postId?: string | number
    postTitle?: string
    orderId?: string
    message?: string
    actionUrl?: string | null
    createdAt: string
    isRead: boolean
}

interface NotificationsResponse {
    notifications: NotificationInfo[]
    unread_count: number
    total: number
    page: number
}

function formatLocaleText(template: string, values: Record<string, string | number>) {
    return Object.entries(values).reduce(
        (text, [key, value]) => text.replace(`{${key}}`, String(value)),
        template
    )
}

function getNotificationActionLabel(current: LangData, type: string) {
    if (type === 'like') return current.user.notifications.like
    if (type === 'comment') return current.user.notifications.comment
    if (type === 'reply') return current.user.notifications.reply
    return ''
}

function isCreditNotification(type: string) {
    return type === 'daily_login' || type === 'monthly_login' || type === 'subscription_grant' || type === 'system_gift'
}

export function UserMenu({ current, compactSignIn }: UserMenuProps) {
    const [menuOpen, setIsOpen] = useState(false)
    const [isRetryingProfile, startProfileRetry] = useTransition()
    const { user, setUser, refresh, isLoading: isUserLoading, profileUnavailable } = useCurrentUser()
    const picture = user?.avatar_source === 'google' && user.profile_setup_completed !== false && !user.skin_url
        ? user.confirmed_google_picture : null
    const avatar = useSkinAvatar(user?.skin_url, picture, user?.id)
    const isMenuLoading = isUserLoading || avatar.isLoading || isRetryingProfile
    const isOpen = menuOpen && !isMenuLoading && !profileUnavailable
    const menuRef = useRef<HTMLDivElement>(null)
    const trigger = useRef<HTMLButtonElement>(null)
    const menuId = useId()
    const notifTrigger = useRef<HTMLButtonElement>(null)
    const notifId = useId()
    const navigate = useNavigate()

    const [isNotifOpen, setIsNotifOpen] = useState(false)
    const [notifications, setNotifications] = useState<NotificationInfo[]>([])
    const notifRef = useRef<HTMLDivElement>(null)

    const [unreadCount, setUnreadCount] = useState(0)
    const [notifPage, setNotifPage] = useState(1)
    const [totalNotifs, setTotalNotifs] = useState(0)
    const [notifPageSize] = useState(10)

    useEffect(() => {
        const handleLogoutEvent = () => {
            import('@react-oauth/google')
                .then(({ googleLogout }) => googleLogout())
                .catch(() => undefined)
            setUser(null)
            setIsOpen(false)
            // Return to Discovery when the session ends on a protected page.
            const protectedRoutes = ['/skin/orders', '/skin/collection', '/monitor', '/skin/generate']
            const isProtected = protectedRoutes.some(route => 
                window.location.pathname === route || window.location.pathname.startsWith(route + '/')
            )
            if (isProtected) {
                navigate('/skin/')
            }
        }
        window.addEventListener('logout', handleLogoutEvent)

        return () => {
            window.removeEventListener('logout', handleLogoutEvent)
        }
    }, [navigate, setUser])

    const notificationRequests = useLatestRequest()
    const lastInbox = useRef<NotificationsResponse | null>(null)
    const markingRead = useRef(new Set<NotificationInfo['id']>())
    const fetchNotifications = async () => {
        const ticket = notificationRequests.begin()
        try {
            const res = await apiFetch(`/api/forum/notifications?page=${notifPage}&page_size=${notifPageSize}`, {
                signal: ticket.signal, skipGlobalError: true,
            })
            if (res.ok) {
                const data = await apiResponseJson(res) as NotificationsResponse
                if (!ticket.isCurrent()) return
                // Counts cover all pages. On page one a new message can also replace
                // an old one without changing either count.
                const previous = lastInbox.current
                const newest = data.notifications[0]
                const receivedMail = data.unread_count > (previous?.unread_count ?? 0)
                    || (previous && data.total > previous.total)
                    || (data.page === 1 && previous?.page === 1 && newest && !newest.isRead
                        && !previous.notifications.some(item => item.id === newest.id))
                lastInbox.current = data
                setNotifications(data.notifications)
                setUnreadCount(data.unread_count)
                setTotalNotifs(data.total)
                if (receivedMail) window.dispatchEvent(new Event('user-updated'))
            }
        } catch (e) {
            if (ticket.isCurrent()) console.error('Failed to fetch notifications', e)
        }
    }
    const handleToggleNotif = () => {
        const nextIsNotifOpen = !isNotifOpen
        setIsNotifOpen(nextIsNotifOpen)
        if (nextIsNotifOpen) {
            setIsOpen(false)
            setNotifPage(1)
            if (notifPage === 1) void fetchNotifications()
        }
    }

    const handleMarkAllRead = async () => {
        try {
            const res = await apiFetch('/api/forum/notifications/read-all', {
                method: 'POST',
                skipGlobalError: true
            })
            if (res.ok) {
                notificationRequests.cancel()
                setNotifications(prev => prev.map(n => ({ ...n, isRead: true })))
                setUnreadCount(0)
            }
        } catch (e) {
            console.error(e)
        }
    }

    const markNotificationRead = async (notification: NotificationInfo) => {
        if (notification.isRead || markingRead.current.has(notification.id)) return
        markingRead.current.add(notification.id)
        try {
            const response = await apiFetch(`/api/forum/notifications/${notification.id}/read`, {
                method: 'POST', skipGlobalError: true,
            })
            if (!response.ok) return
            notificationRequests.cancel()
            setUnreadCount(prev => Math.max(0, prev - 1))
            setNotifications(prev => prev.map(item => item.id === notification.id ? { ...item, isRead: true } : item))
        } catch (err) {
            console.error('Failed to mark notification as read', err)
        } finally {
            markingRead.current.delete(notification.id)
        }
    }

    useEffect(() => {
        notificationRequests.cancel()
        lastInbox.current = null
        setNotifications([])
        setUnreadCount(0)
        setTotalNotifs(0)
        setNotifPage(1)
    }, [user?.id, notificationRequests])
    useVisiblePolling(fetchNotifications, 30_000, user ? `${user.id}:${notifPage}` : null)

    const handleGoogleSuccess = async (credentialResponse: GoogleCredentialResponse) => {
        try {
            const res = await apiFetch('/api/auth/google', {
                method: 'POST',
                body: JSON.stringify({ token: credentialResponse.credential })
            })
            if (res.ok) {
                const data = await apiResponseJson(res)
                localStorage.setItem('token', data.access_token)
                if (data.user?.is_admin === false) track('login_success')
                window.dispatchEvent(new Event('auth-token-updated'))
                setUser(data.user)
            } else {
                track('login_failed', { reason: 'request' })
                console.error('Login failed')
            }
        } catch (err) {
            track('login_failed', { reason: 'request' })
            console.error(err)
        }
    }

    const [isLoggingOut, setIsLoggingOut] = useState(false)
    const loggingOutRef = useRef(false)

    const handleLogout = async () => {
        if (loggingOutRef.current) return
        loggingOutRef.current = true
        setIsLoggingOut(true)
        try {
            import('@react-oauth/google')
                .then(({ googleLogout }) => googleLogout())
                .catch(() => undefined)
            await revokeAuthSession()
            setUser(null)
            setIsOpen(false)
            window.dispatchEvent(new Event('logout'))
            navigate('/skin/') // Redirect to / (Discovery) on logout
        } finally {
            loggingOutRef.current = false
            setIsLoggingOut(false)
        }
    }

    const handleAgreeTerms = async () => {
        try {
            const res = await apiFetch('/api/users/agree_terms', {
                method: 'POST'
            })
            if (res.ok) {
                const data = await apiResponseJson(res)
                setUser(data)
            } else {
                console.error('Failed to agree terms')
            }
        } catch (err) {
            console.error(err)
        }
    }

    useEffect(() => {
        if (!isOpen && !isNotifOpen) return
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.preventDefault()
            if (isNotifOpen) {
                setIsNotifOpen(false)
                notifTrigger.current?.focus()
            } else {
                setIsOpen(false)
                trigger.current?.focus()
            }
        }
        document.addEventListener('keydown', closeOnEscape)
        return () => document.removeEventListener('keydown', closeOnEscape)
    }, [isOpen, isNotifOpen])

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                setIsOpen(false)
            }
            if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
                setIsNotifOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const accountLinkClass = 'flex items-center gap-2 px-3 py-2.5 text-xs text-white hover:bg-white/10 no-underline'

    return (
        <div className="relative z-[100000] pointer-events-auto flex items-center gap-2" ref={menuRef}>
            {isMenuLoading ? (
                <UserMenuPlaceholder current={current} />
            ) : profileUnavailable ? (
                <button
                    type="button"
                    onClick={() => startProfileRetry(async () => { await refresh(true) })}
                    className={`h-10 shrink-0 px-3 border border-white/10 bg-black/40 hover:bg-white/10 text-white/80 text-xs cursor-pointer ${current.fontClass}`}
                >
                    {current.user.retryProfile}
                </button>
            ) : user ? (
                <div className="flex items-center h-10 bg-black/40 border border-white/10 shrink-0">
                    <Link to="/credits" aria-label={`${current.user.credits} ${user.credits ?? 0}`}
                        className={`flex items-center gap-1 px-2.5 border-r border-white/10 h-full text-[10px] sm:text-xs text-[#a6df7a] hover:bg-white/5 transition-colors ${current.fontClass} select-none cursor-pointer border-none bg-transparent`}
                    >
                        <Icon icon="pixelarticons:zap" className="text-[#a6df7a] text-sm sm:text-base shrink-0" />
                        <span>{user.credits ?? 0}</span>
                    </Link>
                    <div className="relative shrink-0" ref={notifRef}>
                        <button
                            ref={notifTrigger}
                            aria-label={current.user.notifications.title}
                            aria-expanded={isNotifOpen}
                            aria-controls={isNotifOpen ? notifId : undefined}
                            onClick={handleToggleNotif}
                            className="relative flex items-center justify-center hover:bg-black/30 w-10 h-10 transition-colors cursor-pointer text-white/70 hover:text-white"
                        >
                            <Icon icon="pixelarticons:mail" className="text-2xl" />
                            {unreadCount > 0 && (
                                <span className="absolute top-1 right-1 w-2 h-2 bg-[#5cff5c] border border-black animate-pulse" />
                            )}
                        </button>
                        {isNotifOpen && (
                            <div id={notifId} className="absolute top-full right-0 mt-2 w-72 max-w-[calc(100vw-6rem)] max-h-[350px] overflow-y-auto custom-scrollbar bg-zinc-950/95 backdrop-blur-md border border-white/10 shadow-2xl z-[100001] animate-in fade-in slide-in-from-top-2 duration-200">
                                <div className="p-3 border-b border-black/20 bg-black/20 flex justify-between items-center">
                                    <span className={`text-white text-xs font-bold ${current.fontClass}`}>
                                        {current.user.notifications.title}
                                    </span>
                                    {unreadCount > 0 && (
                                        <button
                                            onClick={handleMarkAllRead}
                                            className={`text-[10px] text-green-400 hover:text-green-300 border-none bg-transparent cursor-pointer ${current.fontClass}`}
                                        >
                                            {current.user.notifications.markAllRead}
                                        </button>
                                    )}
                                </div>
                                <div className="flex flex-col">
                                    {notifications.length === 0 ? (
                                        <div className={`p-4 text-center text-white/40 text-xs ${current.fontClass}`}>
                                            {current.user.notifications.empty}
                                        </div>
                                    ) : (
                                        notifications.map(n => (
                                            <div
                                                key={n.id}
                                                onClick={async () => {
                                                    setIsNotifOpen(false);
                                                    if (n.type === 'digital_payment_overdue') {
                                                        navigate('/monitor#digital-checkouts');
                                                        window.dispatchEvent(new Event('show-overdue-payments'));
                                                    } else if (n.orderId) {
                                                        navigate(`/skin/orders?order=${encodeURIComponent(n.orderId)}`);
                                                    } else if (isCreditNotification(n.type)) {
                                                        navigate('/credits');
                                                    } else if (n.postId) {
                                                        navigate(`/figure/discussions?postId=${encodeURIComponent(String(n.postId))}`);
                                                    }
                                                    await markNotificationRead(n);
                                                }}
                                                className={`p-3 border-b border-white/5 hover:bg-white/5 flex gap-2.5 items-start cursor-pointer transition-colors ${!n.isRead ? 'bg-white/5' : ''} ${current.fontClass}`}
                                            >
                                                {n.orderId || isCreditNotification(n.type) || n.type === 'digital_payment_overdue' ? (
                                                    <span
                                                        role="img"
                                                        aria-label={current.user.notifications.systemNotification}
                                                        className="grid size-6 shrink-0 place-items-center border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                                                    >
                                                        <Icon icon="pixelarticons:bell" className="text-base" aria-hidden="true" />
                                                    </span>
                                                ) : (
                                                    <SkinAvatarImage
                                                        textureUrl={n.senderSkinUrl}
                                                        fallbackSrc={n.senderAvatar}
                                                        alt=""
                                                        className="size-6"
                                                        framed={false}
                                                    />
                                                )}
                                                <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                                                    <p className="text-[11px] text-white/90 leading-tight m-0 break-words">
                                                        {n.type === 'digital_payment_overdue' ? (
                                                            <strong className="text-amber-300">{current.user.notifications.paymentOverdue}</strong>
                                                        ) : n.orderId ? <FigureOrderNotification current={current} notification={n} /> : isCreditNotification(n.type) ? (
                                                            <span>
                                                                {n.type === 'daily_login'
                                                                    ? current.user.notifications.dailyLoginReward
                                                                    : n.type === 'monthly_login'
                                                                    ? current.user.notifications.monthlyLoginReward
                                                                    : n.type === 'subscription_grant'
                                                                    ? current.user.notifications.proReward
                                                                    : current.user.notifications.systemGift.replace('{reason}', (n.postTitle || '').split('|')[1] || '')
                                                                }
                                                                <span className="text-[#a6df7a] font-bold"> +{formatCreditAmount(current, n.type === 'system_gift' ? (n.postTitle || '').split('|')[0] : (n.postTitle ?? ''))}</span>
                                                            </span>
                                                        ) : (
                                                            <>
                                                                <strong className="text-white">@{n.senderName}</strong>{' '}
                                                                {getNotificationActionLabel(current, n.type)}
                                                                {n.postId && (
                                                                    <span className={`text-white/50 italic block truncate mt-0.5 text-[10px] ${current.fontClass}`}>
                                                                        "{n.postTitle}"
                                                                    </span>
                                                                )}
                                                            </>
                                                        )}
                                                    </p>
                                                    {n.type === 'system_gift' && (
                                                        <NotificationActionLink url={n.actionUrl} current={current} onOpen={() => { void markNotificationRead(n) }} />
                                                    )}
                                                    <span className={`text-[9px] text-white/30 mt-0.5 ${current.fontClass}`}>{n.createdAt}</span>
                                                </div>
                                                {!n.isRead && (
                                                    <span className="w-1.5 h-1.5 bg-[#5cff5c] shrink-0 mt-1.5" />
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>

                                {/* Compact page selectors for notifications */}
                                {totalNotifs > notifPageSize && (
                                    <div className="p-2 border-t border-black/20 bg-black/10 flex justify-between items-center text-[10px] font-pixel-hans text-white/60">
                                        <button
                                            type="button"
                                            disabled={notifPage === 1}
                                            onClick={(e) => { e.stopPropagation(); setNotifPage(p => Math.max(1, p - 1)); }}
                                            className="px-2 py-0.5 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white hover:text-white transition-colors"
                                        >
                                            &lt; {current.user.notifications.prev}
                                        </button>
                                        <span className="select-none">
                                            {formatLocaleText(current.user.notifications.pageLabel, {
                                                page: notifPage,
                                                total: Math.ceil(totalNotifs / notifPageSize),
                                            })}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={notifPage >= Math.ceil(totalNotifs / notifPageSize)}
                                            onClick={(e) => { e.stopPropagation(); setNotifPage(p => Math.min(Math.ceil(totalNotifs / notifPageSize), p + 1)); }}
                                            className="px-2 py-0.5 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white hover:text-white transition-colors"
                                        >
                                            {current.user.notifications.next} &gt;
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="h-6 w-px bg-white/10 shrink-0" />

                    <button
                        ref={trigger}
                        aria-controls={isOpen ? menuId : undefined}
                        aria-label={user.username || current.user.accountStatus}
                        aria-expanded={isOpen}
                        onClick={() => {
                            const nextIsOpen = !isOpen
                            setIsOpen(nextIsOpen)
                            if (nextIsOpen) setIsNotifOpen(false)
                        }}
                        className="flex items-center hover:bg-black/30 h-10 w-10 sm:w-auto sm:px-2 sm:gap-2.5 transition-colors cursor-pointer group shrink-0 overflow-hidden justify-center sm:justify-start"
                    >
                        <SkinAvatarDisplay
                            canvas={avatar.canvas}
                            fallbackSrc={avatar.pictureSrc}
                            alt=""
                            className="w-10 h-10 min-w-[2.5rem] max-w-[2.5rem] min-h-[2.5rem] max-h-[2.5rem] flex-none p-1"
                            framed={false}
                        />
                        <div className="hidden sm:flex flex-col items-start">
                            <div className="flex items-center gap-1">
                                <span className={`text-white text-xs ${current.fontClass} max-w-[80px] truncate`}>{user.username}</span>
                                {user.is_pro && <span className="text-[9px] bg-yellow-400 text-black px-1 border border-black shadow">PRO</span>}
                            </div>
                        </div>
                        <Icon
                            icon="pixelarticons:chevron-down"
                            className={`text-white/20 group-hover:text-white/60 transition-transform duration-200 hidden sm:block shrink-0 ${isOpen ? 'rotate-180 text-white/80' : ''}`}
                        />
                    </button>
                </div>
            ) : (
                <Suspense fallback={<UserMenuPlaceholder current={current} />}>
                    <Link
                        to="/credits"
                        className={`hidden lg:inline-flex items-center gap-1.5 h-10 px-2.5 xl:px-3 bg-black/40 border border-white/10 hover:border-[#3c8527]/70 hover:bg-white/5 text-xs text-[#a6df7a] hover:text-white transition-colors no-underline whitespace-nowrap shrink-0 ${current.fontClass}`}
                    >
                        <Icon icon="pixelarticons:zap" className="text-[#a6df7a] text-sm shrink-0" />
                        <span>{current.user.credits}</span>
                    </Link>
                    {/* Mobile Nav Toggle when not logged in */}
                    <button ref={trigger} aria-label={current.nav.menu} aria-expanded={isOpen}
                        aria-controls={isOpen ? menuId : undefined}
                        onClick={() => setIsOpen(!isOpen)}
                        className="lg:hidden flex items-center justify-center bg-black/40 border border-white/10 w-10 h-10 transition-all cursor-pointer"
                    >
                        <Icon icon={isOpen ? "pixelarticons:close" : "pixelarticons:menu"} className="text-white text-xl" />
                    </button>
                    <GoogleSignInButton
                        iconLabel={compactSignIn ? current.user.login : undefined}
                        onSuccess={handleGoogleSuccess}
                        onError={() => console.error('Google login error')}
                        locale={getGoogleSignInLocale(current.lang)}
                        configErrorText={current.user.googleSignInUnavailable}
                        loadingText={current.user.googleSignInLoading}
                        className={`[&[role]]:max-w-36 text-center text-xs leading-tight text-white/80 ${current.fontClass}`}
                    />
                </Suspense>
            )}

            {isOpen && (
                <div id={menuId} className={`${current.fontClass} absolute top-full right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] [overflow-wrap:anywhere] lg:w-max lg:min-w-52 lg:max-w-64 max-h-[calc(100dvh-6rem)] lg:max-h-[85vh] overflow-y-auto overscroll-contain custom-scrollbar bg-zinc-950/95 backdrop-blur-md border border-white/10 shadow-2xl z-[100001] animate-in fade-in slide-in-from-top-2 duration-200`}>
                    <div className="border-b border-white/10 p-1">
                        <Link to="/credits" onClick={() => setIsOpen(false)} className={accountLinkClass}>
                            <Icon icon="pixelarticons:zap" className="text-sm shrink-0" />
                            <span className="flex-1">{current.user.credits}</span>
                            {user && <span className="text-white/75">{user.credits ?? 0}</span>}
                        </Link>
                        <Link to="/pro" onClick={() => setIsOpen(false)} className={accountLinkClass}>
                            <Icon icon="pixelarticons:crown" className="text-sm shrink-0" />
                            <span className="flex-1">{current.pro.title}</span>
                            {user?.is_pro && <span className="text-[9px] bg-yellow-400 text-black px-1">{user.pro_level || 'PRO'}</span>}
                        </Link>
                        {user?.is_pro && user.pro_expires_at && (
                            <div className="mx-3 mb-2 text-white/75 text-xs">
                                {current.user.proExpires} {new Date(user.pro_expires_at).toLocaleDateString(getIntlLocale(current.lang))}
                            </div>
                        )}
                    </div>
                    <MobileNavigation current={current} userId={user?.id} onNavigate={() => setIsOpen(false)} />

                    {user && (
                        <>
                            <div className="p-2.5 border-b border-black/20 bg-black/20">
                                <Link
                                    to="/profile"
                                    onClick={() => setIsOpen(false)}
                                    className="w-full py-1.5 px-3 bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs no-underline flex items-center justify-center gap-2 transition-all"
                                >
                                    <Icon icon="pixelarticons:user" className="text-sm" />
                                    {current.user.profile}
                                </Link>
                            </div>

                            <Link to="/skin/orders" onClick={() => setIsOpen(false)}
                                className="px-4 py-2.5 text-white/90 hover:bg-white/10 no-underline text-xs flex items-center gap-3">
                                <Icon icon="pixelarticons:book-open" /> {current.user.orders}
                            </Link>
                            <div className="h-0.5 bg-black/20" />
                            {user.is_admin && (
                                <>
                                    <button
                                        onClick={() => { setIsOpen(false); navigate('/monitor'); }}
                                        className="w-full px-4 py-2.5 text-left text-green-400 hover:bg-green-500/10 hover:text-green-300 transition-colors text-xs border-none cursor-pointer flex items-center gap-3"
                                    >
                                        <Icon icon="pixelarticons:device-tv" /> {current.nav.monitor}
                                    </button>
                                    <button
                                        onClick={() => { setIsOpen(false); navigate('/figure/manage'); }}
                                        className="w-full px-4 py-2.5 text-left text-[#a6df7a] hover:bg-white/10 text-xs cursor-pointer flex items-center gap-3"
                                    >
                                        <Icon icon="pixelarticons:box" /> {current.figureManagement.title}
                                    </button>
                                    <div className="h-0.5 bg-black/20" />
                                </>
                            )}
                            <button type="button" onClick={handleLogout} disabled={isLoggingOut} className="w-full px-4 py-2.5 text-left text-red-400 hover:bg-red-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-xs border-none cursor-pointer flex items-center gap-3">
                                <Icon icon="pixelarticons:logout" /> {current.user.logout}
                            </button>
                        </>
                    )}
                </div>
            )}

            {user && user.terms_agreed === false && user.profile_setup_completed !== false && createPortal(
                <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[100002] backdrop-blur-sm pointer-events-auto animate-in fade-in duration-300">
                    <div className="bg-[#1a1a1a] border-2 border-white/10 p-6 max-w-sm w-full mx-4 shadow-2xl animate-in zoom-in-95 duration-200">
                        <h3 className={`text-white text-base font-bold mb-3 ${current.fontClass}`}>
                            {current.terms.title}
                        </h3>
                        <p className={`text-white/60 text-xs mb-3 leading-relaxed ${current.fontClass}`}>
                            {current.terms.intro}
                        </p>

                        <div className={`flex flex-col gap-3 mb-6 ${current.fontClass}`}>
                            <button
                                onClick={() => window.open('/skin/tos', '_blank')}
                                className="flex items-center justify-between p-3 bg-white/5 border border-white/10 hover:bg-white/10 transition-all group cursor-pointer"
                            >
                                <span className="text-white/80 text-xs">{current.terms.tos}</span>
                                <Icon icon="pixelarticons:chevron-right" className="text-white/20 group-hover:text-white/60 transition-colors" />
                            </button>
                            <button
                                onClick={() => window.open('/skin/privacy', '_blank')}
                                className="flex items-center justify-between p-3 bg-white/5 border border-white/10 hover:bg-white/10 transition-all group cursor-pointer"
                            >
                                <span className="text-white/80 text-xs">{current.terms.privacy}</span>
                                <Icon icon="pixelarticons:chevron-right" className="text-white/20 group-hover:text-white/60 transition-colors" />
                            </button>
                        </div>

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={handleLogout}
                                disabled={isLoggingOut}
                                className={`flex-1 py-2 bg-transparent border border-white/10 hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed text-white/50 hover:text-white text-xs transition-colors cursor-pointer border-none ${current.fontClass}`}
                            >
                                {current.terms.decline}
                            </button>
                            <button
                                onClick={handleAgreeTerms}
                                className={`flex-1 py-2 bg-[#5cff5c] hover:bg-[#4ae04a] text-black font-bold text-xs transition-colors cursor-pointer border-none ${current.fontClass}`}
                            >
                                {current.terms.agree}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

        </div>
    )
}

function MobileNavigation({ current, userId, onNavigate }: { current: LangData, userId?: string, onNavigate: () => void }) {
    const location = useLocation()
    const groupName = useId()
    const rowClass = 'flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#a6df7a]'
    const linkClass = `${rowClass} no-underline aria-[current=page]:bg-[#3c8527]/25 aria-[current=page]:text-[#a6df7a] aria-[current=page]:font-bold`

    // Seed the native disclosures on each menu open or route change, then let the user toggle them.
    return (
        <nav key={location.pathname} aria-label={current.nav.menu} className="lg:hidden border-b border-white/10 py-1 text-white/90">
            {TOP_NAV_ITEMS.map(item => {
                if (item.key === 'pro') return null // Already in the account links.
                const label = current.nav[item.key]
                if (!('children' in item)) {
                    return (
                        <Link key={item.key} to={item.path} onClick={onNavigate}
                            aria-current={location.pathname === item.path ? 'page' : undefined}
                            className={linkClass}>
                            <Icon icon={item.icon} aria-hidden="true" className="text-base shrink-0" />
                            {label}
                        </Link>
                    )
                }
                const links = item.children.map(child => ({
                    ...child, ...resolveSubNavLink(child.path, location, userId),
                }))
                const isCurrent = links.some(link => link.isActive)
                return (
                    <details key={item.key} name={groupName} open={isCurrent} className="group"
                        onToggle={({ currentTarget }) => {
                            if (currentTarget.open) currentTarget.scrollIntoView?.({ block: 'nearest' })
                        }}>
                        <summary className={`${rowClass} cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden group-open:bg-white/5 ${isCurrent ? 'text-[#a6df7a]' : ''}`}>
                            <Icon icon={item.icon} aria-hidden="true" className="text-base shrink-0" />
                            <span className="flex-1">{label}</span>
                            <Icon icon="pixelarticons:chevron-right" aria-hidden="true"
                                className="text-base shrink-0 text-white/60 group-open:rotate-90 motion-safe:transition-transform" />
                        </summary>
                        <ul className="ml-6 border-l border-white/15">
                            {links.map(link => (
                                <li key={link.key}>
                                    <Link to={link.target} onClick={onNavigate} aria-current={link.isActive ? 'page' : undefined} className={linkClass}>
                                        <Icon icon={link.icon} aria-hidden="true" className="text-sm shrink-0" />
                                        {current.nav[link.key]}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </details>
                )
            })}
        </nav>
    )
}

function UserMenuPlaceholder({ current }: { current: LangData }) {
    return (
        <div
            role="status"
            aria-label={current.user.menuLoading}
            className="skeleton-shimmer pointer-events-none shrink-0 h-10 w-32 sm:w-44 border border-white/10"
        />
    )
}
