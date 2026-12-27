export async function sharePetLink(title: string, url: string) {
    if (navigator.share) {
        try {
            await navigator.share({ title, url })
            return
        } catch (reason) {
            if (reason instanceof Error && reason.name === 'AbortError') return
        }
    }
    try {
        await navigator.clipboard.writeText(url)
        return 'copied'
    } catch { return 'manual' }
}
