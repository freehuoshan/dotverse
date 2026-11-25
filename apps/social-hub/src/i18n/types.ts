export type LocaleCode = 'zh-CN' | 'en';

export interface LocaleMeta {
  readonly code: LocaleCode;
  readonly nativeLabel: string;
  readonly shortLabel: string;
  readonly dir: 'ltr' | 'rtl';
}

export type TranslateParams = Readonly<Record<string, string | number>>;
