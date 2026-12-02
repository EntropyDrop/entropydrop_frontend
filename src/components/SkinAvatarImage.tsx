import { useState } from 'react'
import { useSkinAvatar } from '../hooks/useSkinAvatar'
import { CanvasImage } from './CanvasImage'

const defaultAvatar = '/images/default-avatar.png'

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
                style={{ imageRendering: 'pixelated' }} /> : <AvatarPicture key={fallbackSrc} src={fallbackSrc} alt={alt} />}
        </div>
    )
}

function AvatarPicture({ src, alt }: { src?: string | null; alt: string }) {
    const [failed, setFailed] = useState(false)
    const picture = failed ? null : src
    return <img
        src={picture || defaultAvatar}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={picture ? () => setFailed(true) : undefined}
        className="w-full h-full object-cover"
        style={picture ? undefined : { imageRendering: 'pixelated' }}
    />
}
