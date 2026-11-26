import { t } from '@edulab/i18n';

/** The text with its `%{BKY_…}` message references translated, as the toolbox shows it. */
export function resolveMessages(text: string, locale: string): string {
  return text.replace(/%\{BKY_(\w+)\}/g, (ref, key: string) => {
    const translated = t(key, undefined, locale);
    return translated === key ? ref : translated;
  });
}

/** A JSON value with the message references of all its strings translated. */
export function resolveMessagesDeep(value: unknown, locale: string): unknown {
  if (typeof value === 'string') return resolveMessages(value, locale);
  if (Array.isArray(value)) return value.map((v) => resolveMessagesDeep(v, locale));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, resolveMessagesDeep(v, locale)]),
  );
}
