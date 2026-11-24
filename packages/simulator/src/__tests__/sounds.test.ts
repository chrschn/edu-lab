import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { CodegenRuntime } from '@edulab/protocol';
import { MelodySchema, soundFiles, SoundExpressionSchema } from '@edulab/protocol';
import {
  edisonTones,
  expressionTone,
  melodyTones,
  robotSound,
  soundDurationMs,
  StackMachineInterpreter,
} from '../index.js';
import { SOUND_EXPRESSIONS } from '../engine/sound_data.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});

const tone = (frequency: number, duration: number): StackMachineInstruction[] => [
  num(frequency),
  num(duration),
  { opc: C.TONE_ACTION },
];

describe('tones in the stack machine', () => {
  it('wait until they have ended', () => {
    const interpreter = new StackMachineInterpreter({
      ops: [...tone(440, 500), ...tone(880, 100), { opc: C.STOP }],
    });
    const { actions } = interpreter.hardwareState;
    expect(actions.sound).toBeNull();

    interpreter.stepFrame(1000);
    const first = actions.sound;
    expect(first).toEqual({ tones: [{ frequencyHz: 440, durationMs: 500 }] });
    interpreter.stepFrame(1499);
    expect(actions.sound).toBe(first);

    interpreter.stepFrame(1500);
    expect(actions.sound).toEqual({ tones: [{ frequencyHz: 880, durationMs: 100 }] });
    interpreter.stepFrame(1599);
    expect(interpreter.isTerminated()).toBe(false);
    interpreter.stepFrame(1600);
    expect(interpreter.isTerminated()).toBe(true);
  });

  it('are told apart when they are equal', () => {
    const interpreter = new StackMachineInterpreter({ ops: [...tone(440, 10), ...tone(440, 10)] });
    const { actions } = interpreter.hardwareState;
    interpreter.stepFrame(1000);
    const first = actions.sound;
    interpreter.stepFrame(1010);
    expect(actions.sound).toEqual(first);
    expect(actions.sound).not.toBe(first);
  });

  it('wait for a silent tone', () => {
    const interpreter = new StackMachineInterpreter({ ops: [...tone(0, 500), { opc: C.STOP }] });
    interpreter.stepFrame(1000);
    interpreter.stepFrame(1499);
    expect(interpreter.isTerminated()).toBe(false);
  });

  it.each([0, -100, NaN, Infinity])('skip a tone of %d ms', (duration) => {
    const interpreter = new StackMachineInterpreter({
      ops: [...tone(440, duration), { opc: C.STOP }],
    });
    interpreter.stepFrame(1000);
    expect(interpreter.hardwareState.actions.sound).toBeNull();
    expect(interpreter.isTerminated()).toBe(true);
  });
});

describe('sound files', () => {
  it('wait until they have ended', () => {
    const sound = { tones: [{ frequencyHz: 600, durationMs: 200 }] };
    const interpreter = new StackMachineInterpreter(
      { ops: [{ opc: C.PLAY_FILE_ACTION, [C.FILE]: '0' }, { opc: C.STOP }] },
      undefined,
      undefined,
      { sound: (file) => (file === '0' ? sound : undefined) },
    );
    interpreter.stepFrame(1000);
    expect(interpreter.hardwareState.actions.sound).toBe(sound);
    interpreter.stepFrame(1199);
    expect(interpreter.isTerminated()).toBe(false);
    interpreter.stepFrame(1200);
    expect(interpreter.isTerminated()).toBe(true);
  });

  it('skips those that cannot be simulated', () => {
    const interpreter = new StackMachineInterpreter({
      ops: [{ opc: C.PLAY_FILE_ACTION, [C.FILE]: '01_Airplane' }, { opc: C.STOP }],
    });
    interpreter.stepFrame(1000);
    expect(interpreter.isTerminated()).toBe(true);
  });

  const simulated: CodegenRuntime[] = ['ev3dev', 'lejos', 'edison', 'aseba', 'micropython-mbed'];
  it.each(simulated)('has all sounds that robots with %s offer', (runtime) => {
    for (const file of soundFiles(runtime)) {
      const sound = robotSound(runtime, file);
      expect(sound?.tones.some((t) => t.frequencyHz > 0)).toBe(true);
      expect(sound?.tones.every((t) => t.durationMs > 0)).toBe(true);
    }
  });

  it('has no recordings of the TXT', () => {
    for (const file of soundFiles('txt4')) expect(robotSound('txt4', file)).toBeUndefined();
  });

  it('plays the sounds of the EV3 connector', () => {
    expect(robotSound('ev3dev', '4')).toEqual({ tones: [{ frequencyHz: 100, durationMs: 500 }] });
    expect(robotSound('ev3dev', '5')).toBeUndefined();
  });

  it('lets the Thymio wait for a second', () => {
    for (const file of soundFiles('aseba')) {
      const sound = robotSound('aseba', file);
      expect(sound && soundDurationMs(sound)).toBe(1000);
    }
  });
});

describe('melodies', () => {
  it('keep the octave and duration of the note before', () => {
    const tones = melodyTones('c5:2 a r a4:1');
    expect(tones.map((t) => [Math.round(t.frequencyHz), t.durationMs])).toEqual([
      [523, 240],
      [0, 10],
      [880, 240],
      [0, 10],
      [0, 250],
      [440, 115],
      [0, 10],
    ]);
  });

  it('read sharps and flats', () => {
    const [sharp, , flat, , b] = melodyTones('d#4 eb b').map((t) => t.frequencyHz);
    expect(sharp).toBeCloseTo(311.13, 1);
    expect(flat).toBeCloseTo(311.13, 1);
    expect(b).toBeCloseTo(493.88, 1);
  });

  it('know every note', () => {
    for (const name of MelodySchema.options) {
      const tones = robotSound('micropython-mbed', name)?.tones ?? [];
      expect(tones.every((t) => Number.isFinite(t.frequencyHz))).toBe(true);
    }
  });

  it('play the notes of the Edison from A6 to C8', () => {
    const tones = edisonTones('m4c8o6R2z');
    expect(tones.map((t) => [Math.round(t.frequencyHz), t.durationMs])).toEqual([
      [1760, 500],
      [2093, 250],
      [4186, 125],
      [0, 1000],
    ]);
  });
});

describe('sound expressions', () => {
  const unvaried = () => 0.5;

  it('read the wave, frequency, duration and volume', () => {
    const sound = expressionTone(SOUND_EXPRESSIONS.TWINKLE[0], unvaried);
    expect(sound).toMatchObject({ wave: 'sine', frequencyHz: 7, durationMs: 6722 });
    expect(sound.volume).toBeCloseTo(1018 / 1023);
  });

  it('fade from the start to the end volume', () => {
    const { volume, changes = [] } = expressionTone(SOUND_EXPRESSIONS.SOARING[1], unvaried);
    expect(changes[0].volume).toBe(volume);
    expect(changes.at(-1)?.volume).toBeLessThan(0.05);
  });

  it('fold frequencies above what the board can play back into its range', () => {
    const { changes = [] } = expressionTone(SOUND_EXPRESSIONS.TWINKLE[0], unvaried);
    expect(changes.every((c) => c.frequencyHz <= 22050)).toBe(true);
  });

  it('change in order of time, within the tone', () => {
    for (const name of SoundExpressionSchema.options) {
      for (const effect of SOUND_EXPRESSIONS[name]) {
        expect(effect).toHaveLength(72);
        const { durationMs, changes = [] } = expressionTone(effect);
        const times = changes.map((c) => c.atMs);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(times.every((t) => t >= 0 && t < durationMs)).toBe(true);
        expect(changes.every((c) => Number.isFinite(c.frequencyHz) && c.volume >= 0)).toBe(true);
      }
    }
  });
});
