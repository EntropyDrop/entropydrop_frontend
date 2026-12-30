import { Link, useLocation } from 'react-router-dom'
import type { LangData } from '../../constants/lang'

export function FigureTabs({ current, pet = false, print = false }: { current: LangData; pet?: boolean; print?: boolean }) {
    const base = print ? '/figure/3dprint' : '/figure/origami'
    const { state, search } = useLocation()
    const style = 'inline-flex items-center justify-center min-h-10 px-4 text-sm border no-underline'
    const active = style + ' bg-[#233f1c] border-[#689858] text-[#c8f3b4]'
    const inactive = style + ' bg-zinc-950/60 border-white/20 text-white/80 hover:bg-white/10'
    return <nav className="inline-flex shrink-0" aria-label={print ? current.figurePrint.title : current.figureOrigami.title}>
        {pet ? <>
            <Link className={inactive} to={{ pathname: base, search: state?.skinSearch }}
                state={{ ...state?.localSkin, paper: state?.paper }}>{current.nav.skin}</Link>
            <span className={active} aria-current="page">{current.petPaper.pet}</span>
        </> : <>
            <span className={active} aria-current="page">{current.nav.skin}</span>
            <Link className={inactive} to={base + '/pet'} state={{
                paper: state?.paper, skinSearch: search,
                localSkin: state?.localImport ? { localImport: true, name: state.name, textureUrl: state.textureUrl } : undefined,
            }}>
                {current.petPaper.pet}
            </Link>
        </>}
    </nav>
}
