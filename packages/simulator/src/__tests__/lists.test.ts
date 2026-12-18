import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { StackMachineInterpreter } from '../index.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});

/** The value of `x` after `x := sub-list of [1, 2, 3, 4, 5]` with the given ends and indices. */
function sublist(from: string, to: string, indices: number[]): unknown {
  const interpreter = new StackMachineInterpreter({
    ops: [
      ...[1, 2, 3, 4, 5].map(num),
      { opc: C.EXPR, [C.EXPR]: C.CREATE_LIST, [C.NUMBER]: 5 },
      ...indices.map(num),
      { opc: C.EXPR, [C.EXPR]: C.LIST_GET_SUBLIST, [C.POSITION]: [from, to] },
      { opc: C.VAR_DECLARATION, [C.NAME]: 'x' },
      { opc: C.STOP },
    ],
  });
  interpreter.stepFrame(0, 1000);
  expect(interpreter.isTerminated()).toBe(true);
  return interpreter.getVariable('x');
}

describe('sub-lists in the stack machine', () => {
  it('includes both ends', () => {
    expect(sublist(C.FROM_START, C.FROM_START, [1, 3])).toEqual([2, 3, 4]);
    expect(sublist(C.FROM_END, C.FROM_END, [3, 1])).toEqual([2, 3, 4]);
    expect(sublist(C.FIRST, C.FROM_END, [0])).toEqual([1, 2, 3, 4, 5]);
    expect(sublist(C.FROM_START, C.LAST, [3])).toEqual([4, 5]);
    expect(sublist(C.FIRST, C.LAST, [])).toEqual([1, 2, 3, 4, 5]);
  });

  it('caps CREATE_LIST_REPEAT, call stack depth, and large PRIME checks without freezing', () => {
    const repeatVm = new StackMachineInterpreter({
      ops: [
        num(7),
        num(50_000_000),
        { opc: C.EXPR, [C.EXPR]: C.CREATE_LIST_REPEAT },
        { opc: C.EXPR, [C.EXPR]: C.MATH_ON_LIST, [C.OP]: C.MAX },
        { opc: C.VAR_DECLARATION, [C.NAME]: 'm' },
        num(9007199254740881),
        { opc: C.EXPR, [C.EXPR]: C.MATH_PROP_FUNCT, [C.OP]: 'PRIME' },
        { opc: C.VAR_DECLARATION, [C.NAME]: 'p' },
        { opc: C.STOP },
      ],
    });
    const start = Date.now();
    repeatVm.stepFrame(0, 1000);
    expect(Date.now() - start).toBeLessThan(200);
    expect(repeatVm.getVariable('m')).toBe(7);
    expect(repeatVm.getVariable('p')).toBe(true);

    const recurseVm = new StackMachineInterpreter({
      ops: [{ opc: C.CALL, [C.NAMES]: [], [C.TARGET]: 0 }, { opc: C.STOP }],
    });
    recurseVm.stepFrame(0, 1000);
    expect(recurseVm.isTerminated()).toBe(true);
  });
});
