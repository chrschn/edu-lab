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

/** Infix symbols of the binary operators in C++ and Java; `null` where a function is called. */
export const C_FAMILY_BINARY_OPS: Record<BinaryOp, string | null> = {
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

/**
 * Infix symbols of the binary operators in Aseba; `null` for those it lacks. Comparisons and
 * logic operators are only allowed in conditions, which the generator does not support yet.
 */
export const ASEBA_BINARY_OPS: Record<BinaryOp, string | null> = {
  ADD: '+',
  MINUS: '-',
  MULTIPLY: '*',
  DIVIDE: '/',
  MOD: '%',
  POWER: null,
  EQ: null,
  NEQ: null,
  LT: null,
  LTE: null,
  GT: null,
  GTE: null,
  AND: null,
  OR: null,
};
