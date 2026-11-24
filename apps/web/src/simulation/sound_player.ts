import type { SimSound, SimTone } from '@edulab/simulator';
import { soundDurationMs } from '@edulab/simulator';

/** Gain of a tone at full volume; square waves sound loud. */
const FULL_VOLUME_GAIN = 0.5;

/** Fade at both ends of a tone, which avoids clicks and separates notes of the same pitch. */
const FADE_S = 0.005;

/** How far the audio may lag behind the program, in seconds. */
const MAX_LAG_S = 0.5;

/** Samples in one period of a noise tone. */
const NOISE_PERIOD = 1024;

/** The source of a tone, and the parameter that sets its frequency, per Hz. */
interface ToneSource {
  node: AudioScheduledSourceNode;
  pitch: AudioParam;
  pitchPerHz: number;
}

/** Plays the sounds of the simulated robot's speaker. */
export class SoundPlayer {
  private context?: AudioContext;
  private noise?: AudioBuffer;
  private readonly playing = new Set<AudioScheduledSourceNode>();
  /** Audio time at which the last sound ends. */
  private endS = 0;

  /** Gets the audio output ready; browsers only allow it after a click or key press. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    this.context ??= new AudioContext();
    if (this.context.state !== 'running') void this.context.resume();
  }

  /** Plays `sound` after the ones still playing. */
  play(sound: SimSound, volumePercent: number): void {
    const { context } = this;
    if (!context || volumePercent <= 0) return;
    // The output starts with a delay, so sounds queue up instead of cutting each other off. The
    // limit keeps them from piling up while the browser blocks the output.
    let startS = Math.max(context.currentTime, this.endS);
    if (startS - context.currentTime > MAX_LAG_S) return;
    this.endS = startS + soundDurationMs(sound) / 1000;

    const gain = (FULL_VOLUME_GAIN * Math.min(volumePercent, 100)) / 100;
    for (const tone of sound.tones) {
      this.schedule(context, tone, startS, gain);
      startS += tone.durationMs / 1000;
    }
  }

  /** Silences all sounds. */
  stop(): void {
    for (const node of this.playing) node.stop();
    this.playing.clear();
    this.endS = 0;
  }

  private schedule(context: AudioContext, tone: SimTone, startS: number, gain: number): void {
    const maxHz = context.sampleRate / 2;
    const audible = (hz: number) => hz > 0 && hz <= maxHz;
    const changes = (tone.changes ?? []).filter(({ frequencyHz }) => audible(frequencyHz));
    // Also leaves out NaN.
    if (!audible(tone.frequencyHz) || !(tone.durationMs > 0)) return;

    const durationS = tone.durationMs / 1000;
    const endS = startS + durationS;
    const fadeS = Math.min(FADE_S, durationS / 2);
    const fadeInEndS = startS + fadeS;
    const fadeOutS = endS - fadeS;
    const source = this.createSource(context, tone);
    const envelope = context.createGain();
    let level = gain * (tone.volume ?? 1);

    source.pitch.setValueAtTime(tone.frequencyHz * source.pitchPerHz, startS);
    envelope.gain.setValueAtTime(0, startS);
    envelope.gain.linearRampToValueAtTime(level, fadeInEndS);
    for (const change of changes) {
      const atS = startS + change.atMs / 1000;
      source.pitch.setValueAtTime(change.frequencyHz * source.pitchPerHz, atS);
      // The fades have the volume at the ends of the tone.
      if (atS <= fadeInEndS || atS >= fadeOutS) continue;
      level = gain * change.volume;
      envelope.gain.setValueAtTime(level, atS);
    }
    envelope.gain.setValueAtTime(level, fadeOutS);
    envelope.gain.linearRampToValueAtTime(0, endS);

    const { node } = source;
    node.connect(envelope);
    envelope.connect(context.destination);
    node.onended = () => {
      this.playing.delete(node);
      node.disconnect();
      envelope.disconnect();
    };
    this.playing.add(node);
    node.start(startS);
    node.stop(endS);
  }

  private createSource(context: AudioContext, tone: SimTone): ToneSource {
    if (tone.wave === 'noise') {
      const node = context.createBufferSource();
      node.buffer = this.noise ??= noisePeriod(context);
      node.loop = true;
      return { node, pitch: node.playbackRate, pitchPerHz: NOISE_PERIOD / context.sampleRate };
    }
    const node = context.createOscillator();
    node.type = tone.wave ?? 'square';
    return { node, pitch: node.frequency, pitchPerHz: 1 };
  }
}

/** One period of noise, which repeats at the frequency of the tone. */
function noisePeriod(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, NOISE_PERIOD, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}
