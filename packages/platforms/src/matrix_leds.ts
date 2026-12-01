import type {
  ConfigurationModel,
  MatrixSize,
  RobotPluginManifest,
  RobotViewMatrix,
} from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';

/** Bounding box of an LED of a matrix, in the coordinates where the matrix is upright. */
export interface MatrixLedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Indices of `boxes` by row and column: sorted by y into rows, each row by x. */
export function matrixLedOrder(
  boxes: readonly MatrixLedBox[],
  rows: number,
  columns: number,
): number[][] {
  if (boxes.length !== rows * columns) {
    throw new Error(`Expected ${rows} × ${columns} matrix LEDs, got ${boxes.length}`);
  }
  const centerX = (i: number) => boxes[i].x + boxes[i].width / 2;
  const centerY = (i: number) => boxes[i].y + boxes[i].height / 2;
  const byY = boxes.map((_, i) => i).sort((a, b) => centerY(a) - centerY(b));
  return Array.from({ length: rows }, (_, r) =>
    byY.slice(r * columns, (r + 1) * columns).sort((a, b) => centerX(a) - centerX(b)),
  );
}

/** `grid` as an image of `size`: cropped, or filled up with dark pixels right and below. */
export function fittedImage(grid: readonly number[][], size: MatrixSize): number[][] {
  return Array.from({ length: size.rows }, (_, r) =>
    Array.from({ length: size.columns }, (_, c) => grid[r]?.[c] ?? 0),
  );
}

/** Whether the robot's LED matrix is a module that its configuration may leave out. */
export function isLedMatrixModule(manifest: RobotPluginManifest): boolean {
  return (
    manifest.robotView?.matrix !== undefined &&
    (manifest.hardware?.componentTypes ?? []).some((t) => t.type === 'LEDMATRIX' && !t.builtin)
  );
}

/** The robot's LED matrix, if it has one built in or configured as a module. */
export function configuredLedMatrix(
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
): RobotViewMatrix | undefined {
  const matrix = manifest.robotView?.matrix;
  if (!matrix || !isLedMatrixModule(manifest)) return matrix;
  return Object.values(config.components).some((c) => isOfType(c, ['LEDMATRIX']))
    ? matrix
    : undefined;
}
