import { describe, expect, it } from 'vitest';
import { matrixLedOrder } from '../simulation/robot_view_svg.js';

/** Boxes of a `rows` × `columns` grid in shuffled order, with their grid position. */
function shuffledGrid(rows: number, columns: number, jitter = 0) {
  const cells = Array.from({ length: rows * columns }, (_, i) => {
    const [r, c] = [Math.floor(i / columns), i % columns];
    const offset = ((i * 7) % 3) - 1;
    return {
      r,
      c,
      box: { x: c * 60 + offset * jitter, y: r * 60 - offset * jitter, width: 12, height: 32 },
    };
  });
  return cells.sort((a, b) => ((a.r * 31 + a.c * 17) % 13) - ((b.r * 31 + b.c * 17) % 13));
}

describe('matrixLedOrder', () => {
  it.each([
    [5, 5, 0],
    [8, 16, 0],
    [5, 5, 4],
  ])('orders a %i × %i grid by row and column (jitter %i)', (rows, columns, jitter) => {
    const cells = shuffledGrid(rows, columns, jitter);
    const order = matrixLedOrder(
      cells.map((cell) => cell.box),
      rows,
      columns,
    );
    expect(order.map((row) => row.map((i) => [cells[i].r, cells[i].c]))).toEqual(
      Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => [r, c])),
    );
  });

  it('fails for a wrong number of LEDs', () => {
    expect(() => matrixLedOrder([{ x: 0, y: 0, width: 1, height: 1 }], 5, 5)).toThrow(/5 × 5/);
  });
});
