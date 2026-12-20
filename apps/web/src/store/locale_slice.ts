/** The UI language. */
import type { LocaleCode } from '@edulab/i18n';
import { findSupportedLocale, loadLocale, localeInfo, t } from '@edulab/i18n';
import type { LabSlice } from './lab_state.js';

type LocaleLoader = (locale: LocaleCode) => Promise<void>;
const extraLocaleLoaders = new Set<LocaleLoader>();

/** Registers an additional loader called alongside `loadLocale` when switching languages. */
export function registerLocaleLoader(loader: LocaleLoader): () => void {
  extraLocaleLoaders.add(loader);
  return () => extraLocaleLoaders.delete(loader);
}

export interface LocaleSlice {
  locale: LocaleCode;
  /** Loads the language and switches to it. */
  setLocale: (locale: LocaleCode) => Promise<void>;
}

/** The initial UI language. */
function getInitialLocale(): LocaleCode {
  // The `lang` URL parameter, then the browser's languages, then English.
  const candidates: string[] = [];
  if (typeof window !== 'undefined') {
    const lang = new URLSearchParams(window.location.search).get('lang');
    if (lang) candidates.push(lang);
  }
  if (typeof navigator !== 'undefined') {
    candidates.push(...(navigator.languages ?? []), navigator.language ?? '');
  }
  for (const tag of candidates) {
    const locale = findSupportedLocale(tag);
    if (locale) return locale;
  }
  return 'en';
}

export const createLocaleSlice: LabSlice<LocaleSlice> = (set, get) => {
  const initialLocale = getInitialLocale();
  let requestedLocale: LocaleCode = initialLocale;
  return {
    locale: initialLocale,
    setLocale: async (locale) => {
      // Of overlapping calls, the last one wins.
      requestedLocale = locale;
      try {
        // Switched only once loaded, so that all texts change at once.
        await Promise.all([
          loadLocale(locale),
          ...[...extraLocaleLoaders].map((loader) => loader(locale)),
        ]);
        if (requestedLocale !== locale) return;
        set({ locale });
        // The generated code speaks in the UI language.
        get().updateWorkspaceState(get().workspaceState);
      } catch (error) {
        console.error(error);
        if (requestedLocale !== locale) return;
        // The language stays, and a toast tells why.
        const name = localeInfo(locale).nativeName;
        get().showToast('error', t('LOCALE_LOAD_FAILED', { language: name }, get().locale));
      }
    },
  };
};
