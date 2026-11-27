/** The translations the chat prompt needs: the lab's dictionary and Blockly's own messages. */
import type { LocaleCode } from '@edulab/i18n';
import { EN_MESSAGES, loadLocale, registerTranslations } from '@edulab/i18n';

/** Blockly's messages per locale, which label its built-in blocks such as the repeat loop. */
const BLOCKLY_MESSAGE_LOADERS: Record<LocaleCode, () => Promise<object>> = {
  en: () => import('blockly/msg/en'),
  de: () => import('blockly/msg/de'),
};

const loaded = new Map<LocaleCode, Promise<void>>();

async function load(locale: LocaleCode): Promise<void> {
  // Messages missing in the locale fall back to English.
  if (locale !== 'en') await loadChatLocale('en');
  const [messages] = await Promise.all([BLOCKLY_MESSAGE_LOADERS[locale](), loadLocale(locale)]);
  // The lab's own messages win, as in the web app's Blockly; every lab key is in English.
  const missing = Object.fromEntries(
    Object.entries(messages).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && !Object.hasOwn(EN_MESSAGES, entry[0]),
    ),
  );
  registerTranslations(locale, missing);
}

/** Loads the translations of the chat prompt in `locale`, once. */
export function loadChatLocale(locale: LocaleCode): Promise<void> {
  let loading = loaded.get(locale);
  if (!loading) {
    loading = load(locale).catch((error: unknown) => {
      loaded.delete(locale);
      throw error;
    });
    loaded.set(locale, loading);
  }
  return loading;
}
