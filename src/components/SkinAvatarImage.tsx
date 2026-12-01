import { Icon } from '@iconify/react'
import { useSkinAvatar } from '../hooks/useSkinAvatar'
import { CanvasImage } from './CanvasImage'

interface SkinAvatarImageProps {
    textureUrl?: string | null
    fallbackSrc?: string | null
    alt?: string
    className?: string
    framed?: boolean
}

export function SkinAvatarImage({ textureUrl, ...props }: SkinAvatarImageProps) {
    const { canvas } = useSkinAvatar(textureUrl)
    return <SkinAvatarDisplay {...props} canvas={canvas} />
}

export function SkinAvatarDisplay({
    canvas,
    fallbackSrc,
    alt = 'avatar',
    className = '',
    framed = true,
}: Omit<SkinAvatarImageProps, 'textureUrl'> & { canvas: HTMLCanvasElement | null }) {
    return (
        <div className={`${framed ? 'bg-[#555] border border-black' : 'bg-transparent'} overflow-hidden shrink-0 flex items-center justify-center ${className}`}>
            {canvas ? <CanvasImage source={canvas} alt={alt} className="w-full h-full object-cover"
                style={{ imageRendering: 'pixelated' }} /> : fallbackSrc ? (
                <img
                    src={fallbackSrc}
                    alt={alt}
                    className="w-full h-full object-cover"
                />
            ) : (
                <Icon icon="pixelarticons:user" className="text-white/40 text-lg" />
            )}
        </div>
    )
}
