import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AppError } from '@research/shared-types';
import type { LocaleCode, LocaleMeta, TranslateParams } from './types.js';
import type { TranslationKey } from './locales/zh-CN/index.js';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  detectInitialLocale,
  getLocaleMeta,
  saveLocalePreference,
  translateForLocale,
} from './registry.js';
import {
  localizeCleanupNote,
  localizeError,
  localizeProgress,
  type TranslateFn,
} from './error-formatter.js';

export type { LocaleCode, LocaleMeta, TranslateParams, TranslationKey, TranslateFn };
export { SUPPORTED_LOCALES, resolveSupportedLocale, translateForLocale } from './registry.js';
export { localizeError, localizeProgress, localizeCleanupNote } from './error-formatter.js';

export interface I18nContextValue {
  readonly locale: LocaleCode;
  readonly locales: readonly LocaleMeta[];
  readonly setLocale: (next: LocaleCode) => void;
  readonly t: TranslateFn;
  readonly formatError: (error: AppError | string) => string;
  readonly formatProgress: (step: string) => string;
  readonly formatCleanupNote: (note: string) => string;
}

const defaultTranslate: TranslateFn = (key, params) =>
  translateForLocale(DEFAULT_LOCALE, key, params);

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  locales: SUPPORTED_LOCALES,
  setLocale: () => undefined,
  t: defaultTranslate,
  formatError: (err) => localizeError(err, defaultTranslate),
  formatProgress: (step) => localizeProgress(step, defaultTranslate),
  formatCleanupNote: (note) => localizeCleanupNote(note, defaultTranslate),
});

interface I18nProviderProps {
  readonly initialLocale?: LocaleCode;
  readonly children: React.ReactNode;
}

export const I18nProvider: React.FC<I18nProviderProps> = ({ initialLocale, children }) => {
  const [locale, setLocaleState] = useState<LocaleCode>(() => detectInitialLocale(initialLocale));

  const setLocale = useCallback((next: LocaleCode) => {
    setLocaleState(next);
    saveLocalePreference(next);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = getLocaleMeta(locale);
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.dir;
    document.title = translateForLocale(locale, 'app.docTitle');
  }, [locale]);

  const t = useCallback<TranslateFn>(
    (key, params) => translateForLocale(locale, key, params),
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      locales: SUPPORTED_LOCALES,
      setLocale,
      t,
      formatError: (error) => localizeError(error, t),
      formatProgress: (step) => localizeProgress(step, t),
      formatCleanupNote: (note) => localizeCleanupNote(note, t),
    }),
    [locale, setLocale, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

interface LocaleSwitcherProps {
  readonly compact?: boolean;
}

export const LocaleSwitcher: React.FC<LocaleSwitcherProps> = ({ compact = false }) => {
  const { locale, locales, setLocale, t } = useI18n();
  return (
    <select
      className={compact ? 'locale-select compact' : 'locale-select'}
      data-testid="locale-select"
      aria-label={t('lang.aria')}
      title={t('lang.aria')}
      value={locale}
      onChange={(e) => setLocale(e.target.value as LocaleCode)}
    >
      {locales.map((item) => (
        <option key={item.code} value={item.code}>
          {compact ? item.shortLabel : item.nativeLabel}
        </option>
      ))}
    </select>
  );
};
