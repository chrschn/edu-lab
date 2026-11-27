import type { LocaleCode } from '@edulab/protocol';
import { LocaleCodeSchema } from '@edulab/protocol';
import { EN_MESSAGES } from './locales/en.js';

export type { LocaleCode } from '@edulab/protocol';

export interface LocaleInfo {
  code: LocaleCode;
  nativeName: string;
  /** The name in English, e.g. for prompts written in English. */
  englishName: string;
  flag: string;
}

const LOCALE_INFO: Readonly<Record<LocaleCode, Omit<LocaleInfo, 'code'>>> = {
  en: { nativeName: 'English', englishName: 'English', flag: '🇬🇧' },
  de: { nativeName: 'Deutsch', englishName: 'German', flag: '🇩🇪' },
};

export const SUPPORTED_LOCALES: readonly LocaleInfo[] = LocaleCodeSchema.options.map((code) => ({
  code,
  ...LOCALE_INFO[code],
}));

/** The names and flag of a locale. */
export function localeInfo(code: LocaleCode): LocaleInfo {
  return { code, ...LOCALE_INFO[code] };
}

/** Maps a language tag such as `de`, `DE` or `de-CH` to a supported UI locale. */
export function findSupportedLocale(tag: string): LocaleCode | undefined {
  const norm = tag.trim().toLowerCase().replace('_', '-');
  const base = norm.split('-')[0];
  return (
    SUPPORTED_LOCALES.find((loc) => loc.code === norm) ??
    SUPPORTED_LOCALES.find((loc) => loc.code === base)
  )?.code;
}

const dictionaries: Record<string, Record<string, string>> = {
  en: { ...EN_MESSAGES },
};

/** Dictionaries of the other locales, loaded on demand so that each one is a separate chunk. */
const LOCALE_LOADERS: Record<Exclude<LocaleCode, 'en'>, () => Promise<Record<string, string>>> = {
  de: () => import('./locales/de.js').then((m) => m.DE_MESSAGES),
};

const loadedLocales = new Map<LocaleCode, Promise<void>>();

/** Loads the dictionary of a locale, once. Until it is, {@link t} falls back to English. */
export function loadLocale(locale: LocaleCode): Promise<void> {
  if (locale === 'en') return Promise.resolve();
  let loading = loadedLocales.get(locale);
  if (!loading) {
    loading = LOCALE_LOADERS[locale]().then(
      (messages) => {
        // Translations registered before (e.g. by MakeCode extensions) are kept.
        dictionaries[locale] = { ...messages, ...dictionaries[locale] };
      },
      (error: unknown) => {
        loadedLocales.delete(locale);
        throw error;
      },
    );
    loadedLocales.set(locale, loading);
  }
  return loading;
}

/** Adds translations at runtime, e.g. of MakeCode extensions. */
export function registerTranslations(locale: string, entries: Record<string, string>): void {
  const norm = locale.toLowerCase();
  if (!dictionaries[norm]) {
    dictionaries[norm] = {};
  }
  Object.assign(dictionaries[norm], entries);
}

/** The translation of `key`, with its `{{param}}` placeholders filled in and translated. */
export function t(
  key: string,
  params?: Record<string, string | number>,
  locale: string = 'en',
): string {
  const norm = locale.toLowerCase();
  const base = norm.split('-')[0];
  // Falls back to the base language, then English, then the key itself.
  const raw = dictionaries[norm]?.[key] ?? dictionaries[base]?.[key] ?? dictionaries.en[key] ?? key;

  if (!params) {
    return raw;
  }
  return raw.replace(/\{\{(\w+)\}\}/g, (_, paramName: string) => {
    const val = params[paramName];
    if (val === undefined) return `{{${paramName}}}`;
    // A message reference, e.g. a type name in a diagnostic, is shown translated.
    const key = typeof val === 'string' ? /^%\{BKY_(\w+)\}$/.exec(val)?.[1] : undefined;
    return key ? t(key, undefined, locale) : String(val);
  });
}

/** All translations of a locale, over its base language and English. */
function getMergedDictionary(locale: string = 'en'): Record<string, string> {
  const norm = locale.toLowerCase();
  const base = norm.split('-')[0];
  return {
    ...dictionaries.en,
    ...(dictionaries[base] ?? {}),
    ...(dictionaries[norm] ?? {}),
  };
}

/** Fills `Blockly.Msg` in place for the locale. */
export function applyToBlocklyMsg(locale: string, blocklyMsgTarget: Record<string, string>): void {
  const merged = getMergedDictionary(locale);
  for (const [k, v] of Object.entries(merged)) {
    blocklyMsgTarget[k] = v;
  }
}

export { EN_MESSAGES };
export type { MessageKey } from './locales/en.js';
