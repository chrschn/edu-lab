/** Position of a pixel of the matrix image block. */
export interface PixelPosition {
  column: number;
  row: number;
}

/** The name of the image block's pixel field at `column` and `row`, e.g. `Pf1`. */
export function pixelFieldName(column: number, row: number): string {
  return `P${column.toString(16)}${row.toString(16)}`;
}

/** The position of the pixel that a field of the image block names, if it names one. */
export function parsePixelFieldName(name: string): PixelPosition | undefined {
  const match = /^P([0-9a-f])([0-9a-f])$/.exec(name);
  return match ? { column: parseInt(match[1], 16), row: parseInt(match[2], 16) } : undefined;
}
