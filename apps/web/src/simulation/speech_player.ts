import type { SimSpeech } from '@edulab/simulator';
import { NORMAL_WORDS_PER_MINUTE, speechDurationMs, speechWordsPerMinute } from '@edulab/simulator';

/** How a speech ended: `no-voice` and `stopped` ones never or only partly sounded. */
export type SpeechResult = 'spoken' | 'no-voice' | 'failed' | 'stopped';

/** How long after the start of a program the browser may take to list its voices. */
const VOICES_TIMEOUT_MS = 1000;

/** How long a voice may take to start speaking. */
const START_TIMEOUT_MS = 5000;

/** How long a voice may take to say a text with an estimated duration. */
function endTimeoutMs(durationMs: number): number {
  return 5000 + 3 * durationMs;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** The language tag in a common notation, as Android separates its parts with `_`. */
function normalizedTag(tag: string): string {
  return tag.toLowerCase().replaceAll('_', '-');
}

function baseLanguage(tag: string): string {
  return normalizedTag(tag).split('-')[0];
}

/** Whether the voice speaks on this device, without sending the text to a server. */
function isLocalVoice(voice: SpeechSynthesisVoice): boolean {
  // Android's online voices are named like `de-de-x-dea-network`.
  return voice.localService && !/-network$/i.test(voice.name.trim());
}

/** How much to prefer the speech engine of the voice. */
function engineRank({ name }: SpeechSynthesisVoice): number {
  // On Linux, these run a command for each text, which may be a different program of that name.
  if (/-generic$/i.test(name)) return 0;
  // On a Chromebook, these may take a minute to start.
  if (/android/i.test(name)) return 1;
  // The ev3dev robot speaks with eSpeak too.
  return /espeak/i.test(name) ? 3 : 2;
}

/** The regions whose variant of a language the robot's eSpeak speaks, if several are common. */
const DEFAULT_VARIANTS: Readonly<Record<string, string>> = {
  en: 'en-gb',
  fr: 'fr-fr',
};

/** How closely the language of the voice matches; `pt` is closer to `pt-pt` than `pt-br` is. */
function languageRank(voice: SpeechSynthesisVoice, language: string): number {
  const tag = normalizedTag(voice.lang);
  const wanted = normalizedTag(language);
  if (tag === (DEFAULT_VARIANTS[wanted] ?? wanted)) return 2;
  return tag === baseLanguage(language) ? 1 : 0;
}

/** How much to prefer a variant of the voice; eSpeak's are named like `German+Robosoft`. */
function variantRank({ name }: SpeechSynthesisVoice): number {
  // The robot's, which eSpeak knows as `f1`.
  if (/\+female1\b/i.test(name)) return 2;
  return name.includes('+') ? 0 : 1;
}

/** How well the voice suits the language; compared from the first number to the last. */
function voiceRank(voice: SpeechSynthesisVoice, language: string): number[] {
  return [
    engineRank(voice),
    languageRank(voice, language),
    variantRank(voice),
    Number(voice.default),
  ];
}

/** The best local voice for the language, if there is one. */
export function localVoice(
  voices: readonly SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice | undefined {
  return voices
    .filter((voice) => isLocalVoice(voice) && baseLanguage(voice.lang) === baseLanguage(language))
    .map((voice) => ({ voice, rank: voiceRank(voice, language) }))
    .sort((a, b) => {
      const i = a.rank.findIndex((value, index) => value !== b.rank[index]);
      return i < 0 ? 0 : b.rank[i] - a.rank[i];
    })[0]?.voice;
}

/** The browser's speech output, if it has one. */
function speechOutput(): SpeechSynthesis | undefined {
  return typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis;
}

/** Says the texts of the simulated robot with the voices of the device. */
export class SpeechPlayer {
  /** Counts the stops, to notice them while waiting for the voices. */
  private stops = 0;
  private voicesDeadlineMs = 0;
  private unlocked = false;
  /** Ends the current speech; `undefined` if there is none. */
  private settle?: (result: SpeechResult) => void;

  /** Gets the speech output ready; some browsers only allow it after a click or key press. */
  prepare(): void {
    const output = speechOutput();
    if (!output) return;
    this.voicesDeadlineMs = Date.now() + VOICES_TIMEOUT_MS;
    // Makes Chrome load its voices.
    const voice = output.getVoices().find(isLocalVoice);
    if (!voice || this.unlocked) return;
    // iOS lets a page speak by itself once it has spoken after a click.
    const silence = new SpeechSynthesisUtterance('');
    silence.voice = voice;
    silence.volume = 0;
    output.speak(silence);
    this.unlocked = true;
  }

  /** Says `speech`; returns once it has ended. */
  async speak(speech: SimSpeech, language: string, volumePercent: number): Promise<SpeechResult> {
    const output = speechOutput();
    if (!output) return 'no-voice';
    const { stops } = this;
    const voice = await this.findVoice(output, language);
    if (stops !== this.stops) return 'stopped';
    if (!voice) return 'no-voice';

    const utterance = new SpeechSynthesisUtterance(speech.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.volume = clamp(volumePercent / 100, 0, 1);
    utterance.rate = speechWordsPerMinute(speech.speed) / NORMAL_WORDS_PER_MINUTE;
    utterance.pitch = clamp(speech.pitch, 0, 100) / 50;
    return this.utter(output, utterance, speechDurationMs(speech));
  }

  /** Silences the current speech. */
  stop(): void {
    this.stops++;
    if (!this.settle) return;
    this.settle('stopped');
    speechOutput()?.cancel();
  }

  /** The voice for the language, after waiting for the browser to list its voices. */
  private async findVoice(
    output: SpeechSynthesis,
    language: string,
  ): Promise<SpeechSynthesisVoice | undefined> {
    for (;;) {
      const voice = localVoice(output.getVoices(), language);
      const remainingMs = this.voicesDeadlineMs - Date.now();
      if (voice || remainingMs <= 0) return voice;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          output.removeEventListener('voiceschanged', done);
          resolve();
        };
        const timer = setTimeout(done, remainingMs);
        output.addEventListener('voiceschanged', done);
      });
    }
  }

  private utter(
    output: SpeechSynthesis,
    utterance: SpeechSynthesisUtterance,
    durationMs: number,
  ): Promise<SpeechResult> {
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      // Holds the utterance, which Chrome may otherwise drop together with its events.
      const settle = (result: SpeechResult) => {
        if (this.settle !== settle) return;
        this.settle = undefined;
        clearTimeout(timer);
        utterance.onstart = utterance.onend = utterance.onerror = null;
        resolve(result);
      };
      // Not every voice reports its start or end.
      const giveUp = () => {
        settle('failed');
        output.cancel();
      };
      this.settle = settle;
      timer = setTimeout(giveUp, START_TIMEOUT_MS);
      utterance.onstart = () => {
        clearTimeout(timer);
        timer = setTimeout(giveUp, endTimeoutMs(durationMs));
      };
      utterance.onend = () => settle('spoken');
      utterance.onerror = () => settle('failed');
      output.speak(utterance);
    });
  }
}
