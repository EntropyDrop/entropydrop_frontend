import { useId, useRef, useState, type FormEvent } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import type { AvatarSource, CurrentUser } from '../hooks/useCurrentUser'
import { apiFetch, apiResponseJson } from '../utils/api'
import { SkinAvatarImage } from './SkinAvatarImage'

const profilePath = '/api/users/me/profile'

export function GoogleAccountDetails({ user, current }: { user: CurrentUser; current: LangData }) {
    const titleId = useId()
    const t = current.user.profileDialog
    return (
        <section aria-labelledby={titleId} className="border border-white/10 bg-black/25 p-3 sm:p-4">
            <div className="flex min-w-0 items-center gap-3">
                <SkinAvatarImage fallbackSrc={user.picture} alt="" className="size-11 border-white/15" />
                <div className="min-w-0">
                    <h2 id={titleId} className="m-0 text-sm text-white">{t.googleAccount}</h2>
                    {user.google_name && <p className="m-0 mt-1 break-words text-sm text-white/80">{user.google_name}</p>}
                    <p className="m-0 mt-1 break-all text-xs text-white/60">{user.email}</p>
                </div>
            </div>
            <p className="m-0 mt-3 flex items-start gap-2 text-sm leading-relaxed text-emerald-200">
                <Icon icon="pixelarticons:lock" className="mt-0.5 shrink-0 text-base" aria-hidden="true" />
                <span>{t.visibleOnlyToYou}</span>
            </p>
        </section>
    )
}

interface ProfileFormProps {
    user: CurrentUser
    current: LangData
    onSaved: (user: CurrentUser) => void
    onSignOut?: () => Promise<void>
}

export function ProfileForm({ user, current, onSaved, onSignOut }: ProfileFormProps) {
    const t = current.user.profileDialog
    const nicknameId = useId()
    const avatarHintId = useId()
    const nicknameRef = useRef<HTMLInputElement>(null)
    const [nickname, setNickname] = useState(user.username || '')
    const [avatarSource, setAvatarSource] = useState<AvatarSource>(user.avatar_source === 'google' && user.confirmed_google_picture ? 'google' : 'default')
    const [newGooglePicture, setNewGooglePicture] = useState<string | null>(null)
    const [pending, setPending] = useState<'save' | 'signout' | null>(null)
    const [error, setError] = useState('')
    const [saved, setSaved] = useState(false)
    const googlePicture = newGooglePicture ?? user.confirmed_google_picture
    const picture = avatarSource === 'google' && !user.skin_url ? googlePicture : null
    const avatarLabel = user.skin_url ? t.characterAvatar : picture ? t.googleAvatar : t.defaultAvatar

    function changeNickname(value: string) {
        setNickname(value)
        setSaved(false)
        setError('')
        nicknameRef.current?.setCustomValidity('')
    }

    function chooseAvatar(source: AvatarSource) {
        setAvatarSource(source)
        setNewGooglePicture(source === 'google' && !user.confirmed_google_picture ? user.picture : null)
        setSaved(false)
        setError('')
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (pending) return
        const username = nickname.trim()
        if (!username) {
            nicknameRef.current?.setCustomValidity(t.nicknameRequired)
            nicknameRef.current?.reportValidity()
            return
        }
        setPending('save')
        setError('')
        setSaved(false)
        try {
            const response = await apiFetch(profilePath, {
                method: 'POST', auth: 'required', skipGlobalError: true,
                body: JSON.stringify({ username, avatar_source: avatarSource, google_picture: newGooglePicture ?? undefined }),
            })
            const data = await apiResponseJson(response)
            if (!response.ok) {
                const code = data?.detail?.code
                if (code === 'GOOGLE_AVATAR_CHANGED' || code === 'GOOGLE_AVATAR_CONFIRMATION_REQUIRED') {
                    setError(t.googleAvatarChanged)
                    window.dispatchEvent(new Event('user-updated'))
                } else {
                    setError(code === 'GOOGLE_AVATAR_UNAVAILABLE' ? t.googleAvatarUnavailable : t.saveFailed)
                }
                return
            }
            setNickname(username)
            setNewGooglePicture(null)
            setSaved(true)
            onSaved(data)
            window.dispatchEvent(new Event('user-updated'))
        } catch {
            setError(t.networkError)
        } finally {
            setPending(null)
        }
    }

    return (
        <form action={profilePath} method="post" onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-3 sm:gap-4">
            <div className="flex min-w-0 items-center gap-3 border border-emerald-300/20 bg-emerald-950/30 px-3 py-2.5">
                <SkinAvatarImage textureUrl={user.skin_url} fallbackSrc={picture} alt="" className="size-14 border-emerald-300/25" />
                <div className="min-w-0">
                    <p className="m-0 text-xs text-emerald-200">{t.avatarPreview}</p>
                    <p className="m-0 mt-1 break-words text-sm text-white">{nickname.trim() || t.nickname}</p>
                    <p className="m-0 mt-1 text-xs text-white/65">{avatarLabel}</p>
                </div>
            </div>
            <div className="flex flex-col gap-1.5">
                <label htmlFor={nicknameId} className="text-sm font-medium text-white">{t.nickname}</label>
                <input
                    ref={nicknameRef}
                    id={nicknameId}
                    name="username"
                    autoComplete="nickname"
                    autoFocus={!!onSignOut}
                    required
                    maxLength={100}
                    disabled={!!pending}
                    value={nickname}
                    onChange={event => changeNickname(event.target.value)}
                    placeholder={t.nicknamePlaceholder}
                    className="min-w-0 border border-white/20 bg-black/40 px-3 py-2.5 text-base text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-emerald-300"
                />
                {user.google_name && <button type="button" disabled={!!pending} onClick={() => changeNickname(user.google_name || '')}
                    className="self-start px-0 py-1 text-sm text-emerald-200 underline underline-offset-4 hover:text-white disabled:opacity-50">
                    {t.useGoogleName}
                </button>}
            </div>
            <fieldset disabled={!!pending} aria-describedby={avatarHintId} className="m-0 min-w-0 border-0 p-0">
                <legend className="mb-2 p-0 text-sm font-medium text-white">{t.websiteAvatar}</legend>
                <div className="grid gap-2 min-[380px]:grid-cols-2">
                    {(['default', 'google'] as const).filter(source => source === 'default' || googlePicture || user.picture).map(source => (
                        <label key={source} className="flex min-h-12 cursor-pointer items-center gap-2 border border-white/15 bg-white/5 p-2 text-sm text-white/90 has-checked:border-emerald-300/70 has-checked:bg-emerald-950/40">
                            <input type="radio" name="avatar_source" value={source} checked={avatarSource === source}
                                onChange={() => chooseAvatar(source)} />
                            <SkinAvatarImage fallbackSrc={source === 'google' ? googlePicture ?? user.picture : null} alt="" className="size-7 border-white/15" />
                            <span>{source === 'google' ? t.googleAvatar : t.defaultAvatar}</span>
                        </label>
                    ))}
                </div>
                {avatarSource === 'google' && user.picture && user.picture !== googlePicture && (
                    <button type="button" onClick={() => { setNewGooglePicture(user.picture); setSaved(false); setError('') }}
                        className="mt-2 py-1 text-sm text-emerald-200 underline underline-offset-4 hover:text-white disabled:opacity-50">
                        {t.useCurrentGoogleAvatar}
                    </button>
                )}
                <p id={avatarHintId} className="m-0 mt-2 text-xs leading-relaxed text-white/65">
                    {user.skin_url ? t.characterOverridesAvatar : t.googleSharingHint}
                </p>
            </fieldset>
            {error && <p role="alert" className="m-0 text-sm text-red-300">{error}</p>}
            {saved && !onSignOut && <p role="status" className="m-0 text-sm text-emerald-200">{t.profileSaved}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                <button type="submit" disabled={!!pending} className="min-h-10 border border-emerald-300/40 bg-[#326e25] px-4 py-2 text-sm font-medium text-white hover:bg-[#3c8527] disabled:opacity-50">
                    {pending === 'save' ? t.saving : onSignOut ? t.confirmProfile : t.saveProfile}
                </button>
                {onSignOut && <button type="button" disabled={!!pending} onClick={() => { setPending('signout'); void onSignOut() }}
                    className="min-h-10 px-2 text-sm text-white/70 underline underline-offset-4 hover:text-white disabled:opacity-50">
                    {current.user.logout}
                </button>}
            </div>
        </form>
    )
}
