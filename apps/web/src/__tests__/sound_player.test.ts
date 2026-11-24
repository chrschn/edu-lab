import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimTone } from '@edulab/simulator';
import { SoundPlayer } from '../simulation/sound_player.js';

class FakeOscillator {
  type = 'sine';
  frequency = { setValueAtTime: vi.fn<(value: number, when: number) => void>() };
  onended: (() => void) | null = null;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn<(when: number) => void>();
  stop = vi.fn<(when?: number) => void>();
}

class FakeAudioContext {
  static created: FakeAudioContext[] = [];
  currentTime = 0;
  sampleRate = 48000;
  state = 'suspended';
  destination = {};
  oscillators: FakeOscillator[] = [];
  volumes: number[] = [];
  resume = vi.fn(() => Promise.resolve());

  constructor() {
    FakeAudioContext.created.push(this);
  }

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createGain(): object {
    return {
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: (value: number) => this.volumes.push(value),
      },
    };
  }
}

const sound = (...tones: SimTone[]) => ({ tones });

function unlockedPlayer(): { player: SoundPlayer; context: FakeAudioContext } {
  const player = new SoundPlayer();
  player.unlock();
  return { player, context: FakeAudioContext.created[0] };
}

describe('SoundPlayer', () => {
  beforeEach(() => {
    FakeAudioContext.created = [];
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('plays a square wave of the frequency, duration and volume', () => {
    const { player, context } = unlockedPlayer();
    expect(context.resume).toHaveBeenCalledOnce();
    context.currentTime = 2;
    player.play(sound({ frequencyHz: 300, durationMs: 100 }), 50);
    const [oscillator] = context.oscillators;
    expect(oscillator.type).toBe('square');
    expect(oscillator.frequency.setValueAtTime).toHaveBeenCalledWith(300, 2);
    expect(oscillator.start).toHaveBeenCalledWith(2);
    expect(oscillator.stop).toHaveBeenCalledWith(2.1);
    expect(context.volumes).toEqual([0.25, 0]);
  });

  it('plays tones one after the other, with their waves, rests and changes', () => {
    const { player, context } = unlockedPlayer();
    player.play(
      sound(
        { frequencyHz: 300, durationMs: 100 },
        { frequencyHz: 0, durationMs: 200 },
        {
          frequencyHz: 400,
          durationMs: 100,
          wave: 'triangle',
          volume: 0.5,
          changes: [{ atMs: 50, frequencyHz: 500, volume: 1 }],
        },
      ),
      100,
    );
    expect(context.oscillators).toHaveLength(2);
    const [, second] = context.oscillators;
    expect(second.type).toBe('triangle');
    expect(second.start.mock.calls[0][0]).toBeCloseTo(0.3);
    expect(second.stop.mock.calls[0][0]).toBeCloseTo(0.4);
    const [value, when] = second.frequency.setValueAtTime.mock.calls[1];
    expect(value).toBe(500);
    expect(when).toBeCloseTo(0.35);
    expect(context.volumes).toEqual([0.5, 0, 0.25, 0]);
  });

  it('keeps one audio output for all programs', () => {
    const { player } = unlockedPlayer();
    player.unlock();
    expect(FakeAudioContext.created).toHaveLength(1);
  });

  it('plays a tone after the one still playing', () => {
    const { player, context } = unlockedPlayer();
    player.play(sound({ frequencyHz: 300, durationMs: 500 }), 50);
    context.currentTime = 0.4;
    player.play(sound({ frequencyHz: 400, durationMs: 500 }), 50);
    expect(context.oscillators[1].start).toHaveBeenCalledWith(0.5);
  });

  it('drops tones while the output is blocked', () => {
    const { player, context } = unlockedPlayer();
    player.play(sound({ frequencyHz: 300, durationMs: 2000 }), 50);
    player.play(sound({ frequencyHz: 400, durationMs: 2000 }), 50);
    expect(context.oscillators).toHaveLength(1);
  });

  it.each([
    [0, 50],
    [-5, 50],
    [NaN, 50],
    [30000, 50],
    [440, 0],
  ])('is silent at %d Hz and %d %% volume', (frequencyHz, volume) => {
    const { player, context } = unlockedPlayer();
    player.play(sound({ frequencyHz, durationMs: 100 }), volume);
    expect(context.oscillators).toHaveLength(0);
  });

  it('silences the tones and starts the next one at once', () => {
    const { player, context } = unlockedPlayer();
    player.play(sound({ frequencyHz: 300, durationMs: 5000 }), 50);
    context.currentTime = 1;
    player.stop();
    expect(context.oscillators[0].stop).toHaveBeenLastCalledWith();
    player.play(sound({ frequencyHz: 400, durationMs: 100 }), 50);
    expect(context.oscillators[1].start).toHaveBeenCalledWith(1);
  });

  it('stays silent in browsers without Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    const player = new SoundPlayer();
    player.unlock();
    expect(() => player.play(sound({ frequencyHz: 300, durationMs: 100 }), 50)).not.toThrow();
  });
});
