import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enGB from './en-GB.json';
import zhCN from './zh-CN.json';

export type SupportedLocale = 'zh-CN' | 'en-GB';

const STORAGE_KEY = 'clipbridge.lang';

export function resolveInitialLocale(): SupportedLocale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'zh-CN' || saved === 'en-GB') return saved;
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  const browserLang = (navigator.language || '').toLowerCase();
  return browserLang.startsWith('zh') ? 'zh-CN' : 'en-GB';
}

export function setAppLocale(locale: SupportedLocale): void {
  void i18n.changeLanguage(locale);
  document.documentElement.lang = locale;
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Ignore storage persistence errors.
  }
}

const initialLocale = resolveInitialLocale();
document.documentElement.lang = initialLocale;

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: zhCN },
    'en-GB': { translation: enGB },
  },
  lng: initialLocale,
  fallbackLng: 'en-GB',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
