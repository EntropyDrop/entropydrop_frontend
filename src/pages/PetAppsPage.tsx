import { track } from '../utils/analytics'
import { Icon } from '@iconify/react'
import { Link } from 'react-router-dom'
import { DiscordUpdatesLink } from '../components/DiscordUpdatesLink'
import { Footer } from '../components/Footer'
import { PageContainer } from '../components/PageContainer'
import { SEO } from '../components/SEO'
import type { LangData } from '../constants/lang'
import './petLibrary/apps.css'

type PetApp = {
    id: 'macos' | 'android' | 'windows' | 'codex'
    name: string
    pet: string
    installUrl?: string
}

export default function PetAppsPage({ current }: { current: LangData }) {
    const t = current.petApps
    // Add an installUrl to each platform when its public release is available.
    const apps: PetApp[] = [
        { id: 'macos', name: 'macOS', pet: '/images/pet-starters/orange-tabby.webp' },
        { id: 'android', name: 'Android', pet: '/images/pet-examples/shiba-front.webp' },
        { id: 'windows', name: 'Windows', pet: '/images/pet-starters/corgi.webp' },
        { id: 'codex', name: t.codexName, pet: '/images/pet-examples/ragdoll-front.webp' },
    ]
    return <PageContainer className={'pet-apps ' + current.fontClass} bg="bg-[#101110]">
        <SEO siteName={t.title} description={t.intro} />
        <div className="pet-apps-heading flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-[1_1_28rem]">
                <h1><Icon icon="pixelarticons:device-laptop" aria-hidden="true" />{t.title}</h1>
                <p>{t.intro}</p>
            </div>
            <DiscordUpdatesLink current={current} />
        </div>
        <div className="pet-apps-grid">
            {apps.map(({ id, name, pet, installUrl }) => <article key={id}>
                <img className={'pet-app-' + id} src={pet} alt="" />
                <h2>{name}</h2>
                <p>{t[id]}</p>
                <footer>
                    {id === 'codex' ? <Link to="/pet/discover">
                        {t.codexChoose}<Icon icon="pixelarticons:arrow-right" aria-hidden="true" />
                    </Link> : installUrl ? <a href={installUrl} onClick={() => track('pet_app_download', { platform: id })}>
                        <Icon icon="pixelarticons:download" aria-hidden="true" />
                        {t.install}<span className="sr-only"> {name}</span>
                    </a> : <span>
                        <Icon icon="pixelarticons:clock" aria-hidden="true" />{t.soon}
                    </span>}
                </footer>
            </article>)}
        </div>
        <div className="mt-auto"><Footer current={current} /></div>
    </PageContainer>
}
