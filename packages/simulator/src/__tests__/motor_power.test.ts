import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { StackMachineInterpreter } from '../index.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});

describe('motor power and volume in the stack machine', () => {
  it('sets and reads the power of a motor and reads the volume', () => {
    const interpreter = new StackMachineInterpreter({
      ops: [
        num(40),
        { opc: C.MOTOR_SET_POWER, [C.PORT]: 'b' },
        { opc: C.MOTOR_GET_POWER, [C.PORT]: 'b' },
        { opc: C.VAR_DECLARATION, [C.NAME]: 'power' },
        num(70),
        { opc: C.SET_VOLUME_ACTION },
        { opc: C.GET_VOLUME },
        { opc: C.VAR_DECLARATION, [C.NAME]: 'volume' },
        { opc: C.STOP },
      ],
    });
    interpreter.stepFrame(0, 1000);
    expect(interpreter.isTerminated()).toBe(true);
    expect(interpreter.getVariable('power')).toBe(40);
    expect(interpreter.getVariable('volume')).toBe(70);
    expect(interpreter.hardwareState.motors.b?.power).toBe(40);
  });
});
