import { track } from '../../utils/analytics'

export async function sharePetLink(title: string, url: string) {
    if (navigator.share) {
        try {
            await navigator.share({ title, url })
            track('pet_share')
            return
        } catch (reason) {
            if (reason instanceof Error && reason.name === 'AbortError') return
        }
    }
    try {
        await navigator.clipboard.writeText(url)
        track('pet_share')
        return 'copied'
    } catch { return 'manual' }
}
