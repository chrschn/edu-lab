/** Languages the robot speaks in, as the `LANGUAGE` field of `robActions_setLanguage` names them. */
export const SPEECH_LANGUAGES = [
  'GERMAN',
  'ENGLISH',
  'FRENCH',
  'SPANISH',
  'ITALIAN',
  'DUTCH',
  'FINNISH',
  'POLISH',
  'RUSSIAN',
  'TURKISH',
  'CZECH',
  'PORTUGUESE',
  'DANISH',
] as const;
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number];

/** Whether a field value names a speech language. */
export function isSpeechLanguage(value: string): value is SpeechLanguage {
  return (SPEECH_LANGUAGES as readonly string[]).includes(value);
}

/** The espeak voice of each language, as the legacy lab's `TTSLanguageMapper` names them. */
export const SPEECH_VOICES: Readonly<Record<SpeechLanguage, string>> = {
  GERMAN: 'de',
  ENGLISH: 'en',
  FRENCH: 'fr',
  SPANISH: 'es',
  ITALIAN: 'it',
  DUTCH: 'nl',
  FINNISH: 'fi',
  POLISH: 'pl',
  RUSSIAN: 'ru',
  // The legacy lab wrote `tu`, which espeak doesn't know.
  TURKISH: 'tr',
  CZECH: 'cs',
  PORTUGUESE: 'pt-pt',
  DANISH: 'da',
};

/** The voice for a UI locale such as `de` or `pt-BR`; English if the robot can't speak it. */
export function speechVoiceOfLocale(locale: string | undefined): string {
  const base = locale?.toLowerCase().split('-')[0];
  if (base === 'pt') return SPEECH_VOICES.PORTUGUESE;
  return Object.values(SPEECH_VOICES).find((voice) => voice === base) ?? SPEECH_VOICES.ENGLISH;
}
