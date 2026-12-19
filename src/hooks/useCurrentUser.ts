import { useCallback, useEffect, useState, useSyncExternalStore, type SetStateAction } from 'react'
import { useAuthSession } from './useAuthSession'
import { useLatestRequest } from './useLatestRequest'
import { getAuthSessionKey } from '../utils/authSession'
import { apiJson, invalidateApiQueries } from '../utils/api'
import { isAuthReady, subscribeAuthReady } from '../utils/authClient'

export type AvatarSource = 'default' | 'google'

export interface CurrentUser {
    id: string
    username: string | null
    picture: string | null
    google_id: string | null
    google_name?: string | null
    confirmed_google_picture?: string | null
    avatar_source?: AvatarSource
    profile_setup_completed?: boolean
    is_pro: boolean
    is_admin: boolean
    pro_expires_at: string
    email: string
    terms_agreed: boolean
    pro_level: string
    pro_credit_next_grant_at?: string | null
    pro_credit_grants_remaining?: number
    next_monthly_login_at?: string | null
    next_monthly_login_days?: number
    skin_url?: string | null
    skin_type?: string | null
    text_to_skin_enabled?: boolean
    image_to_skin_enabled?: boolean
    image_edit_to_skin_enabled?: boolean
    payment_enabled?: boolean
    credits?: number
}

/** Profile requests share the API cache; each mounted consumer has its own cancellation lease. */
export function useCurrentUser() {
    const session = useAuthSession()
    const ready = useSyncExternalStore(subscribeAuthReady, isAuthReady, () => false)
    const [snapshot, setSnapshot] = useState<{ session: string | null; user: CurrentUser | null }>({ session: null, user: null })
    const requests = useLatestRequest()
    const refresh = useCallback(async (force = false) => {
        const expected = getAuthSessionKey()
        if (!expected) return
        if (force) {
            invalidateApiQueries()
            window.dispatchEvent(new Event('user-updated'))
        }
        const ticket = requests.begin()
        try {
            const user = await apiJson<CurrentUser>('/api/users/me', { signal: ticket.signal, auth: 'required', skipGlobalError: true })
            if (ticket.isCurrent() && expected === getAuthSessionKey()) {
                setSnapshot({ session: expected, user })
                // A cached profile may close checkout, never open it.
                if (user?.payment_enabled === false) {
                    window.dispatchEvent(new CustomEvent('payment-status-updated', { detail: user.payment_enabled }))
                }
            }
        } catch (error) {
            if (ticket.isCurrent() && expected === getAuthSessionKey()) {
                console.error('Failed to load current user', error)
                setSnapshot(previous => previous.session === expected ? previous : { session: expected, user: null })
            }
        }
    }, [requests])
    useEffect(() => {
        const scope = requests
        let active = true
        void Promise.resolve().then(() => { if (active) return refresh() })
        const updated = () => { void refresh() }
        window.addEventListener('user-updated', updated)
        return () => { active = false; scope.cancel(); window.removeEventListener('user-updated', updated) }
    }, [session, ready, refresh, requests])
    const setUser = useCallback((value: SetStateAction<CurrentUser | null>) => {
        const session = getAuthSessionKey()
        setSnapshot(previous => ({ session, user: typeof value === 'function' ? value(previous.session === session ? previous.user : null) : value }))
    }, [])
    const user = snapshot.session === session ? snapshot.user : null
    const isLoading = !ready || (session !== null && snapshot.session !== session)
    const profileUnavailable = !isLoading && session !== null && !user
    return { user, setUser, refresh, isLoading, profileUnavailable }
}
