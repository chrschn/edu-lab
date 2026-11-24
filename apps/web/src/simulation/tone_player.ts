import type { SimTone } from '@edulab/simulator';

/** Gain of a tone at full volume; square waves sound loud. */
const FULL_VOLUME_GAIN = 0.5;

/** Fade at both ends of a tone, which avoids clicks and separates notes of the same pitch. */
const FADE_S = 0.005;

/** How far the audio may lag behind the program, in seconds. */
const MAX_LAG_S = 0.5;

/** Plays the tones of the simulated robot's speaker. */
export class TonePlayer {
  private context?: AudioContext;
  private readonly playing = new Set<OscillatorNode>();
  /** Audio time at which the last tone ends. */
  private endS = 0;

  /** Gets the audio output ready; browsers only allow it after a click or key press. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    this.context ??= new AudioContext();
    if (this.context.state !== 'running') void this.context.resume();
  }

  /** Plays `tone` after the ones still playing. */
  play(tone: SimTone, volumePercent: number): void {
    const { context } = this;
    if (!context || volumePercent <= 0) return;
    // Also leaves out NaN.
    if (!(tone.frequencyHz > 0 && tone.frequencyHz <= context.sampleRate / 2)) return;
    // The output starts with a delay, so tones queue up instead of cutting each other off. The
    // limit keeps them from piling up while the browser blocks the output.
    const startS = Math.max(context.currentTime, this.endS);
    if (startS - context.currentTime > MAX_LAG_S) return;
    const durationS = tone.durationMs / 1000;
    const endS = startS + durationS;
    this.endS = endS;

    const fadeS = Math.min(FADE_S, durationS / 2);
    const volume = (FULL_VOLUME_GAIN * Math.min(volumePercent, 100)) / 100;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, startS);
    gain.gain.linearRampToValueAtTime(volume, startS + fadeS);
    gain.gain.setValueAtTime(volume, endS - fadeS);
    gain.gain.linearRampToValueAtTime(0, endS);
    gain.connect(context.destination);

    const oscillator = context.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.value = tone.frequencyHz;
    oscillator.connect(gain);
    oscillator.onended = () => {
      this.playing.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
    };
    this.playing.add(oscillator);
    oscillator.start(startS);
    oscillator.stop(endS);
  }

  /** Silences all tones. */
  stop(): void {
    for (const oscillator of this.playing) oscillator.stop();
    this.playing.clear();
    this.endS = 0;
  }
}
