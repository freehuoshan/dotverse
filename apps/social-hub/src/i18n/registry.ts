import type { LocaleCode, LocaleMeta, TranslateParams } from './types.js';
import { zhCN, type MessageCatalog, type TranslationKey } from './locales/zh-CN/index.js';
import { en } from './locales/en/index.js';

export const LOCALE_STORAGE_KEY = 'dotverse:ui-locale';
export const DEFAULT_LOCALE: LocaleCode = 'zh-CN';

/**
 * Extensible multi-language registry.
 * Adding a new language (e.g., ja / ko / es / fr / de / ar) only requires:
 * 1. Adding its code to LocaleCode in types.ts
 * 2. Adding a typed MessageCatalog folder under locales/<code>/
 * 3. Registering its metadata & catalog below.
 */
export const SUPPORTED_LOCALES: readonly LocaleMeta[] = [
  { code: 'zh-CN', nativeLabel: '简体中文', shortLabel: '中文', dir: 'ltr' },
  { code: 'en', nativeLabel: 'English', shortLabel: 'EN', dir: 'ltr' },
];

export const LOCALE_CATALOGS: Readonly<Record<LocaleCode, MessageCatalog>> = {
  'zh-CN': zhCN,
  en,
};

export function resolveSupportedLocale(raw?: string | null): LocaleCode | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;

  const exact = SUPPORTED_LOCALES.find((l) => l.code.toLowerCase() === cleaned);
  if (exact) return exact.code;

  const primary = cleaned.split(/[-_]/)[0];
  if (!primary) return null;
  const byPrimary = SUPPORTED_LOCALES.find(
    (l) => l.code.toLowerCase().split(/[-_]/)[0] === primary
  );
  return byPrimary ? byPrimary.code : null;
}

export function getLocaleMeta(locale: LocaleCode): LocaleMeta {
  return SUPPORTED_LOCALES.find((l) => l.code === locale) ?? SUPPORTED_LOCALES[0]!;
}

export function detectInitialLocale(override?: LocaleCode): LocaleCode {
  if (override && LOCALE_CATALOGS[override]) return override;

  try {
    if (typeof globalThis.location !== 'undefined') {
      const params = new URLSearchParams(globalThis.location.search);
      const fromQuery = resolveSupportedLocale(params.get('lang'));
      if (fromQuery) return fromQuery;
    }
  } catch { /* ignore malformed URL */ }

  try {
    const saved = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    const fromStorage = resolveSupportedLocale(saved);
    if (fromStorage) return fromStorage;
  } catch { /* ignore sandbox storage restrictions */ }

  try {
    if (typeof navigator !== 'undefined') {
      const candidates = [...(navigator.languages ?? []), navigator.language];
      for (const candidate of candidates) {
        const matched = resolveSupportedLocale(candidate);
        if (matched) return matched;
      }
    }
  } catch { /* ignore */ }

  return DEFAULT_LOCALE;
}

export function saveLocalePreference(locale: LocaleCode): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch { /* ignore sandbox storage restrictions */ }
}

export function formatTemplate(template: string, params?: TranslateParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match
  );
}

export function translateForLocale(
  locale: LocaleCode,
  key: TranslationKey,
  params?: TranslateParams
): string {
  const catalog = LOCALE_CATALOGS[locale] ?? LOCALE_CATALOGS[DEFAULT_LOCALE];
  const raw = catalog[key] ?? LOCALE_CATALOGS[DEFAULT_LOCALE][key] ?? key;
  return formatTemplate(raw, params);
}
