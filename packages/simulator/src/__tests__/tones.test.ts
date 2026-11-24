import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { StackMachineInterpreter } from '../index.js';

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
    expect(actions.tone).toBeNull();

    interpreter.stepFrame(1000);
    const first = actions.tone;
    expect(first).toEqual({ frequencyHz: 440, durationMs: 500 });
    interpreter.stepFrame(1499);
    expect(actions.tone).toBe(first);

    interpreter.stepFrame(1500);
    expect(actions.tone).toEqual({ frequencyHz: 880, durationMs: 100 });
    interpreter.stepFrame(1599);
    expect(interpreter.isTerminated()).toBe(false);
    interpreter.stepFrame(1600);
    expect(interpreter.isTerminated()).toBe(true);
  });

  it('are told apart when they are equal', () => {
    const interpreter = new StackMachineInterpreter({ ops: [...tone(440, 10), ...tone(440, 10)] });
    const { actions } = interpreter.hardwareState;
    interpreter.stepFrame(1000);
    const first = actions.tone;
    interpreter.stepFrame(1010);
    expect(actions.tone).toEqual(first);
    expect(actions.tone).not.toBe(first);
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
    expect(interpreter.hardwareState.actions.tone).toBeNull();
    expect(interpreter.isTerminated()).toBe(true);
  });
});
