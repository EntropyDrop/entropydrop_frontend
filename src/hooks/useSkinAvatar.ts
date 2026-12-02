import { useEffect, useState } from 'react'
import { SkinAvatar } from '../utils/skinPreview'

interface ResolvedAvatar {
    key: string
    canvas: HTMLCanvasElement | null
    pictureSrc: string | null
}

export function useSkinAvatar(textureUrl?: string | null, pictureUrl?: string | null, userId?: string) {
    const key = JSON.stringify([userId, textureUrl, pictureUrl])
    const [avatar, setAvatar] = useState<ResolvedAvatar | null>(null)

    useEffect(() => {
        if (!textureUrl && !pictureUrl) return
        let cancelled = false

        async function loadAvatar() {
            if (textureUrl) {
                try {
                    const canvas = await SkinAvatar(textureUrl, { scale: 10, showOverlay: true, overlayInflated: true })
                    if (!cancelled) setAvatar({ key, canvas, pictureSrc: null })
                    return
                } catch (error) {
                    if (cancelled) return
                    console.warn('Failed to render Minecraft avatar:', error)
                }
            }

            let pictureSrc = null
            if (pictureUrl) {
                try {
                    const image = new Image()
                    image.referrerPolicy = 'no-referrer'
                    image.src = pictureUrl
                    await image.decode()
                    pictureSrc = pictureUrl
                } catch {
                    // A missing or broken picture uses the default avatar.
                }
            }
            if (!cancelled) setAvatar({ key, canvas: null, pictureSrc })
        }

        void loadAvatar()
        return () => { cancelled = true }
    }, [key, textureUrl, pictureUrl])

    const resolved = avatar?.key === key ? avatar : null
    return {
        isLoading: Boolean(textureUrl || pictureUrl) && !resolved,
        canvas: resolved?.canvas ?? null,
        pictureSrc: resolved?.pictureSrc ?? null,
    }
}
