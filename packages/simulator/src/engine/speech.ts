/** What the simulated robots say, for the web app to speak. */

/** Speed and pitch, in percent, of a text whose block doesn't set them. */
export const DEFAULT_SPEECH_SPEED = 30;
export const DEFAULT_SPEECH_PITCH = 50;

/** The speed at which speech synthesizers talk by default. */
export const NORMAL_WORDS_PER_MINUTE = 175;

/** Letters of a word, with its space. */
const CHARACTERS_PER_WORD = 6;

/** A text that the robot says. */
export interface SimSpeech {
  text: string;
  /** Language tag such as `pt-pt`; `null` is the language of the user interface. */
  // The tag comes from the bytecode, which the simulator takes as it is.
  language: string | null;
  /** In percent. */
  speed: number;
  /** In percent. */
  pitch: number;
}

/** How fast the robot talks at `speedPercent`. */
export function speechWordsPerMinute(speedPercent: number): number {
  return 100 + 2.5 * Math.max(0, Math.min(100, speedPercent));
}

/** About how long the robot takes to say the text; 0 if there is nothing to say. */
export function speechDurationMs(speech: SimSpeech): number {
  const words = speech.text.trim().length / CHARACTERS_PER_WORD;
  return (words / speechWordsPerMinute(speech.speed)) * 60_000;
}
