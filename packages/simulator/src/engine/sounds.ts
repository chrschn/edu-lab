/** The sounds of the simulated robots, as tones for the web app to play. */
import type { CodegenRuntime, NumberedSound } from '@edulab/protocol';
import {
  MelodySchema,
  NumberedSoundSchema,
  SoundExpressionSchema,
  ThymioSoundSchema,
} from '@edulab/protocol';
import {
  EDISON_SOUNDS,
  EV3_SOUNDS,
  MELODIES,
  SOUND_EXPRESSIONS,
  THYMIO_SOUNDS,
} from './sound_data.js';

export type SimWave = 'sine' | 'sawtooth' | 'triangle' | 'square' | 'noise';

/** What a tone changes to at `atMs` after its start. */
export interface SimToneChange {
  atMs: number;
  frequencyHz: number;
  /** From 0 to 1. */
  volume: number;
}

/** A tone; frequencies that aren't positive are silent. */
export interface SimTone {
  frequencyHz: number;
  durationMs: number;
  /** A square wave by default. */
  wave?: SimWave;
  /** From 0 to 1, which is the default. */
  volume?: number;
  changes?: readonly SimToneChange[];
}

/** Tones that the robot plays one after the other. */
export interface SimSound {
  tones: readonly SimTone[];
}

/** How long the sound takes. */
export function soundDurationMs(sound: SimSound): number {
  return sound.tones.reduce((sum, tone) => sum + tone.durationMs, 0);
}

const rest = (durationMs: number): SimTone => ({ frequencyHz: 0, durationMs });

/** The frequency of the note `semitones` above C4. */
function noteFrequency(semitones: number): number {
  return 440 * 2 ** ((semitones - 9) / 12);
}

/** Semitones above C. */
const NOTE_SEMITONES: Readonly<Record<string, number>> = {
  c: 0,
  d: 2,
  e: 4,
  f: 5,
  g: 7,
  a: 9,
  b: 11,
};

/** A tick of the `music` module: a quarter of a beat at 120 beats per minute. */
const MELODY_TICK_MS = 125;

/** The silence at the end of each note. */
const MELODY_ARTICULATION_MS = 10;

/** The tones of a melody in the notation of MicroPython's `music` module. */
export function melodyTones(melody: string): SimTone[] {
  let octave = 4;
  let ticks = 4;
  return melody.split(' ').flatMap((text) => {
    const match = /^([a-gr])([#b]?)(\d?)(?::(\d+))?$/.exec(text);
    if (!match) return [];
    const [, note, accidental, octaveText, ticksText] = match;
    if (octaveText) octave = Number(octaveText);
    if (ticksText) ticks = Number(ticksText);
    const durationMs = ticks * MELODY_TICK_MS;
    if (note === 'r') return [rest(durationMs)];
    const shift = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
    return [
      {
        frequencyHz: noteFrequency(NOTE_SEMITONES[note] + shift + 12 * (octave - 4)),
        durationMs: durationMs - MELODY_ARTICULATION_MS,
      },
      rest(MELODY_ARTICULATION_MS),
    ];
  });
}

/** A whole note at the Edison's slow tempo, assuming quarter notes of half a second. */
const EDISON_WHOLE_NOTE_MS = 2000;

/** The Edison's notes in semitones from A6; capitals are sharps. */
const EDISON_NOTES = 'mMncCdDefFgGaAbo';

/** The tones of an Edison tune, e.g. `c8e8R2z`: notes and rests, until `z`. */
export function edisonTones(tune: string): SimTone[] {
  return [...tune.matchAll(/([a-zA-Z])(\d)/g)].map(([, note, length]) => {
    // A 6 stands for a sixteenth.
    const durationMs = EDISON_WHOLE_NOTE_MS / (length === '6' ? 16 : Number(length));
    const index = EDISON_NOTES.indexOf(note);
    if (index < 0) return rest(durationMs);
    return { frequencyHz: noteFrequency(index + 9 + 24), durationMs };
  });
}

const WAVES: readonly SimWave[] = ['sine', 'sawtooth', 'triangle', 'square', 'noise'];

/** CODAL's chromatic scale, as ratios to its first note. */
const CHROMATIC_RATIOS = [
  1, 1.0417, 1.125, 1.2, 1.25, 1.3333, 1.4063, 1.5, 1.6, 1.6667, 1.8, 1.875,
];

/** Scales in semitones, as the shapes 8 to 17 of a sound expression go up or down them. */
const SCALES: ReadonlyArray<readonly number[]> = [
  [0, 2, 4, 5, 7, 9, 11],
  [0, 2, 3, 5, 7, 8, 10],
  [0, 3, 6, 9],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  [0, 2, 4, 6, 8, 10],
];

/** The steps in which a sound expression reaches its end volume. */
const VOLUME_STEPS = 36;

/** The frequency `offset` notes up the scale. */
function scaleFrequency(root: number, scale: readonly number[], offset: number): number {
  const octave = Math.floor(offset / scale.length);
  return root * 2 ** octave * CHROMATIC_RATIOS[scale[offset % scale.length]];
}

/** The sample rate of CODAL's synthesizer. */
const SYNTHESIZER_RATE_HZ = 44100;

/** The frequency heard from the synthesizer, where those above half its sample rate fold back. */
function heardFrequency(frequencyHz: number): number {
  const folded = frequencyHz % SYNTHESIZER_RATE_HZ;
  return Math.min(folded, SYNTHESIZER_RATE_HZ - folded);
}

/** The frequency of a sound expression in a step of its shape. */
function shapeFrequency(
  shape: number,
  from: number,
  to: number,
  step: number,
  steps: number,
): number {
  const degrees = (step * Math.PI) / 180;
  switch (shape) {
    case 1:
      return from + ((to - from) * step) / steps;
    case 2:
      return from + Math.sin(degrees) * (to - from);
    case 5:
      return from + Math.sin(degrees) * to;
    case 6:
      return from + Math.cos(degrees) * to;
    case 18:
      return Math.max(0, from + (Math.log10(Math.max(1, step)) * (to - from)) / 1.95);
    default: {
      const scale = SCALES[Math.floor((shape - 8) / 2)];
      if (!scale) return from;
      return scaleFrequency(from, scale, shape % 2 === 0 ? step : steps - step - 1);
    }
  }
}

/**
 * The tone of one effect of a sound expression: 72 digits for its wave, volumes, frequencies,
 * duration, and effects, followed by how much chance changes each, as CODAL's synthesizer
 * plays them.
 */
export function expressionTone(effect: string, random: () => number = Math.random): SimTone {
  const digits = (start: number, length: number) => Number(effect.slice(start, start + length));
  const varied = (start: number, rangeStart: number) => {
    const range = digits(rangeStart, 4);
    return Math.abs(digits(start, 4) + Math.floor(random() * (2 * range + 1)) - range);
  };
  const level = (value: number) => Math.min(value, 1023) / 1023;

  const frequencyHz = varied(5, 44);
  const endFrequencyHz = varied(18, 48);
  const volume = level(varied(1, 52));
  const endVolume = level(varied(26, 56));
  const durationMs = varied(9, 60);
  const shape = digits(13, 2);
  const modulation = digits(34, 2);
  const modulationAmount = varied(36, 64);
  const modulationSteps = Math.trunc((durationMs / 10000) * varied(40, 68));

  // Each effect sets the frequency or volume in steps spread evenly over the tone.
  let currentHz = frequencyHz;
  let currentVolume = volume;
  const effects: ReadonlyArray<{ steps: number; apply: (step: number, steps: number) => void }> = [
    {
      steps: digits(30, 4),
      apply: (step, steps) => {
        if (shape !== 0)
          currentHz = shapeFrequency(shape, frequencyHz, endFrequencyHz, step, steps);
      },
    },
    {
      steps: VOLUME_STEPS,
      apply: (step, steps) => {
        currentVolume = volume + ((endVolume - volume) * step) / steps;
      },
    },
    {
      steps: modulationSteps,
      apply: (step) => {
        // Vibrato and tremolo alternate between two values.
        const factor = step % 2 === 0 ? 1 / modulationAmount : modulationAmount;
        if (modulation === 3) {
          currentHz = frequencyHz + Math.sin(step) * (modulationAmount - frequencyHz);
        } else if (step > 0 && modulation === 1) {
          currentHz *= factor;
        } else if (step > 0 && modulation === 2) {
          currentVolume *= factor;
        }
      },
    },
  ];

  const events = effects.flatMap(({ steps, apply }, order) =>
    // The last step only ends the tone.
    Array.from({ length: Math.max(0, steps - 1) }, (_, step) => ({
      atMs: (durationMs * step) / steps,
      order,
      run: () => apply(step, steps),
    })),
  );
  events.sort((a, b) => a.atMs - b.atMs || a.order - b.order);

  const changes: SimToneChange[] = [];
  for (const { atMs, run } of events) {
    run();
    const change = {
      atMs,
      frequencyHz: heardFrequency(currentHz),
      volume: Math.min(1, currentVolume),
    };
    if (changes.at(-1)?.atMs === atMs) changes.pop();
    changes.push(change);
  }
  return { frequencyHz, durationMs, wave: WAVES[digits(0, 1)] ?? 'square', volume, changes };
}

/** The sounds that the Thymio's program waits for take one second. */
const THYMIO_SOUND_MS = 1000;

function numberedTones(
  file: string,
  tones: (sound: NumberedSound) => readonly SimTone[],
): readonly SimTone[] | undefined {
  const sound = NumberedSoundSchema.safeParse(file).data;
  return sound && tones(sound);
}

/** The sound `file` of robots with the runtime, if it is one that can be simulated. */
export function robotSound(runtime: CodegenRuntime, file: string): SimSound | undefined {
  let tones: readonly SimTone[] | undefined;
  switch (runtime) {
    case 'ev3dev':
    case 'lejos':
      tones = numberedTones(file, (sound) => EV3_SOUNDS[sound]);
      break;
    case 'edison':
      tones = numberedTones(file, (sound) => edisonTones(EDISON_SOUNDS[sound]));
      break;
    case 'aseba': {
      const sound = ThymioSoundSchema.safeParse(file).data;
      if (sound) {
        const played = THYMIO_SOUNDS[sound];
        tones = [...played, rest(THYMIO_SOUND_MS - soundDurationMs({ tones: played }))];
      }
      break;
    }
    case 'micropython-mbed': {
      const name = file.toUpperCase();
      const melody = MelodySchema.safeParse(name).data;
      const expression = SoundExpressionSchema.safeParse(name).data;
      if (melody) tones = melodyTones(MELODIES[melody]);
      else if (expression) {
        tones = SOUND_EXPRESSIONS[expression].map((effect) => expressionTone(effect));
      }
      break;
    }
    default:
      break;
  }
  return tones && { tones };
}
