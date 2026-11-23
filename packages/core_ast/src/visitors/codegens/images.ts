import type { NepoExpr } from '../../ast/nodes.js';

/** Whether an image can be shifted by the expression as it is: a whole number from 0 to 5. */
export function isImageShiftCount(expr: NepoExpr): boolean {
  return (
    expr.kind === 'NumConst' && Number.isInteger(expr.value) && expr.value >= 0 && expr.value <= 5
  );
}
