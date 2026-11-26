/** The operators and special names that the DSL printer and parser share. */

/** A block written as an infix operator. */
export interface BinaryOperator {
  symbol: string;
  type: string;
  /** The `OP` field value, unless the block has a single operation. */
  op?: string;
  /** The names of the left and right inputs. */
  left: string;
  right: string;
  /** Higher binds tighter. */
  precedence: number;
  rightAssociative?: boolean;
}

const arithmetic = (symbol: string, op: string, precedence: number): BinaryOperator => ({
  symbol,
  type: 'math_arithmetic',
  op,
  left: 'A',
  right: 'B',
  precedence,
});
const compare = (symbol: string, op: string): BinaryOperator => ({
  symbol,
  type: 'logic_compare',
  op,
  left: 'A',
  right: 'B',
  precedence: COMPARE_PRECEDENCE,
});
const logic = (symbol: string, op: string, precedence: number): BinaryOperator => ({
  symbol,
  type: 'logic_operation',
  op,
  left: 'A',
  right: 'B',
  precedence,
});

export const NOT_PRECEDENCE = 3;
export const COMPARE_PRECEDENCE = 4;
export const UNARY_MINUS_PRECEDENCE = 7;
/** Literals, variables, calls and parenthesized expressions. */
export const ATOM_PRECEDENCE = 9;

export const BINARY_OPERATORS: readonly BinaryOperator[] = [
  logic('or', 'OR', 1),
  logic('and', 'AND', 2),
  compare('==', 'EQ'),
  compare('!=', 'NEQ'),
  compare('<', 'LT'),
  compare('<=', 'LTE'),
  compare('>', 'GT'),
  compare('>=', 'GTE'),
  arithmetic('+', 'ADD', 5),
  arithmetic('-', 'MINUS', 5),
  arithmetic('*', 'MULTIPLY', 6),
  arithmetic('/', 'DIVIDE', 6),
  {
    symbol: '%',
    type: 'math_modulo',
    left: 'DIVIDEND',
    right: 'DIVISOR',
    precedence: 6,
  },
  { ...arithmetic('^', 'POWER', 8), rightAssociative: true },
];

/** The operator a block is written as, if any. */
export function binaryOperatorOf(type: string, op: unknown): BinaryOperator | undefined {
  return BINARY_OPERATORS.find((o) => o.type === type && (o.op === undefined || o.op === op));
}

/** The name of the start block. */
export const START_NAME = 'start';
/** An empty value input or list item. */
export const EMPTY_VALUE = '_';

export const START_TYPE = 'robControls_start';
export const GLOBAL_DECLARE = 'robGlobalVariables_declare';
export const LOCAL_DECLARE = 'robLocalVariables_declare';
export const DEF_NO_RETURN = 'robProcedures_defnoreturn';
export const DEF_RETURN = 'robProcedures_defreturn';
export const CALL_NO_RETURN = 'robProcedures_callnoreturn';
export const CALL_RETURN = 'robProcedures_callreturn';
export const IF_RETURN = 'robProcedures_ifreturn';
export const MATRIX_IMAGE = 'mbedImage_image';

/** Words with a meaning of their own, which never name a block. */
export const KEYWORDS: ReadonlySet<string> = new Set([
  'and',
  'or',
  'not',
  'true',
  'false',
  'null',
  'call',
  'var',
  'def',
  'return',
  'return_if',
  START_NAME,
  EMPTY_VALUE,
]);

/** A value written without quotes: a word of letters, digits and `_`. */
export const BARE_WORD = /^[A-Za-z_][A-Za-z0-9_]*$/;
