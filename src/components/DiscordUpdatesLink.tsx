import { Icon } from '@iconify/react'
import { DISCORD_INVITE_URL } from '../constants/community'
import type { LangData } from '../constants/lang'

export function DiscordUpdatesLink({ current }: { current: LangData }) {
    const newTab = current.user.notifications.opensInNewTab
    return (
        <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${current.common.joinDiscord} (${newTab})`}
            title={newTab}
            className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 border border-[#8c97ff]/60 bg-[#414dbf] px-4 py-2 text-sm font-bold leading-snug text-white no-underline transition-colors hover:bg-[#4f5bd5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
            <Icon icon="pixelarticons:bell" className="shrink-0 text-lg" aria-hidden="true" />
            {current.common.joinDiscord}
            <Icon icon="pixelarticons:external-link" className="shrink-0" aria-hidden="true" />
        </a>
    )
}
