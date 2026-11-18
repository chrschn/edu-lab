/** The UI language. */
import type { LocaleCode } from '@edulab/i18n';
import { findSupportedLocale, SUPPORTED_LOCALES, t } from '@edulab/i18n';
import { loadLabLocale } from '../blockly/blockly_locale.js';
import type { LabSlice } from './lab_state.js';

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
        await loadLabLocale(locale);
        if (requestedLocale !== locale) return;
        set({ locale });
        // The generated code speaks in the UI language.
        get().updateWorkspaceState(get().workspaceState);
      } catch (error) {
        console.error(error);
        if (requestedLocale !== locale) return;
        // The language stays, and a toast tells why.
        const name = SUPPORTED_LOCALES.find((l) => l.code === locale)?.nativeName ?? locale;
        get().showToast('error', t('LOCALE_LOAD_FAILED', { language: name }, get().locale));
      }
    },
  };
};
