import type { MatrixSize } from '@edulab/protocol';
import type { NepoExpr } from '../../ast/nodes.js';

/** The size of a robot without an LED matrix, on which images and pixels show nothing. */
export const NO_MATRIX: MatrixSize = { rows: 0, columns: 0 };

/** The most pixels an image can be shifted by and still show something. */
export function maxImageShift({ rows, columns }: MatrixSize): number {
  return Math.max(rows, columns);
}

/** Whether an image can be shifted by the expression as it is: a whole number up to the size. */
export function isImageShiftCount(expr: NepoExpr, size: MatrixSize): boolean {
  return (
    expr.kind === 'NumConst' &&
    Number.isInteger(expr.value) &&
    expr.value >= 0 &&
    expr.value <= maxImageShift(size)
  );
}

/** Helper code with `{rows}`, `{columns}` and `{shift}` replaced by the matrix's size. */
export function sizedMatrixCode(code: string, size: MatrixSize): string {
  return code
    .replaceAll('{rows}', String(size.rows))
    .replaceAll('{columns}', String(size.columns))
    .replaceAll('{shift}', String(maxImageShift(size)));
}
