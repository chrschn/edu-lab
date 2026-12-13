/** Robots whose firmware has no floating point, and calculates with whole numbers only. */
import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';

/** Functions of one number whose results are decimals. */
const DECIMAL_FUNCTIONS: ReadonlySet<string> = new Set([
  'ROOT',
  'SIN',
  'COS',
  'TAN',
  'ASIN',
  'ACOS',
  'ATAN',
  'EXP',
  'LN',
  'LOG10',
]);

/** Whether the node needs decimals, which a robot without floating point can't calculate. */
export function needsDecimals(node: NepoExpr | NepoStmt): boolean {
  switch (node.kind) {
    case 'NumConst':
      return !Number.isInteger(node.value);
    case 'MathConst':
    case 'MathRandomFloatExpr':
      return true;
    case 'MathSingleExpr':
      return DECIMAL_FUNCTIONS.has(node.func);
    case 'MathOnListExpr':
      return node.op === 'AVERAGE' || node.op === 'STD_DEV';
    default:
      return false;
  }
}
