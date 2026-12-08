import { Link } from 'react-router-dom'
import type { LangData } from '../constants/lang'

export function PolicyBrandHeader({ current }: { current: LangData }) {
    return (
        <header className="sticky top-0 z-20 border-b border-gray-200 bg-white/95 backdrop-blur-sm">
            <div className="max-w-4xl mx-auto px-6 sm:px-16 py-2.5 flex items-center">
                <Link
                    to="/"
                    aria-label={`${current.title} - ${current.nav.home}`}
                    title={current.nav.home}
                    className={`brand-home-link relative inline-flex items-center min-h-10 text-black text-xl sm:text-2xl font-bold tracking-tight no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600 ${current.fontClass}`}
                >
                    {current.title}
                </Link>
            </div>
        </header>
    )
}
