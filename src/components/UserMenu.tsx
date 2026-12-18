import { FigureOrderNotification } from './FigureOrderNotification'
import { NotificationActionLink } from './NotificationActionLink'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useSkinAvatar } from '../hooks/useSkinAvatar'
import { Icon } from '@iconify/react'
import { useState, useRef, useEffect, lazy, Suspense, useCallback, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { getGoogleSignInLocale, getIntlLocale, type LangData, type LangKey } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'
import { revokeAuthSession } from '../utils/authClient'
import { SPACE_NAV_ITEMS, SKIN_NAV_ITEMS, FIGURE_NAV_ITEMS } from "../constants/nav"
import { SkinAvatarDisplay, SkinAvatarImage } from './SkinAvatarImage'

const GoogleSignInButton = lazy(() => import('./GoogleSignInButton').then(m => ({ default: m.GoogleSignInButton })))

interface UserMenuProps {
    current: LangData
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

export function UserMenu({ current }: UserMenuProps) {
    const [menuOpen, setIsOpen] = useState(false)
    const [isRetryingProfile, startProfileRetry] = useTransition()
    const { user, setUser, refresh, isLoading: isUserLoading, profileUnavailable } = useCurrentUser()
    const picture = user?.avatar_source === 'google' && user.profile_setup_completed !== false && !user.skin_url
        ? user.confirmed_google_picture : null
    const avatar = useSkinAvatar(user?.skin_url, picture, user?.id)
    const isMenuLoading = isUserLoading || avatar.isLoading || isRetryingProfile
    const isOpen = menuOpen && !isMenuLoading && !profileUnavailable
    const menuRef = useRef<HTMLDivElement>(null)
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
            // Redirect to / (Discovery) on logout if we are on a protected page
            const protectedRoutes = ['/skin/orders', '/skin/collection', '/skin/monitor', '/skin/generate']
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

    const fetchNotifications = useCallback(async (page = notifPage) => {
        try {
            const res = await apiFetch(`/api/forum/notifications?page=${page}&page_size=${notifPageSize}`, {
                skipGlobalError: true
            })
            if (res.ok) {
                const data = await apiResponseJson(res) as NotificationsResponse
                setNotifications(data.notifications)
                setUnreadCount(data.unread_count)
                setTotalNotifs(data.total)
            }
        } catch (e) {
            console.error("Failed to fetch notifications", e)
        }
    }, [notifPage, notifPageSize])

    const handleToggleNotif = () => {
        const nextIsNotifOpen = !isNotifOpen
        setIsNotifOpen(nextIsNotifOpen)
        if (nextIsNotifOpen) {
            setIsOpen(false)
            setNotifPage(1)
            fetchNotifications(1)
        }
    }

    const handleMarkAllRead = async () => {
        try {
            const res = await apiFetch('/api/forum/notifications/read-all', {
                method: 'POST',
                skipGlobalError: true
            })
            if (res.ok) {
                setNotifications(prev => prev.map(n => ({ ...n, isRead: true })))
                setUnreadCount(0)
            }
        } catch (e) {
            console.error(e)
        }
    }

    const markNotificationRead = async (notification: NotificationInfo) => {
        if (notification.isRead) return
        setUnreadCount(prev => Math.max(0, prev - 1))
        setNotifications(prev => prev.map(item => item.id === notification.id ? { ...item, isRead: true } : item))
        try {
            await apiFetch(`/api/forum/notifications/${notification.id}/read`, {
                method: 'POST',
                skipGlobalError: true
            })
        } catch (err) {
            console.error('Failed to mark notification as read', err)
        }
    }

    // Load and poll notifications
    useEffect(() => {
        if (user) {
            fetchNotifications(notifPage)
            const timer = setInterval(() => fetchNotifications(notifPage), 30000)
            return () => clearInterval(timer)
        } else {
            setNotifications([])
            setUnreadCount(0)
            setTotalNotifs(0)
        }
    }, [user, notifPage, fetchNotifications])

    const handleGoogleSuccess = async (credentialResponse: GoogleCredentialResponse) => {
        try {
            const res = await apiFetch('/api/auth/google', {
                method: 'POST',
                body: JSON.stringify({ token: credentialResponse.credential })
            })
            if (res.ok) {
                const data = await apiResponseJson(res)
                localStorage.setItem('token', data.access_token)
                window.dispatchEvent(new Event('auth-token-updated'))
                setUser(data.user)
            } else {
                console.error('Login failed')
            }
        } catch (err) {
            console.error(err)
        }
    }

    const handleLogout = async () => {
        import('@react-oauth/google')
            .then(({ googleLogout }) => googleLogout())
            .catch(() => undefined)
        await revokeAuthSession()
        setUser(null)
        setIsOpen(false)
        window.dispatchEvent(new Event('logout'))
        navigate('/skin/') // Redirect to / (Discovery) on logout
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

    return (
        <div className="relative z-[100000] pointer-events-auto flex items-center gap-2" ref={menuRef}>
            {isMenuLoading ? (
                <UserMenuPlaceholder current={current} />
            ) : profileUnavailable ? (
                <button
                    type="button"
                    onClick={() => startProfileRetry(async () => { await refresh() })}
                    className={`h-10 shrink-0 px-3 border border-white/10 bg-black/40 hover:bg-white/10 text-white/80 text-xs cursor-pointer ${current.fontClass}`}
                >
                    {current.user.retryProfile}
                </button>
            ) : user ? (
                <div className="flex items-center h-10 bg-black/40 border border-white/10 shrink-0">
                    <button
                        onClick={() => navigate('/credits')}
                        className={`flex items-center gap-1 px-2.5 border-r border-white/10 h-full text-[10px] sm:text-xs text-[#a6df7a] hover:bg-white/5 transition-colors ${current.fontClass} select-none cursor-pointer border-none bg-transparent`}
                    >
                        <Icon icon="pixelarticons:zap" className="text-[#a6df7a] text-sm sm:text-base shrink-0" />
                        <span>{user.credits ?? 0}</span>
                    </button>
                    <div className="relative shrink-0" ref={notifRef}>
                        <button
                            onClick={handleToggleNotif}
                            className="relative flex items-center justify-center hover:bg-black/30 w-10 h-10 transition-colors cursor-pointer text-white/70 hover:text-white"
                        >
                            <Icon icon="pixelarticons:mail" className="text-2xl" />
                            {unreadCount > 0 && (
                                <span className="absolute top-1 right-1 w-2 h-2 bg-[#5cff5c] border border-black animate-pulse" />
                            )}
                        </button>
                        {isNotifOpen && (
                            <div className="absolute top-full right-0 mt-2 w-72 max-h-[350px] overflow-y-auto custom-scrollbar bg-zinc-950/95 backdrop-blur-md border border-white/10 shadow-2xl z-[100001] animate-in fade-in slide-in-from-top-2 duration-200">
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
                                                    if (n.orderId) {
                                                        navigate(`/skin/orders?order=${encodeURIComponent(n.orderId)}`);
                                                    } else if (isCreditNotification(n.type)) {
                                                        navigate('/credits');
                                                    } else if (n.postId) {
                                                        navigate(`/figure?postId=${n.postId}`);
                                                    }
                                                    await markNotificationRead(n);
                                                }}
                                                className={`p-3 border-b border-white/5 hover:bg-white/5 flex gap-2.5 items-start cursor-pointer transition-colors ${!n.isRead ? 'bg-white/5' : ''} ${current.fontClass}`}
                                            >
                                                {n.orderId || isCreditNotification(n.type) ? (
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
                                                        {n.orderId ? <FigureOrderNotification current={current} notification={n} /> : isCreditNotification(n.type) ? (
                                                            <span>
                                                                {n.type === 'daily_login'
                                                                    ? current.user.notifications.dailyLoginReward
                                                                    : n.type === 'monthly_login'
                                                                    ? current.user.notifications.monthlyLoginReward
                                                                    : n.type === 'subscription_grant'
                                                                    ? current.user.notifications.proReward
                                                                    : current.user.notifications.systemGift.replace('{reason}', (n.postTitle || '').split('|')[1] || '')
                                                                }
                                                                <span className="text-[#a6df7a] font-bold"> +{n.type === 'system_gift' ? (n.postTitle || '').split('|')[0] : n.postTitle} AI Credits</span>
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
                    {/* Mobile Nav Toggle when not logged in */}
                    <button aria-label={current.nav.menu} aria-expanded={isOpen}
                        onClick={() => setIsOpen(!isOpen)}
                        className="lg:hidden flex items-center justify-center bg-black/40 border border-white/10 w-10 h-10 transition-all cursor-pointer"
                    >
                        <Icon icon={isOpen ? "pixelarticons:close" : "pixelarticons:menu"} className="text-white text-xl" />
                    </button>
                    <GoogleSignInButton
                        onSuccess={handleGoogleSuccess}
                        onError={() => console.error('Google login error')}
                        locale={getGoogleSignInLocale(current.lang)}
                        configErrorText={current.user.googleSignInUnavailable}
                        loadingText={current.user.googleSignInLoading}
                    />
                </Suspense>
            )}

            {isOpen && (
                <div className="absolute top-full right-0 mt-2 w-64 sm:w-52 max-h-[50vh] sm:max-h-[85vh] overflow-y-auto custom-scrollbar bg-zinc-950/95 backdrop-blur-md border border-white/10 shadow-2xl z-[100001] animate-in fade-in slide-in-from-top-2 duration-200">
                    {/* Mobile/Tablet Navigation Links */}
                    <div className="lg:hidden border-b border-black/10 pb-1 pt-1 bg-black/10 flex flex-col gap-1">
                        {/* Global Platform Links: Home & Public */}
                        <button
                            onClick={() => { setIsOpen(false); navigate('/'); }}
                            className={`w-full px-4 py-2 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                        >
                            <Icon icon="pixelarticons:home" className="text-sm shrink-0" /> {current.nav.home}
                        </button>

                        <button
                            onClick={() => { setIsOpen(false); navigate('/public/about'); }}
                            className={`w-full px-4 py-2 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                        >
                            <Icon icon="pixelarticons:binary" className="text-sm shrink-0" /> {current.nav.public}
                        </button>

                        <div className="h-px bg-white/5 my-1 mx-4" />

                        {/* Space Sub-Navigation */}
                        <span className={`text-white/40 text-[9px] uppercase px-4 pt-1 block ${current.fontClass}`}>{current.nav.space}</span>
                        {SPACE_NAV_ITEMS.map((item) => (
                            <button key={item.key} onClick={() => { setIsOpen(false); navigate(item.path); }}
                                className={`w-full px-4 py-2 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 pl-6 ${current.fontClass}`}>
                                <Icon icon={item.icon} className="text-sm shrink-0" /> {current.nav[item.key]}
                            </button>
                        ))}
                        <div className="h-px bg-white/5 my-1 mx-4" />

                        {/* Skins Sub-Navigation */}
                        <span className={`text-white/40 text-[9px] uppercase px-4 pt-1 block ${current.fontClass}`}>{current.nav.skin}</span>
                        {SKIN_NAV_ITEMS.map((item) => (
                            <button
                                key={item.key}
                                onClick={() => { setIsOpen(false); navigate(item.path); }}
                                className={`w-full px-4 py-2 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 pl-6 ${current.fontClass}`}
                            >
                                <Icon icon={item.icon} className="text-sm shrink-0" /> {current.nav[item.key as keyof typeof current.nav]}
                            </button>
                        ))}

                        <div className="h-px bg-white/5 my-1 mx-4" />

                        {/* Figures Sub-Navigation */}
                        <span className={`text-white/40 text-[9px] uppercase px-4 pt-1 block ${current.fontClass}`}>{current.nav.figure}</span>
                        {FIGURE_NAV_ITEMS.map((item) => (
                            <button
                                key={item.key}
                                onClick={() => { setIsOpen(false); navigate(item.path); }}
                                className={`w-full px-4 py-2 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 pl-6 ${current.fontClass}`}
                            >
                                <Icon icon={item.icon} className="text-sm shrink-0" /> {current.nav[item.key as keyof typeof current.nav]}
                            </button>
                        ))}
                    </div>

                    {user ? (
                        <>
                            <div className="p-2.5 border-b border-black/20 bg-black/20">
                                <Link
                                    to="/profile"
                                    onClick={() => setIsOpen(false)}
                                    className={`w-full py-1.5 px-3 bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs no-underline flex items-center justify-center gap-2 transition-all ${current.fontClass}`}
                                >
                                    <Icon icon="pixelarticons:user" className="text-sm" />
                                    {current.user.profile}
                                </Link>
                            </div>

                            <button
                                onClick={() => { setIsOpen(false); navigate('/pro'); }}
                                className={`w-full px-4 py-2.5 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                            >
                                <Icon icon="pixelarticons:crown" className="text-sm shrink-0" />
                                <span className="flex-1">{current.nav.pro}</span>
                                {user.is_pro && (
                                    <span className="font-sans text-[9px] bg-yellow-400 text-black px-1 border border-black shadow">{user.pro_level || 'PRO'}</span>
                                )}
                            </button>

                            {user.is_pro && user.pro_expires_at && (
                                <div
                                    className={`mx-3 mb-2 bg-black/40 p-2 border border-white/5 flex flex-col gap-1 text-[10px] sm:text-xs select-none ${current.fontClass}`}
                                >
                                    <div className="flex flex-col gap-1 text-white/60">
                                        <div className="flex items-center gap-1 text-[10px] sm:text-xs uppercase">
                                            <span>{current.user.proExpires}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-white flex-1 text-[10px]">{new Date(user.pro_expires_at).toLocaleDateString(getIntlLocale(current.lang))}</span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <button
                                onClick={() => { setIsOpen(false); navigate('/credits'); }}
                                className={`w-full px-4 py-2.5 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                            >
                                <Icon icon="pixelarticons:zap" className="text-sm shrink-0" />
                                <span className="flex-1">{current.user.credits}</span>
                                <span className="text-[10px] text-white/60">{user.credits ?? 0}</span>
                            </button>
                            <button
                                onClick={() => { setIsOpen(false); navigate('/skin/orders'); }}
                                className={`w-full px-4 py-2.5 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                            >
                                <Icon icon="pixelarticons:book-open" /> {current.user.orders}
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                onClick={() => { setIsOpen(false); navigate('/pro'); }}
                                className={`w-full px-4 py-2.5 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                            >
                                <Icon icon="pixelarticons:crown" className="text-sm shrink-0" />
                                <span className="flex-1">{current.nav.pro}</span>
                            </button>
                            <button
                                onClick={() => { setIsOpen(false); navigate('/credits'); }}
                                className={`w-full px-4 py-2.5 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                            >
                                <Icon icon="pixelarticons:zap" className="text-sm shrink-0" />
                                <span className="flex-1">{current.user.credits}</span>
                            </button>
                        </>
                    )}

                    {user && (
                        <>
                            <div className="h-0.5 bg-black/20" />
                            {user.is_admin && (
                                <>
                                    <button
                                        onClick={() => { setIsOpen(false); navigate('/skin/monitor'); }}
                                        className={`w-full px-4 py-2.5 text-left text-green-400 hover:bg-green-500/10 hover:text-green-300 transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                                    >
                                        <Icon icon="pixelarticons:device-tv" /> {current.nav.monitor}
                                    </button>
                                    <button
                                        onClick={() => { setIsOpen(false); navigate('/figure/manage'); }}
                                        className={`w-full px-4 py-2.5 text-left text-[#a6df7a] hover:bg-white/10 text-xs cursor-pointer flex items-center gap-3 ${current.fontClass}`}
                                    >
                                        <Icon icon="pixelarticons:box" /> {current.figureManagement.title}
                                    </button>
                                    <div className="h-0.5 bg-black/20" />
                                </>
                            )}
                            <button onClick={handleLogout} className={`w-full px-4 py-2.5 text-left text-red-400 hover:bg-red-500/20 transition-colors text-xs border-none cursor-pointer flex items-center gap-3 ${current.fontClass}`}>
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
                                onClick={handleLogout}
                                className={`flex-1 py-2 bg-transparent border border-white/10 hover:bg-white/5 text-white/50 hover:text-white text-xs transition-colors cursor-pointer border-none ${current.fontClass}`}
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

function UserMenuPlaceholder({ current }: { current: LangData }) {
    return (
        <div
            role="status"
            aria-label={current.user.menuLoading}
            className="skeleton-shimmer pointer-events-none shrink-0 h-10 w-32 sm:w-44 border border-white/10"
        />
    )
}
