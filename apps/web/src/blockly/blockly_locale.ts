/** Language of the Blockly blocks and menus: Blockly's messages, overlaid with the lab's. */
import type { LocaleCode } from '@edulab/i18n';
import { applyToBlocklyMsg, loadLocale } from '@edulab/i18n';
import * as Blockly from 'blockly';
import * as BlocklyEn from 'blockly/msg/en';
import { blocklyLocaleMessages } from './blockly_typing.js';

/** Blockly's messages per locale, each a separate chunk. */
const BLOCKLY_MESSAGE_LOADERS: Record<Exclude<LocaleCode, 'en'>, () => Promise<object>> = {
  de: () => import('blockly/msg/de'),
};

// English is bundled, since every lookup falls back to it.
const blocklyMessages = new Map<LocaleCode, Record<string, string>>([
  ['en', blocklyLocaleMessages(BlocklyEn)],
]);

/** Loads everything needed to show the lab in `locale`. */
export async function loadLabLocale(locale: LocaleCode): Promise<void> {
  if (locale === 'en' || blocklyMessages.has(locale)) {
    await loadLocale(locale);
    return;
  }
  const [messages] = await Promise.all([BLOCKLY_MESSAGE_LOADERS[locale](), loadLocale(locale)]);
  blocklyMessages.set(locale, blocklyLocaleMessages(messages));
}

/** Fills `Blockly.Msg` for a locale loaded by {@link loadLabLocale}. */
export function setBlocklyLocale(locale: LocaleCode): void {
  const messages = blocklyMessages.get(locale);
  if (!messages) throw new Error(`Blockly messages for '${locale}' are not loaded`);
  Blockly.setLocale(messages);
  applyToBlocklyMsg(locale, Blockly.Msg);
}
