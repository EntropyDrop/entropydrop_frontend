import { track } from '../../../utils/analytics'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { getGoogleSignInLocale, type LangData } from '../../../constants/lang'
import { FIGURE_DOWNLOAD_NOTICE_DISMISSED_KEY, FIGURE_PRINT_TERMS } from '../../../constants/figurePrintTerms'
import { useAuthSession } from '../../../hooks/useAuthSession'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { apiFetch, apiResponseJson } from '../../../utils/api'
import { getAuthSessionKey } from '../../../utils/authSession'
import { waitForAuthReady } from '../../../utils/authClient'

const GoogleSignInButton = lazy(() => import('../../../components/GoogleSignInButton').then(m => ({ default: m.GoogleSignInButton })))
const buttonClass = 'border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
const primaryButtonClass = 'border border-black bg-[#3c8527] px-4 py-2 text-sm text-white hover:bg-[#4ea632] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#84c96b]'

interface Props { current: LangData; onClose: () => void; onDownload: () => void }
type Phase = 'checking' | 'notice' | 'guest' | 'loggingIn' | 'loginFailed'

function nonCommercialNoticeDismissedKey(session: string): string {
    return `${FIGURE_DOWNLOAD_NOTICE_DISMISSED_KEY}:${session}`
}

function isNonCommercialNoticeDismissed(session: string): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(nonCommercialNoticeDismissedKey(session)) === FIGURE_PRINT_TERMS.noticeVersion
    } catch {
        return false
    }
}

function dismissNonCommercialNotice(session: string): void {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(nonCommercialNoticeDismissedKey(session), FIGURE_PRINT_TERMS.noticeVersion)
        }
    } catch {
        // Ignore storage write errors (e.g. private browsing restrictions).
    }
}

export function FigureDownloadDialog(props: Props) {
    const session = useAuthSession()
    const [initialSession] = useState(session)
    const { onClose } = props
    useEffect(() => {
        if (initialSession !== session) onClose()
    }, [initialSession, session, onClose])
    // Account changes cancel this download.
    if (initialSession !== session) return null
    return <DownloadSession {...props} session={session} />
}

// Signed-in accounts see a personal non-commercial reminder before downloading
// unless they opted out via "Don't show this again"; guests must sign in first.
function DownloadSession({ current, onClose, onDownload, session }: Props & { session: string | null }) {
    const t = current.figurePrint
    const { user, isLoading: userLoading } = useCurrentUser()
    const dialog = useRef<HTMLDialogElement>(null)
    const pending = useRef<AbortController | null>(null)
    const downloadedRef = useRef(false)
    const [phase, setPhase] = useState<Phase>('checking')
    const [dontShowAgain, setDontShowAgain] = useState(false)
    const open = phase !== 'checking'

    useEffect(() => {
        const element = dialog.current
        if (!open || !element) return
        element.showModal()
        return () => element.close()
    }, [open])

    useEffect(() => {
        const controller = new AbortController()
        pending.current = controller
        async function start() {
            await waitForAuthReady()
            if (controller.signal.aborted || getAuthSessionKey() !== session) return
            if (!session) {
                setPhase('guest')
                return
            }
            if (userLoading) return
            if (user?.terms_agreed !== true) {
                onClose()
                return
            }
            if (isNonCommercialNoticeDismissed(session)) {
                if (!downloadedRef.current) {
                    downloadedRef.current = true
                    onDownload()
                }
            } else {
                setPhase('notice')
            }
        }
        void start()
        return () => { controller.abort(); pending.current?.abort() }
    }, [session, userLoading, user?.terms_agreed, onDownload, onClose])

    function confirmNoticeDownload() {
        if (!session || getAuthSessionKey() !== session || user?.terms_agreed !== true) {
            onClose()
            return
        }
        if (dontShowAgain) dismissNonCommercialNotice(session)
        onDownload()
    }

    async function login({ credential }: { credential?: string }) {
        if (!credential || phase === 'loggingIn') return
        const controller = new AbortController()
        pending.current?.abort()
        pending.current = controller
        setPhase('loggingIn')
        try {
            const response = await apiFetch('/api/auth/google', { method: 'POST', signal: controller.signal, skipGlobalError: true, body: JSON.stringify({ token: credential }) })
            if (!response.ok) throw new Error('Login failed')
            const data = await apiResponseJson(response)
            if (controller.signal.aborted || getAuthSessionKey() !== session) return
            if (typeof data.access_token !== 'string' || !data.access_token) throw new Error('Invalid login response')
            localStorage.setItem('token', data.access_token)
            if (data.user?.is_admin === false) track('login_success')
            window.dispatchEvent(new Event('auth-token-updated'))
            // Let the existing account UI handle the Terms of Service confirmation.
            // The user can then click the desired file again with this account.
            onClose()
        } catch {
            if (!controller.signal.aborted) track('login_failed', { reason: 'request' })
            if (!controller.signal.aborted) setPhase('loginFailed')
        }
    }

    if (!open) return null
    const isNotice = phase === 'notice'
    return createPortal(<dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose() }} aria-labelledby="print-download-title" aria-describedby="print-download-summary"
        className={`m-auto w-[calc(100%-2rem)] max-w-lg max-h-[90dvh] overflow-y-auto border-2 border-white/20 bg-[#181b17] p-5 sm:p-6 text-white shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm ${current.fontClass}`}>
        <h2 id="print-download-title" className={`mt-0 mb-3 text-lg ${isNotice ? 'text-amber-200' : ''}`}>{isNotice ? t.nonCommercialTitle : t.downloadSignInTitle}</h2>
        {!isNotice && <>
            <h3 className="mt-0 mb-2 text-sm text-amber-200">{t.nonCommercialTitle}</h3>
            <p id="print-download-summary" className="border-l-2 border-amber-300 pl-3 text-sm leading-relaxed text-amber-100">{current.figurePrintTerms.summary}</p>
            <p className="text-xs leading-relaxed text-white/65">{t.existingRights}</p>
        </>}
        <p id={isNotice ? 'print-download-summary' : undefined} className={isNotice ? 'mt-0 mb-0 text-sm leading-relaxed text-white/80' : 'mt-3 mb-0 text-xs leading-relaxed text-white/75'}>
            {t.nonCommercialTosPrompt}{' '}
            <Link to={FIGURE_PRINT_TERMS.path} target="_blank" rel="noopener noreferrer" className="text-amber-200 underline underline-offset-4 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">{current.figurePrintTerms.sectionTitle}</Link>
        </p>
        {isNotice ? (
            <label htmlFor="print-download-dont-show-again" className="mt-4 inline-flex min-h-11 cursor-pointer select-none items-center gap-2.5 text-xs text-white/75 hover:text-white">
                <input
                    id="print-download-dont-show-again"
                    type="checkbox"
                    checked={dontShowAgain}
                    onChange={event => setDontShowAgain(event.target.checked)}
                    className="m-0 h-4 w-4 shrink-0 cursor-pointer accent-[#4ea632] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#84c96b]"
                />
                <span>{t.dontShowAgain}</span>
            </label>
        ) : (
            <div className="my-4 flex flex-col items-start gap-3">
                <p className="m-0 text-sm text-white/75">{t.loginForDownload}</p>
                {phase === 'loggingIn' ? <p role="status">{t.loggingIn}</p> : <Suspense fallback={<span>{t.loggingIn}</span>}><GoogleSignInButton onSuccess={login} onError={() => setPhase('loginFailed')} locale={getGoogleSignInLocale(current.lang)} /></Suspense>}
                {phase === 'loginFailed' && <p role="alert" className="text-sm text-red-300">{t.downloadLoginFailed}</p>}
            </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-3">
            <button type="button" onClick={onClose} className={buttonClass}>{current.modal.cancel}</button>
            {isNotice && <button type="button" autoFocus onClick={confirmNoticeDownload} className={primaryButtonClass}>{t.continueDownload}</button>}
        </div>
    </dialog>, document.body)
}
