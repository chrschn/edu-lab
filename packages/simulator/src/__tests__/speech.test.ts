import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { SimSpeech } from '../index.js';
import { speechDurationMs, speechWordsPerMinute, StackMachineInterpreter } from '../index.js';

const constant = (opc: string, value: unknown): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: opc,
  [C.VALUE]: value,
});

const say = (text: string, speed = 30, pitch = 50): StackMachineInstruction[] => [
  constant(C.STRING_CONST, text),
  constant(C.NUM_CONST, speed),
  constant(C.NUM_CONST, pitch),
  { opc: C.SAY_TEXT_ACTION },
];

const interpreterOf = (...ops: StackMachineInstruction[]) =>
  new StackMachineInterpreter({ ops: [...ops, { opc: C.STOP }] });

/** The text that the program says. */
function spoken(interpreter: StackMachineInterpreter): SimSpeech {
  const { speech } = interpreter.hardwareState.actions;
  if (!speech) throw new Error('The program says nothing.');
  return speech;
}

/** 35 characters, which take 2 seconds at the default speed. */
const TWO_SECONDS = 'x'.repeat(35);

describe('speech in the stack machine', () => {
  it('lasts an estimated time', () => {
    const interpreter = interpreterOf(...say(TWO_SECONDS), ...say('Hi', 60, 20));
    interpreter.stepFrame(1000);
    expect(spoken(interpreter)).toEqual({
      text: TWO_SECONDS,
      language: null,
      speed: 30,
      pitch: 50,
    });
    interpreter.stepFrame(2999);
    expect(spoken(interpreter).text).toBe(TWO_SECONDS);
    interpreter.stepFrame(3000);
    expect(spoken(interpreter)).toEqual({ text: 'Hi', language: null, speed: 60, pitch: 20 });
  });

  it('lasts until the end it is told', () => {
    const interpreter = interpreterOf(...say(TWO_SECONDS));
    interpreter.stepFrame(1000);
    const speech = spoken(interpreter);
    interpreter.setSpeechEnd(speech, Infinity);
    interpreter.stepFrame(60_000);
    expect(interpreter.isTerminated()).toBe(false);
    interpreter.setSpeechEnd(speech, 60_000);
    interpreter.stepFrame(60_000);
    expect(interpreter.isTerminated()).toBe(true);
  });

  it('ignores the end of a text the program no longer waits for', () => {
    const interpreter = interpreterOf(...say(TWO_SECONDS), ...say('Hello'));
    interpreter.stepFrame(1000);
    const first = spoken(interpreter);
    interpreter.stepFrame(3000);
    expect(spoken(interpreter).text).toBe('Hello');
    interpreter.setSpeechEnd(first, Infinity);
    interpreter.stepFrame(10_000);
    expect(interpreter.isTerminated()).toBe(true);
  });

  it('uses the language the program sets', () => {
    const interpreter = interpreterOf(
      { opc: C.SET_LANGUAGE_ACTION, [C.LANGUAGE]: 'pt-pt' },
      ...say('Olá'),
    );
    interpreter.stepFrame(1000);
    expect(spoken(interpreter).language).toBe('pt-pt');
  });

  it('skips blank texts', () => {
    const interpreter = interpreterOf(...say('  '));
    interpreter.stepFrame(1000);
    expect(interpreter.isTerminated()).toBe(true);
    expect(interpreter.hardwareState.actions.speech).toBeNull();
  });

  it('uses the default speed and pitch instead of invalid ones', () => {
    const interpreter = interpreterOf(...say('Hi', NaN, Infinity));
    interpreter.stepFrame(1000);
    expect(spoken(interpreter)).toMatchObject({ speed: 30, pitch: 50 });
  });
});

describe('the speed of speech', () => {
  it('goes from 100 to 350 words per minute, as on the EV3', () => {
    expect([-10, 0, 30, 100, 200].map(speechWordsPerMinute)).toEqual([100, 100, 175, 350, 350]);
    const speech = { text: TWO_SECONDS, language: null, pitch: 50 };
    expect(speechDurationMs({ ...speech, speed: 30 })).toBeCloseTo(2000);
    expect(speechDurationMs({ ...speech, speed: 100 })).toBeCloseTo(1000);
  });
});
