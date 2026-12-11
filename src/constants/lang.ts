import type en from './locales/en'

export const SUPPORTED_LANGUAGES = ['zh-hans', 'zh-hant', 'en', 'ja', 'ko', 'es', 'ru', 'fr', 'de'] as const;
export type LangKey = typeof SUPPORTED_LANGUAGES[number];

export const LANGUAGE_LABELS: Record<LangKey, string> = {
    'zh-hans': '简体中文',
    'zh-hant': '繁體中文',
    en: 'English',
    ja: '日本語',
    ko: '한국어',
    es: 'Español',
    ru: 'Русский',
    fr: 'Français',
    de: 'Deutsch',
};

const HTML_LANG_MAP: Record<LangKey, string> = {
    'zh-hans': 'zh-Hans',
    'zh-hant': 'zh-Hant',
    en: 'en',
    ja: 'ja',
    ko: 'ko',
    es: 'es',
    ru: 'ru',
    fr: 'fr',
    de: 'de',
};

const INTL_LOCALE_MAP: Record<LangKey, string> = {
    'zh-hans': 'zh-CN',
    'zh-hant': 'zh-TW',
    en: 'en',
    ja: 'ja',
    ko: 'ko',
    es: 'es',
    ru: 'ru',
    fr: 'fr',
    de: 'de',
};

const GOOGLE_LOCALE_MAP: Record<LangKey, string> = {
    'zh-hans': 'zh-CN',
    'zh-hant': 'zh-TW',
    en: 'en',
    ja: 'ja',
    ko: 'ko',
    es: 'es',
    ru: 'ru',
    fr: 'fr',
    de: 'de',
};

const PDF_LANG_MAP = {
    'zh-hans': 'zh-CN',
    'zh-hant': 'zh-TW',
    en: 'en-US',
    ja: 'ja',
    ko: 'ko',
    es: 'es',
    ru: 'ru',
    fr: 'fr',
    de: 'de',
} as const satisfies Record<LangKey, string>;

export type PdfLangCode = typeof PDF_LANG_MAP[LangKey];

export function isLangKey(value: string | null | undefined): value is LangKey {
    return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function matchLangTag(tag: string | null | undefined): LangKey | null {
    if (!tag) return null;
    const parts = tag.trim().toLowerCase().split(/[-_]/).filter(Boolean);
    const primary = parts[0];
    switch (primary) {
        case 'zh':
            if (parts.includes('hant') || parts.includes('tw') || parts.includes('hk') || parts.includes('mo')) {
                return 'zh-hant';
            }
            return 'zh-hans';
        case 'ja':
            return 'ja';
        case 'ko':
            return 'ko';
        case 'es':
            return 'es';
        case 'ru':
            return 'ru';
        case 'fr':
            return 'fr';
        case 'de':
            return 'de';
        case 'en':
            return 'en';
        default:
            return null;
    }
}

export const getSystemLang = (): LangKey => {
    if (typeof navigator !== 'undefined') {
        const candidates = [
            navigator.language,
            ...(Array.isArray(navigator.languages) ? navigator.languages : []),
        ];
        for (const candidate of candidates) {
            const matched = matchLangTag(candidate);
            if (matched) return matched;
        }
    }
    return 'en';
};

export const getPreferredLang = (): LangKey => {
    if (typeof localStorage !== 'undefined') {
        try {
            const isAuto = localStorage.getItem('isAuto') !== 'false';
            if (!isAuto) {
                const stored = localStorage.getItem('lang');
                if (isLangKey(stored)) return stored;
            }
        } catch {
            // Fall back to browser language when storage access is unavailable.
        }
    }
    return getSystemLang();
};

export const getHtmlLang = (lang: string): string =>
    isLangKey(lang) ? HTML_LANG_MAP[lang] : 'en';

export const getIntlLocale = (lang: string): string =>
    isLangKey(lang) ? INTL_LOCALE_MAP[lang] : 'en';

export const getGoogleSignInLocale = (lang: string): string =>
    isLangKey(lang) ? GOOGLE_LOCALE_MAP[lang] : 'en';

export const getPdfLang = (lang: string): PdfLangCode =>
    isLangKey(lang) ? PDF_LANG_MAP[lang] : 'en-US';

type DeepString<T> = T extends string ? string : { [K in keyof T]: DeepString<T[K]> };
type BaseLangData = DeepString<typeof en>;
type ArticleItem = {
    readonly id: string;
    readonly title: string;
    readonly date: string;
    readonly tags: readonly string[];
    readonly summary: string;
};

// Localized editorial calendars do not have to publish every article at the
// same time. Keep the rest of the locale schema strict while allowing each
// language to expose its own article list.
export type LangData = Omit<BaseLangData, 'public_page'> & {
    readonly public_page: Omit<BaseLangData['public_page'], 'articles'> & {
        readonly articles: Omit<BaseLangData['public_page']['articles'], 'list'> & {
            readonly list: readonly ArticleItem[];
        };
    };
};

export const loadLangData = async (lang: LangKey): Promise<LangData> => {
    switch (lang) {
        case 'zh-hans':
            return (await import('./locales/zh-hans')).default;
        case 'zh-hant':
            return (await import('./locales/zh-hant')).default;
        case 'ja':
            return (await import('./locales/ja')).default;
        case 'ko':
            return (await import('./locales/ko')).default;
        case 'es':
            return (await import('./locales/es')).default;
        case 'ru':
            return (await import('./locales/ru')).default;
        case 'fr':
            return (await import('./locales/fr')).default;
        case 'de':
            return (await import('./locales/de')).default;
        case 'en':
        default:
            return (await import('./locales/en')).default;
    }
}
