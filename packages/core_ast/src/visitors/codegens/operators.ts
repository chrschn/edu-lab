import type { BinaryOp } from '../../ast/nodes.js';

/** Infix symbols of the binary operators in Python. */
export const PYTHON_BINARY_OPS: Record<BinaryOp, string> = {
  ADD: '+',
  MINUS: '-',
  MULTIPLY: '*',
  DIVIDE: '/',
  MOD: '%',
  POWER: '**',
  EQ: '==',
  NEQ: '!=',
  LT: '<',
  LTE: '<=',
  GT: '>',
  GTE: '>=',
  AND: 'and',
  OR: 'or',
};

/** Infix symbols of the binary operators in C++; `null` where a function is called. */
export const CPP_BINARY_OPS: Record<BinaryOp, string | null> = {
  ADD: '+',
  MINUS: '-',
  MULTIPLY: '*',
  DIVIDE: '/',
  MOD: '%',
  POWER: null,
  EQ: '==',
  NEQ: '!=',
  LT: '<',
  LTE: '<=',
  GT: '>',
  GTE: '>=',
  AND: '&&',
  OR: '||',
};
