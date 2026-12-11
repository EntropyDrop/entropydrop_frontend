import { getPreferredLang, type LangKey } from '../constants/lang';

const NOTICE_TITLES: Record<LangKey, string> = {
    'zh-hans': '提示',
    'zh-hant': '提示',
    en: 'Notice',
    ja: 'お知らせ',
    ko: '알림',
    es: 'Aviso',
    ru: 'Уведомление',
    fr: 'Avis',
    de: 'Hinweis',
};

const ERROR_TITLES: Record<LangKey, string> = {
    'zh-hans': '错误',
    'zh-hant': '錯誤',
    en: 'Error',
    ja: 'エラー',
    ko: '오류',
    es: 'Error',
    ru: 'Ошибка',
    fr: 'Erreur',
    de: 'Fehler',
};

export const showAlert = (message: string, title: string = '') => {
    const defaultTitle = title || NOTICE_TITLES[getPreferredLang()];
    window.dispatchEvent(new CustomEvent('global-error', { 
        detail: { message, title: defaultTitle } 
    }));
};

export const showError = (message: string, title: string = '') => {
    const defaultTitle = title || ERROR_TITLES[getPreferredLang()];
    window.dispatchEvent(new CustomEvent('global-error', { 
        detail: { message, title: defaultTitle } 
    }));
};
