import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { StackMachineInterpreter } from '../index.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});

/** The value of `x` after `x := test <condition> if true 1 else 2`, compiled as core_ast does. */
function ternary(condition: boolean): unknown {
  const interpreter = new StackMachineInterpreter({
    ops: [
      { opc: C.EXPR, [C.EXPR]: C.BOOL_CONST, [C.VALUE]: condition },
      { opc: C.JUMP, [C.CONDITIONAL]: false, [C.TARGET]: 4 },
      num(1),
      { opc: C.JUMP, [C.CONDITIONAL]: C.ALWAYS, [C.TARGET]: 5 },
      num(2),
      { opc: C.VAR_DECLARATION, [C.NAME]: 'x' },
      { opc: C.STOP },
    ],
  });
  interpreter.stepFrame(0, 1000);
  expect(interpreter.isTerminated()).toBe(true);
  return interpreter.getVariable('x');
}

describe('ternary expression in the stack machine', () => {
  it('yields the value of the branch the condition selects', () => {
    expect(ternary(true)).toBe(1);
    expect(ternary(false)).toBe(2);
  });
});
