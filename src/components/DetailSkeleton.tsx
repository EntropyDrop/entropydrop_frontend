import { SkinPreviewStars } from './SkinPreviewStars'

/** Reuse the same silhouette while the details and the model texture load. */
export function ModelGhost({ pet = false }: { pet?: boolean }) {
    return <div className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-hidden="true">
        <div className={'skeleton-shimmer ' + (pet ? 'h-2/5 aspect-[6/5] max-w-[62%]' : 'h-3/5 aspect-[1/2] max-w-[55%]')}
            style={{ clipPath: pet
                ? 'polygon(0 0, 16% 0, 16% 10%, 34% 10%, 34% 0, 50% 0, 50% 36%, 86% 36%, 86% 20%, 100% 20%, 100% 47%, 90% 47%, 90% 100%, 73% 100%, 73% 76%, 38% 76%, 38% 100%, 21% 100%, 21% 55%, 0 55%)'
                : 'polygon(20% 0, 80% 0, 80% 30%, 100% 30%, 100% 64%, 75% 64%, 75% 100%, 51% 100%, 51% 64%, 49% 64%, 49% 100%, 25% 100%, 25% 64%, 0 64%, 0 30%, 20% 30%)' }} />
    </div>
}

export function PreviewGhost({ pet = false }: { pet?: boolean }) {
    return <div className={'skin-preview-background relative overflow-hidden ' + (pet ? 'vp-stage'
        : 'w-full aspect-square lg:aspect-auto lg:w-[600px] lg:h-full border-b lg:border-b-0 lg:border-r border-white/10')}
        aria-hidden="true">
        <SkinPreviewStars />
        <ModelGhost pet={pet} />
        <div className="absolute inset-4 flex flex-col justify-between">
            <div className="skeleton-shimmer h-9 w-1/3" />
            <div className="flex justify-between items-end">
                <div className="skeleton-shimmer w-2/5 h-10" />
                <div className="skeleton-shimmer w-1/4 h-10" />
            </div>
        </div>
    </div>
}

export function DetailsGhost({ label }: { label: string }) {
    return <div className="flex min-h-0 h-full flex-1 flex-col gap-3 lg:gap-5 overflow-hidden p-4" aria-busy="true">
        <progress className="sr-only" aria-label={label} />
        <div className="flex gap-2 pr-12" aria-hidden="true">
            <div className="skeleton-shimmer w-20 h-6" />
            <div className="skeleton-shimmer w-16 h-6" />
        </div>
        <div className="space-y-3" aria-hidden="true">
            <div className="skeleton-shimmer h-5 w-3/5" />
            <div className="skeleton-shimmer h-3 w-2/5" />
        </div>
        <div className="flex flex-col gap-4 border-y border-white/10 py-5 [@media(max-width:640px)_and_(max-height:750px)]:hidden" aria-hidden="true">
            <div className="skeleton-shimmer h-3 w-4/5" />
            <div className="skeleton-shimmer h-3 w-full" />
            <div className="skeleton-shimmer h-3 w-2/3" />
        </div>
        <div className="skeleton-shimmer h-24 shrink-0 hidden lg:block" aria-hidden="true" />
        <div className="mt-auto flex gap-2 shrink-0" aria-hidden="true">
            <div className="skeleton-shimmer h-10 flex-1" />
            <div className="skeleton-shimmer h-10 flex-1" />
        </div>
    </div>
}
