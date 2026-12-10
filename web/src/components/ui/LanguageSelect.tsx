import { useTranslation } from 'react-i18next';
import { setAppLocale, type SupportedLocale } from '../../i18n/index.js';

interface LanguageSelectProps {
  id?: string;
}

export function LanguageSelect({ id = 'lang-select' }: LanguageSelectProps) {
  const { i18n, t } = useTranslation();
  const current: SupportedLocale = i18n.language === 'zh-CN' ? 'zh-CN' : 'en-GB';

  return (
    <label className="inline-flex items-center gap-2 text-sm text-[var(--cb-muted)]" htmlFor={id}>
      <span>{t('nav.language')}</span>
      <select
        id={id}
        value={current}
        onChange={(e) => setAppLocale(e.target.value as SupportedLocale)}
        className="cb-input px-2 py-1 text-sm"
        aria-label={t('nav.language')}
      >
        <option value="en-GB">English (UK)</option>
        <option value="zh-CN">简体中文</option>
      </select>
    </label>
  );
}
