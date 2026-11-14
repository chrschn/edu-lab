import type { StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { StackMachineInterpreter } from '../index.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});
const variable = (name: string): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.VAR,
  [C.NAME]: name,
});

function run(ops: StackMachineInstruction[]): StackMachineInterpreter {
  const interpreter = new StackMachineInterpreter({ ops });
  interpreter.stepFrame(0, 1000);
  expect(interpreter.isTerminated()).toBe(true);
  return interpreter;
}

describe('function calls in the stack machine', () => {
  it('binds parameters, returns values, and restores the variables parameters shadow', () => {
    // x := 5; result := twice(21), where twice(x) returns x * 2
    const interpreter = run([
      num(5),
      { opc: C.VAR_DECLARATION, [C.NAME]: 'x' },
      num(21),
      { opc: C.CALL, [C.NAMES]: ['x'], [C.TARGET]: 7 },
      { opc: C.VAR_DECLARATION, [C.NAME]: 'result' },
      { opc: C.STOP },
      { opc: C.STOP },
      variable('x'),
      num(2),
      { opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.MULTIPLY },
      { opc: C.RETURN, [C.VALUES]: true },
    ]);
    expect(interpreter.getVariable('result')).toBe(42);
    expect(interpreter.getVariable('x')).toBe(5);
  });

  it('supports recursion', () => {
    // result := sum(4), where sum(n) returns n + sum(n - 1) if n > 0, and 0 otherwise
    const interpreter = run([
      num(4),
      { opc: C.CALL, [C.NAMES]: ['n'], [C.TARGET]: 4 },
      { opc: C.VAR_DECLARATION, [C.NAME]: 'result' },
      { opc: C.STOP },
      // 4: if n > 0 return n + sum(n - 1)
      variable('n'),
      num(0),
      { opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.GT },
      { opc: C.JUMP, [C.CONDITIONAL]: false, [C.TARGET]: 16 },
      variable('n'),
      variable('n'),
      num(1),
      { opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.MINUS },
      { opc: C.CALL, [C.NAMES]: ['n'], [C.TARGET]: 4 },
      { opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.ADD },
      { opc: C.RETURN, [C.VALUES]: true },
      { opc: C.STOP },
      // 16: return 0
      num(0),
      { opc: C.RETURN, [C.VALUES]: true },
    ]);
    expect(interpreter.getVariable('result')).toBe(10);
    expect(interpreter.getVariable('n')).toBeUndefined();
  });
});
