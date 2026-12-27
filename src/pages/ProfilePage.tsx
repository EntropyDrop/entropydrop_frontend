import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageContainer } from '../components/PageContainer'
import { GoogleAccountDetails, ProfileForm } from '../components/ProfileForm'
import { SkinAvatarImage } from '../components/SkinAvatarImage'
import type { LangData } from '../constants/lang'
import { useCurrentUser, type CurrentUser } from '../hooks/useCurrentUser'
import { apiFetch, apiResponseJson } from '../utils/api'
import { petLibraryPath } from '../utils/petRoute'
import { explain, publicCompanion, usePetResource, type CompanionChoice } from './petLibrary/api'

const ProfileSkinPreview = lazy(() => import('../components/ProfileSkinPreview').then(m => ({ default: m.ProfileSkinPreview })))
const ProfilePetPreview = lazy(() => import('./petLibrary/Preview').then(m => ({ default: m.ProfilePetPreview })))

export function ProfilePage({ current }: { current: LangData }) {
    const { user, setUser, isLoading, profileUnavailable, refresh } = useCurrentUser()
    const t = current.user.profileDialog
    return (
        <PageContainer maxWidth="max-w-4xl" gap="gap-5" className={`[color-scheme:dark] ${current.fontClass}`}>
            <meta name="robots" content="noindex, nofollow" />
            <h1 className="m-0 text-xl font-bold sm:text-2xl">{current.user.profile}</h1>
            {isLoading && <p role="status" className="m-0 text-sm text-white/70">{current.user.menuLoading}</p>}
            {profileUnavailable && <button type="button" onClick={() => void refresh(true)}
                className="self-start border border-white/20 px-3 py-2 text-sm hover:bg-white/10">{current.user.retryProfile}</button>}
            {!isLoading && !profileUnavailable && !user && <p className="m-0 text-sm text-white/70">{t.signInHelp}</p>}
            {user && user.profile_setup_completed !== false && (
                <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                    <section aria-labelledby="public-profile-title" className="border border-white/10 bg-black/25 p-4 sm:p-5">
                        <h2 id="public-profile-title" className="m-0 text-base font-bold">{t.publicProfile}</h2>
                        <p className="m-0 mb-4 mt-1 text-sm leading-relaxed text-white/65">{t.publicProfileHelp}</p>
                        <ProfileForm key={user.id} user={user} current={current} onSaved={setUser} />
                    </section>
                    <div className="grid min-w-0 gap-4">
                        <GoogleAccountDetails user={user} current={current} />
                        <CharacterSettings key={user.id} user={user} current={current} onReset={setUser} />
                        <CompanionSettings key={'pet-' + user.id} user={user} current={current} />
                    </div>
                </div>
            )}
        </PageContainer>
    )
}

function CompanionSettings({ user, current }: { user: CurrentUser, current: LangData }) {
    const { data, error } = usePetResource<CompanionChoice>('/primary')
    const pet = publicCompanion(data, user.id)
    return <section aria-labelledby="companion-title" className="grid gap-3 border border-white/10 bg-black/25 p-4">
        <h2 id="companion-title" className="m-0 text-sm text-white">{current.petLibrary.companion}</h2>
        {pet && <>
            <Suspense fallback={null}><ProfilePetPreview design={pet} /></Suspense>
            <bdi className="break-all text-sm">{pet.name}</bdi>
        </>}
        {(error || pet) && <p className="m-0 text-xs leading-relaxed text-white/65">
            {error ? explain(error, current) : current.petLibrary.followHint}
        </p>}
        <Link className="text-sm text-emerald-200 underline underline-offset-4 hover:text-white"
            to={petLibraryPath(user.id) + (pet ? '?view=' + pet.id : '')}>{pet ? current.petLibrary.manage : current.nav.myPets}</Link>
    </section>
}

function CharacterSettings({ user, current, onReset }: { user: CurrentUser; current: LangData; onReset: (user: CurrentUser) => void }) {
    const [pending, setPending] = useState(false)
    const [result, setResult] = useState<'success' | 'error' | null>(null)
    const t = current.user.profileDialog

    async function resetCharacter() {
        setPending(true)
        setResult(null)
        try {
            const response = await apiFetch('/api/users/me/minecraft_skin', {
                method: 'POST', auth: 'required', skipGlobalError: true,
                body: JSON.stringify({ skin_url: null }),
            })
            if (!response.ok) throw new Error('Could not remove character')
            onReset(await apiResponseJson(response))
            setResult('success')
            window.dispatchEvent(new Event('user-updated'))
        } catch {
            setResult('error')
        } finally {
            setPending(false)
        }
    }

    return (
        <section aria-labelledby="character-title" className="grid gap-3 border border-white/10 bg-black/25 p-4">
            <h2 id="character-title" className="m-0 text-sm text-white">{t.myCharacter}</h2>
            {user.skin_url ? (
                <Suspense fallback={<div className="grid h-52 place-items-center bg-zinc-900"><SkinAvatarImage textureUrl={user.skin_url} alt="" className="size-12" /></div>}>
                    <ProfileSkinPreview textureUrl={user.skin_url} current={current} className="h-52 w-full" />
                </Suspense>
            ) : <p className="m-0 text-sm text-white/70">{t.noCharacterSet}</p>}
            <p className="m-0 text-xs leading-relaxed text-white/65">{t.setFromFigureModel}</p>
            <div className="flex flex-wrap items-center gap-3">
                <Link to="/skin/collection" className="text-sm text-emerald-200 underline underline-offset-4 hover:text-white">{t.openCollection}</Link>
                {user.skin_url && <button type="button" onClick={() => void resetCharacter()} disabled={pending}
                    className="border border-white/15 px-2 py-1.5 text-xs text-white/75 hover:border-red-300/50 hover:text-red-200 disabled:opacity-50">
                    {pending ? t.resettingCharacter : t.resetCharacter}
                </button>}
            </div>
            {result === 'success' && !user.skin_url && <p role="status" className="m-0 text-sm text-emerald-200">{t.characterReset}</p>}
            {result === 'error' && <p role="alert" className="m-0 text-sm text-red-300">{t.resetFailed}</p>}
        </section>
    )
}
