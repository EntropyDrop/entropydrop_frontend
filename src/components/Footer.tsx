import { readLocal, savePreference } from '../utils/browserStorage'
import { Link, type LinkProps } from 'react-router-dom'
import { Icon } from '@iconify/react'
import {
    type LangData,
    type LangKey,
    SUPPORTED_LANGUAGES,
    LANGUAGE_LABELS,
    getSystemLang,
    getPreferredLang,
    getHtmlLang,
    isLangKey,
} from '../constants/lang'
import { useLanguage } from '../context/LanguageContext'

export interface FooterProps {
    current: LangData
    topUpLink?: Pick<LinkProps, 'to' | 'replace' | 'onClick'>
    lang?: LangKey
    setLang?: (l: LangKey) => void
    isAuto?: boolean
    setIsAuto?: (a: boolean) => void
}

export function Footer({
    current,
    topUpLink = { to: '/credits?tab=topup' },
    lang: propLang,
    setLang: propSetLang,
    isAuto: propIsAuto,
    setIsAuto: propSetIsAuto,
}: FooterProps) {
    const data = current.home.footer
    const fontClass = current.fontClass || 'font-pixel-hans'
    const currentYear = new Date().getFullYear()

    const langCtx = useLanguage()
    const storedLang = readLocal('lang')
    const lang: LangKey = propLang ?? langCtx?.lang ?? (isLangKey(storedLang) ? storedLang : getPreferredLang())
    const storedIsAuto = readLocal('isAuto') !== 'false'
    const isAuto: boolean = propIsAuto ?? langCtx?.isAuto ?? storedIsAuto
    const setLang = propSetLang ?? langCtx?.setLang
    const setIsAuto = propSetIsAuto ?? langCtx?.setIsAuto

    const handleLangChange = (val: string) => {
        if (val === 'auto') {
            if (setIsAuto) {
                setIsAuto(true)
            } else {
                savePreference('isAuto', 'true')
                if (setLang) setLang(getSystemLang())
            }
        } else {
            if (setIsAuto) {
                setIsAuto(false)
            } else {
                savePreference('isAuto', 'false')
            }
            if (setLang) {
                setLang(val as LangKey)
            } else {
                savePreference('lang', val)
            }
        }
    }

    return (
        <footer className={`w-full pt-6 pb-4 text-xs text-white/50 border-t border-white/10 ${fontClass}`}>
            <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
                {/* Brand & Contact */}
                <div className="flex flex-col items-center lg:items-start gap-1">
                    <span>© {currentYear} EntropyDrop LLC ({data.contact.jurisdiction})</span>
                    <p className={`m-0 text-[11px] text-white/40 text-center lg:text-left break-words ${fontClass}`}>
                        <span>{data.contact.registeredAddressLabel}: </span>
                        <span>{data.contact.registeredAddress}</span>
                    </p>
                    <a
                        href={`mailto:${data.contact.emailAddress}`}
                        className="text-white/50 hover:text-white transition-colors no-underline inline-flex items-center gap-1.5"
                    >
                        <Icon icon="pixelarticons:mail" className="text-xs text-white/40" />
                        <span>{data.contact.emailAddress}</span>
                    </a>
                </div>

                {/* Navigation, Legal Links & Language Settings */}
                <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
                    <Link
                        {...topUpLink}
                        className="text-white/50 hover:text-white transition-colors no-underline"
                    >
                        {current.credits.topUpTitle}
                    </Link>
                    <span className="text-white/20">·</span>
                    <Link
                        to="/public"
                        className="text-white/50 hover:text-white transition-colors no-underline"
                    >
                        {data.links.aboutUs}
                    </Link>
                    <span className="text-white/20">·</span>
                    <Link
                        to="/skin/tos"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-white/50 hover:text-white transition-colors no-underline"
                    >
                        {data.links.termsOfService}
                    </Link>
                    <span className="text-white/20">·</span>
                    <Link
                        to="/skin/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-white/50 hover:text-white transition-colors no-underline"
                    >
                        {data.links.privacyPolicy}
                    </Link>
                    <span className="text-white/20">·</span>
                    <Link
                        to="/skin/refund-policy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-white/50 hover:text-white transition-colors no-underline"
                    >
                        {data.links.refundPolicy}
                    </Link>
                    <span className="text-white/20">·</span>
                    {/* Language Settings */}
                    <div className="inline-flex items-center gap-1.5 text-white/50 hover:text-white transition-colors">
                        <Icon icon="pixelarticons:globe" aria-hidden="true" className="text-xs text-white/40 shrink-0" />
                        <label htmlFor="footer-language-select" className="sr-only">
                            {current.user.language}
                        </label>
                        <select
                            id="footer-language-select"
                            value={isAuto ? 'auto' : lang}
                            onChange={(e) => handleLangChange(e.target.value)}
                            className={`bg-transparent hover:bg-white/5 border border-white/10 hover:border-white/20 text-white/70 hover:text-white px-2 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-500/70 focus-visible:border-green-500/40 cursor-pointer transition-colors ${fontClass}`}
                        >
                            <option value="auto" className="bg-[#1a1a1a] text-white">
                                {current.common.auto}
                            </option>
                            {SUPPORTED_LANGUAGES.map((lk) => (
                                <option key={lk} value={lk} lang={getHtmlLang(lk)} className="bg-[#1a1a1a] text-white">
                                    {LANGUAGE_LABELS[lk]}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>
            <p className="m-0 mt-4 text-center text-[10px] uppercase tracking-wide text-white/30">{data.disclaimer}</p>
        </footer>
    )
}
