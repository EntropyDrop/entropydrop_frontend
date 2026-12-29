import { getHtmlLang } from './lang'

/** Older order snapshots can contain a country name instead of an ISO code. */
export function getCountryName(country: string, lang: string): string {
    if (!/^[a-z]{2}$/i.test(country)) return country
    return new Intl.DisplayNames(getHtmlLang(lang), { type: 'region' }).of(country) || country
}
