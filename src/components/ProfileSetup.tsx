import { useEffect, useId, useRef } from 'react'
import type { LangData } from '../constants/lang'
import { useCurrentUser, type CurrentUser } from '../hooks/useCurrentUser'
import { revokeAuthSession } from '../utils/authClient'
import { GoogleAccountDetails, ProfileForm } from './ProfileForm'

export function ProfileSetup({ current }: { current: LangData }) {
    const { user, setUser } = useCurrentUser()
    return user?.profile_setup_completed === false
        ? <ProfileSetupDialog key={user.id} user={user} current={current} onSaved={setUser} />
        : null
}

function ProfileSetupDialog({ user, current, onSaved }: { user: CurrentUser; current: LangData; onSaved: (user: CurrentUser) => void }) {
    const dialogRef = useRef<HTMLDialogElement>(null)
    const signingOutRef = useRef(false)
    const titleId = useId()
    const descriptionId = useId()
    const t = current.user.profileDialog

    useEffect(() => {
        const dialog = dialogRef.current
        dialog?.showModal()
        return () => dialog?.close()
    }, [])

    return (
        <dialog ref={dialogRef} aria-labelledby={titleId} aria-describedby={descriptionId} closedby="none"
            onCancel={event => event.preventDefault()}
            className={`profile-setup-dialog m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto border border-emerald-300/25 bg-[#171e1a] p-4 text-white shadow-2xl [color-scheme:dark] sm:p-6 ${current.fontClass}`}>
            <header className="mb-3 sm:mb-4">
                <h1 id={titleId} className="m-0 text-xl font-bold sm:text-2xl">{t.setupTitle}</h1>
                <p id={descriptionId} className="m-0 mt-1 text-sm leading-relaxed text-white/70">{t.setupHelp}</p>
            </header>
            <div className="mb-3 sm:mb-4"><GoogleAccountDetails user={user} current={current} /></div>
            <ProfileForm user={user} current={current} onSaved={onSaved} onSignOut={async () => {
                if (signingOutRef.current) return
                signingOutRef.current = true
                try {
                    await revokeAuthSession()
                    window.dispatchEvent(new Event('logout'))
                } finally {
                    signingOutRef.current = false
                }
            }} />
        </dialog>
    )
}
