import { useId, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { Footer } from '../../components/Footer'
import { SEO } from '../../components/SEO'
import type { LangData } from '../../constants/lang'
import type { LocalSkinImportFailure } from './localSkinImport'
import { FigureTabs } from './FigureTabs'
import { SkinPngImportControl } from './SkinPngImportControl'

interface Props {
    current: LangData
    mode: 'print' | 'origami'
    importFailure: LocalSkinImportFailure | null
    onFileSelected: (file: File) => void
}

const action = 'min-h-11 min-w-0 px-1.5 md:px-2 py-2 inline-flex items-center justify-center gap-1.5 md:gap-2 border text-center text-xs md:text-sm leading-snug [overflow-wrap:anywhere] transition-colors active:translate-y-px'
const link = action + ' bg-white/5 hover:bg-white/15 text-white border-white/20 hover:border-white/40 no-underline'

export function FigureSkinStart({ current, mode, importFailure, onFileSelected }: Props) {
    const print = current.figurePrint
    const origami = mode === 'origami'
    const page = origami ? current.figureOrigami : print
    const [dragging, setDragging] = useState(false)
    const titleId = useId()
    const hintId = useId()
    const errorId = useId()

    function handleDragOver(event: DragEvent<HTMLDivElement>) {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(true)
    }

    function handleDrop(event: DragEvent<HTMLDivElement>) {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(false)
        const file = event.dataTransfer.files[0]
        if (file) onFileSelected(file)
    }

    return <div className={`absolute inset-0 z-10 overflow-x-hidden overflow-y-auto custom-scrollbar bg-[#101112] text-white ${current.fontClass}`}>
        <SEO title={page.title} description={page.description} />
        <section className="min-h-dvh flex flex-col">
            <div className="figure-showcase" aria-hidden="true">
                <img src="/images/figure_physical_showcase.webp" alt="" width={1344} height={756} fetchPriority="high" />
            </div>
            <div className="w-full max-w-4xl mx-auto px-3 md:px-6 pb-4 md:pb-6 lg:pb-8">
                <div
                    role="group" aria-labelledby={titleId}
                    onDragOver={handleDragOver}
                    onDragLeave={event => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
                    }}
                    onDrop={handleDrop}
                    className={`flex flex-col gap-2 md:gap-3 p-3 md:p-5 border transition-colors ${dragging
                        ? 'bg-[#162611] border-[#84c96b]' : 'bg-white/[0.035] border-white/15'}`}
                >
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                        <h1 id={titleId} className="m-0 inline-flex items-center gap-2 text-lg md:text-xl leading-tight">
                            <Icon icon={origami ? 'pixelarticons:scissors' : 'pixelarticons:box'} aria-hidden="true" className="text-[#a6df7a] shrink-0" />
                            {page.title}
                        </h1>
                        <FigureTabs current={current} print={!origami} />
                        {!origami && (
                            <span className="px-2 py-1 text-xs border border-amber-500/35 bg-amber-500/10 text-amber-200">
                                {print.commissionOrder.collectibleBadge}
                            </span>
                        )}
                    </div>
                    <p className="m-0 text-xs md:text-sm text-white/85 leading-relaxed">{page.empty}</p>
                    {importFailure && (
                        <p id={errorId} role="alert" className="m-0 border border-red-400/35 bg-red-950/70 px-3 py-2 text-xs leading-relaxed text-red-200">
                            {importFailure === 'fileTooLarge' ? current.collection.fileTooLarge : print.invalidSkin}
                        </p>
                    )}
                    <div className="grid grid-cols-2 min-[35rem]:grid-cols-4 gap-2 md:gap-3 auto-rows-fr">
                        <SkinPngImportControl label={print.importSkinPng} wrapperClassName="relative grid min-w-0"
                            className={action + ' bg-[#3c8527] hover:bg-[#4ea632] text-white border-[#65ab4b] font-bold'}
                            describedBy={importFailure ? `${errorId} ${hintId}` : hintId}
                            invalid={!!importFailure} onFileSelected={onFileSelected} />
                        <Link to="/skin/collection" className={link}>
                            <Icon icon="pixelarticons:folder" aria-hidden="true" className="shrink-0 text-base" />
                            <span>{print.chooseCollection}</span>
                        </Link>
                        <Link to="/skin/" className={link}>
                            <Icon icon="pixelarticons:search" aria-hidden="true" className="shrink-0 text-base" />
                            <span>{print.discoverSkins}</span>
                        </Link>
                        <Link to="/figure/showcase" className={link}>
                            <Icon icon="pixelarticons:image" aria-hidden="true" className="shrink-0 text-base" />
                            <span>{current.nav.showcase}</span>
                        </Link>
                    </div>
                    <p id={hintId} className="m-0 text-[11px] md:text-xs leading-relaxed text-white/65">{print.importSkinHint}</p>
                </div>
            </div>
        </section>
        <div className="max-w-7xl mx-auto px-4 md:px-8">
            <Footer current={current} />
        </div>
    </div>
}
