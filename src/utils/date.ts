import { getIntlLocale, getPreferredLang } from '../constants/lang';

export const formatDate = (dateStr: string, lang?: string) => {
    if (!dateStr) return '';
    try {
        // If the date string doesn't have a timezone indicator, treat it as UTC
        const normalized = dateStr.includes('Z') || dateStr.includes('+') ? dateStr : `${dateStr}Z`;
        const date = new Date(normalized);
        const locale = getIntlLocale(lang ?? getPreferredLang());
        return date.toLocaleString(locale, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch {
        return dateStr;
    }
}
