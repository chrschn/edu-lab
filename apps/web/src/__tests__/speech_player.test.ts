import type { SimSpeech } from '@edulab/simulator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localVoice, SpeechPlayer } from '../simulation/speech_player.js';

class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  volume = 1;
  rate = 1;
  pitch = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly text: string) {}
}

class FakeOutput extends EventTarget {
  voices: SpeechSynthesisVoice[] = [];
  readonly spoken: FakeUtterance[] = [];
  readonly cancel = vi.fn();

  getVoices(): SpeechSynthesisVoice[] {
    return this.voices;
  }

  speak(utterance: FakeUtterance): void {
    this.spoken.push(utterance);
  }

  list(...voices: SpeechSynthesisVoice[]): void {
    this.voices = voices;
    this.dispatchEvent(new Event('voiceschanged'));
  }
}

const voice = (
  name: string,
  lang: string,
  options: Partial<SpeechSynthesisVoice> = {},
): SpeechSynthesisVoice => ({
  name,
  lang,
  default: false,
  localService: true,
  voiceURI: name,
  ...options,
});

const ANNA = voice('Anna', 'de-DE');
const GOOGLE = voice('Google Deutsch', 'de-DE', { localService: false, default: true });

const SPEECH: SimSpeech = { text: 'Hallo', language: null, speed: 30, pitch: 50 };

/** Lets promises that are already settled run their callbacks. */
const settled = () => vi.advanceTimersByTimeAsync(0);

describe('localVoice', () => {
  it('never takes a voice that sends the text to a server', () => {
    expect(localVoice([GOOGLE, voice('de-de-x-dea-network', 'de-DE')], 'de')).toBeUndefined();
    expect(localVoice([GOOGLE, ANNA], 'de')).toBe(ANNA);
  });

  it('only takes a voice of the language', () => {
    expect(localVoice([ANNA], 'en')).toBeUndefined();
    const android = voice('German Germany', 'de_DE');
    expect(localVoice([voice('Samantha', 'en-US'), android], 'de')).toBe(android);
  });

  it('prefers the variant of the language, then the default voice', () => {
    const brazil = voice('Luciana', 'pt-BR', { default: true });
    const portugal = voice('Joana', 'pt-PT');
    expect(localVoice([brazil, portugal], 'pt-pt')).toBe(portugal);
    const other = voice('Markus', 'de-DE', { default: true });
    expect(localVoice([ANNA, other], 'de')).toBe(other);
  });

  it("prefers eSpeak, as on the robot, and Chrome OS's voices to Android's", () => {
    const android = voice('Android Speech Recognition and Synthesis', 'de-DE', { default: true });
    const espeak = voice('eSpeak German', 'de');
    const chromeOs = voice('Chrome OS Deutsch 1', 'de-DE');
    expect(localVoice([android, espeak, chromeOs], 'de')).toBe(espeak);
    expect(localVoice([android, chromeOs], 'de')).toBe(chromeOs);
    expect(localVoice([android], 'de')).toBe(android);
  });

  it('takes the variant of the robot, else the plain voice of eSpeak', () => {
    const generic = voice('p dtk-generic', 'en');
    const distorted = voice('English (America)+Robosoft espeak-ng', 'en-US');
    const plain = voice('English (America) espeak-ng', 'en-US');
    const robot = voice('English (America)+female1 espeak-ng', 'en-US');
    expect(localVoice([generic, distorted, plain, robot], 'en')).toBe(robot);
    expect(localVoice([generic, distorted, plain], 'en')).toBe(plain);
    expect(localVoice([generic], 'en')).toBe(generic);
  });

  it('takes the variants of the languages that the robot speaks', () => {
    const us = voice('English (America) espeak-ng', 'en-US');
    const gb = voice('English (Great Britain) espeak-ng', 'en-GB');
    expect(localVoice([us, gb], 'en')).toBe(gb);
    const belgium = voice('French (Belgium) espeak-ng', 'fr-BE');
    const france = voice('French (France) espeak-ng', 'fr-FR');
    expect(localVoice([belgium, france], 'fr')).toBe(france);
  });

  it('prefers a voice without a region to one of another region', () => {
    const brazil = voice('Portuguese (Brazil) espeak-ng', 'pt-BR');
    const portugal = voice('Portuguese (Portugal) espeak-ng', 'pt');
    expect(localVoice([brazil, portugal], 'pt-pt')).toBe(portugal);
  });
});

describe('SpeechPlayer', () => {
  let output: FakeOutput;

  beforeEach(() => {
    vi.useFakeTimers();
    output = new FakeOutput();
    vi.stubGlobal('speechSynthesis', output);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says the text with the voice, speed, pitch and volume', async () => {
    output.voices = [GOOGLE, ANNA];
    const player = new SpeechPlayer();
    const result = player.speak({ ...SPEECH, speed: 100, pitch: 25 }, 'de', 40);
    await settled();
    const [utterance] = output.spoken;
    expect(utterance).toMatchObject({
      text: 'Hallo',
      voice: ANNA,
      lang: 'de-DE',
      rate: 2,
      pitch: 0.5,
      volume: 0.4,
    });
    utterance.onstart?.();
    utterance.onend?.();
    expect(await result).toBe('spoken');
  });

  it('speaks normally by default', async () => {
    output.voices = [ANNA];
    void new SpeechPlayer().speak(SPEECH, 'de', 100);
    await settled();
    expect(output.spoken[0]).toMatchObject({ rate: 1, pitch: 1, volume: 1 });
  });

  it('waits for voices that are listed late', async () => {
    const player = new SpeechPlayer();
    player.prepare();
    void player.speak(SPEECH, 'de', 50);
    await vi.advanceTimersByTimeAsync(300);
    output.list(GOOGLE);
    await vi.advanceTimersByTimeAsync(300);
    expect(output.spoken).toEqual([]);
    output.list(GOOGLE, ANNA);
    await settled();
    expect(output.spoken[0].voice).toBe(ANNA);
  });

  it('says nothing without a voice of the device', async () => {
    output.voices = [GOOGLE];
    const player = new SpeechPlayer();
    player.prepare();
    const result = player.speak(SPEECH, 'de', 50);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('no-voice');
    // Only the first texts of a program wait for the voices.
    expect(await player.speak(SPEECH, 'de', 50)).toBe('no-voice');
    expect(output.spoken).toEqual([]);
  });

  it('says nothing in browsers without a speech output', async () => {
    vi.stubGlobal('speechSynthesis', undefined);
    const player = new SpeechPlayer();
    player.prepare();
    expect(await player.speak(SPEECH, 'de', 50)).toBe('no-voice');
    player.stop();
  });

  it('gets the output ready once, in silence', () => {
    output.voices = [GOOGLE, ANNA];
    const player = new SpeechPlayer();
    player.prepare();
    player.prepare();
    expect(output.spoken).toHaveLength(1);
    expect(output.spoken[0]).toMatchObject({ text: '', voice: ANNA, volume: 0 });
  });

  it('reports errors', async () => {
    output.voices = [ANNA];
    const result = new SpeechPlayer().speak(SPEECH, 'de', 50);
    await settled();
    output.spoken[0].onerror?.();
    expect(await result).toBe('failed');
  });

  it('gives up on a voice that does not start', async () => {
    output.voices = [ANNA];
    const result = new SpeechPlayer().speak(SPEECH, 'de', 50);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toBe('failed');
    expect(output.cancel).toHaveBeenCalledOnce();
  });

  it('gives up on a voice that does not end, but not on a slow one', async () => {
    output.voices = [ANNA];
    const speech = { ...SPEECH, text: 'x'.repeat(350) };
    const result = new SpeechPlayer().speak(speech, 'de', 50);
    await settled();
    output.spoken[0].onstart?.();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(output.cancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toBe('failed');
    expect(output.cancel).toHaveBeenCalledOnce();
  });

  it('is silent after a stop', async () => {
    output.voices = [ANNA];
    const player = new SpeechPlayer();
    const result = player.speak(SPEECH, 'de', 50);
    await settled();
    player.stop();
    expect(await result).toBe('stopped');
    expect(output.cancel).toHaveBeenCalledOnce();
  });

  it('does not start to speak after a stop', async () => {
    const player = new SpeechPlayer();
    player.prepare();
    const result = player.speak(SPEECH, 'de', 50);
    player.stop();
    output.list(ANNA);
    expect(await result).toBe('stopped');
    expect(output.spoken).toEqual([]);
  });
});
