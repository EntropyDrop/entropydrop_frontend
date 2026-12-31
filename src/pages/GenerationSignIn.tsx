import { track } from '../utils/analytics'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { getGoogleSignInLocale, type LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'

const GoogleSignInButton = lazy(() => import('../components/GoogleSignInButton').then(m => ({ default: m.GoogleSignInButton })))

export function GenerationSignIn({ current }: { current: LangData }) {
    const [loggingIn, setLoggingIn] = useState(false)
    const [loginError, setLoginError] = useState('')
    const pendingRef = useRef<AbortController | null>(null)

    useEffect(() => () => pendingRef.current?.abort(), [])

    const handleGoogleLogin = async ({ credential }: { credential?: string }) => {
        if (!credential || loggingIn) return
        pendingRef.current?.abort()
        const controller = new AbortController()
        pendingRef.current = controller
        setLoggingIn(true)
        setLoginError('')
        try {
            const response = await apiFetch('/api/auth/google', {
                method: 'POST',
                signal: controller.signal,
                skipGlobalError: true,
                body: JSON.stringify({ token: credential }),
            })
            if (!response.ok) throw new Error(current.figurePrint.commissionOrder.loginFailed)
            const data = await apiResponseJson(response)
            if (controller.signal.aborted) return
            if (typeof data?.access_token !== 'string' || !data.access_token) {
                throw new Error(current.figurePrint.commissionOrder.loginFailed)
            }
            localStorage.setItem('token', data.access_token)
            if (data.user?.is_admin === false) track('login_success')
            window.dispatchEvent(new Event('auth-token-updated'))
        } catch {
            if (!controller.signal.aborted) track('login_failed', { reason: 'request' })
            if (!controller.signal.aborted) {
                setLoginError(current.figurePrint.commissionOrder.loginFailed)
            }
        } finally {
            if (!controller.signal.aborted) {
                setLoggingIn(false)
            }
        }
    }

    return <>
        {loggingIn ? (
            <p role="status" className="m-0 text-xs text-white/75">
                {current.figurePrint.loggingIn}
            </p>
        ) : (
            <Suspense fallback={<p className="m-0 text-xs text-white/60">{current.user.googleSignInLoading}</p>}>
                <GoogleSignInButton
                    onSuccess={handleGoogleLogin}
                    onError={() => setLoginError(current.figurePrint.commissionOrder.loginFailed)}
                    locale={getGoogleSignInLocale(current.lang)}
                    configErrorText={current.user.googleSignInUnavailable}
                    loadingText={current.user.googleSignInLoading}
                />
            </Suspense>
        )}
        {loginError && (
            <p role="alert" className="m-0 text-xs text-amber-300">
                {loginError}
            </p>
        )}
    </>
}
