import { track, trackOnce } from '../utils/analytics'
import { useState, useEffect } from 'react'
import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google'
import { apiFetch } from '../utils/api'

interface CredentialResponse {
    credential?: string
}

interface GoogleSignInButtonProps {
    onSuccess: (credentialResponse: CredentialResponse) => void
    onError: () => void
    configErrorText?: string
    loadingText?: string
    iconLabel?: string
    locale?: string
    className?: string
}

export function GoogleSignInButton({
    onSuccess,
    onError,
    configErrorText = 'Google sign-in unavailable',
    loadingText = 'Loading Google sign-in…',
    iconLabel,
    locale,
    className = '',
}: GoogleSignInButtonProps) {
    const [isMobile, setIsMobile] = useState(window.innerWidth < 640)
    const [clientId, setClientId] = useState(import.meta.env.VITE_GOOGLE_CLIENT_ID || '')
    const [configError, setConfigError] = useState(false)

    useEffect(() => {
        if (clientId) return
        const controller = new AbortController()
        const timeout = window.setTimeout(() => controller.abort(), 5000)
        let active = true
        void apiFetch('/api/auth/config', { auth: 'none', skipGlobalError: true, signal: controller.signal, cache: 'no-store' })
            .then(async response => {
                if (!response.ok) throw new Error('Account configuration unavailable')
                const data = await response.json()
                if (!data.google_client_id) throw new Error('Google login is not configured')
                if (active) setClientId(data.google_client_id)
            })
            .catch(() => { if (active) setConfigError(true) })
            .finally(() => window.clearTimeout(timeout))
        return () => { active = false; controller.abort(); window.clearTimeout(timeout) }
    }, [clientId])

    useEffect(() => {
        const handleResize = () => {
            setIsMobile(window.innerWidth < 640)
        }
        window.addEventListener('resize', handleResize)
        return () => window.removeEventListener('resize', handleResize)
    }, [])

    if (configError) return <span role="alert" className={className}>{configErrorText}</span>
    if (!clientId) return <span role="status" className={className}>{loadingText}</span>

    return (
        <GoogleOAuthProvider clientId={clientId} locale={locale} onScriptLoadError={() => { trackOnce('resource_failed', 'google', { reason: 'google' }); onError() }}>
            <div className={className} title={iconLabel}>
                <GoogleLogin
                    onSuccess={onSuccess}
                    onError={() => { track('login_failed', { reason: 'google' }); onError() }}
                    useOneTap={false}
                    type={iconLabel ? 'icon' : 'standard'}
                    shape="square"
                    size={isMobile && !iconLabel ? "medium" : "large"}
                    text="signin"
                />
            </div>
        </GoogleOAuthProvider>
    )
}
