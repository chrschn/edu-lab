import type { SimDisplay } from '../vm/interpreter.js';

/** Brightness of a fully lit LED of a matrix display. */
export const MATRIX_MAX_BRIGHTNESS = 9;

/** Rows and columns of a matrix display. */
const MATRIX_SIZE = 5;

const TEXT_STEP_MS = 150;
const CHARACTER_STEP_MS = 400;
const ANIMATION_STEP_MS = 150;

/** Glyphs of the 5 × 5 font: the width, then the lit pixels, counted from 1 down each column. */
const FONT: Readonly<Record<string, readonly number[]>> = {
  A: [4, 2, 3, 4, 5, 6, 8, 11, 13, 17, 18, 19, 20],
  Ä: [4, 2, 3, 4, 5, 6, 8, 11, 13, 17, 18, 19, 20],
  B: [4, 1, 2, 3, 4, 5, 6, 8, 10, 11, 13, 15, 17, 19],
  C: [4, 2, 3, 4, 6, 10, 11, 15, 16, 20],
  D: [4, 1, 2, 3, 4, 5, 6, 10, 11, 15, 17, 18, 19],
  E: [4, 1, 2, 3, 4, 5, 6, 8, 10, 11, 13, 15, 16, 20],
  F: [4, 1, 2, 3, 4, 5, 6, 8, 11, 13, 16],
  G: [5, 2, 3, 4, 6, 10, 11, 15, 16, 18, 20, 23, 24],
  H: [4, 1, 2, 3, 4, 5, 8, 13, 16, 17, 18, 19, 20],
  I: [3, 1, 5, 6, 7, 8, 9, 10, 11, 15],
  J: [5, 1, 4, 6, 10, 11, 15, 16, 17, 18, 19, 21],
  K: [4, 1, 2, 3, 4, 5, 8, 12, 14, 16, 20],
  L: [4, 1, 2, 3, 4, 5, 10, 15, 20],
  M: [5, 1, 2, 3, 4, 5, 7, 13, 17, 21, 22, 23, 24, 25],
  N: [5, 1, 2, 3, 4, 5, 7, 13, 19, 21, 22, 23, 24, 25],
  O: [4, 2, 3, 4, 6, 10, 11, 15, 17, 18, 19],
  Ö: [4, 2, 3, 4, 6, 10, 11, 15, 17, 18, 19],
  P: [4, 1, 2, 3, 4, 5, 6, 8, 11, 13, 17],
  Q: [4, 2, 3, 6, 9, 11, 14, 15, 17, 18, 20],
  R: [5, 1, 2, 3, 4, 5, 6, 8, 11, 13, 17, 19, 25],
  S: [4, 2, 5, 6, 8, 10, 11, 13, 15, 16, 19],
  T: [5, 1, 6, 11, 12, 13, 14, 15, 16, 21],
  U: [4, 1, 2, 3, 4, 10, 15, 16, 17, 18, 19],
  Ü: [4, 1, 2, 3, 4, 10, 15, 16, 17, 18, 19],
  V: [5, 1, 2, 3, 9, 15, 19, 21, 22, 23],
  W: [5, 1, 2, 3, 4, 5, 9, 13, 19, 21, 22, 23, 24, 25],
  X: [4, 1, 2, 4, 5, 8, 13, 16, 17, 19, 20],
  Y: [5, 1, 7, 13, 14, 15, 17, 21],
  Z: [4, 1, 4, 5, 6, 8, 10, 11, 12, 15, 16, 20],
  a: [5, 3, 4, 7, 10, 12, 15, 17, 18, 19, 20, 25],
  ä: [5, 1, 3, 4, 7, 10, 12, 15, 17, 18, 19, 20, 21, 25],
  b: [4, 1, 2, 3, 4, 5, 8, 10, 13, 15, 19],
  c: [4, 3, 4, 7, 10, 12, 15, 17, 20],
  d: [4, 4, 8, 10, 13, 15, 16, 17, 18, 19, 20],
  e: [4, 2, 3, 4, 6, 8, 10, 11, 13, 15, 17, 20],
  f: [4, 3, 7, 8, 9, 10, 11, 13, 16],
  g: [4, 2, 6, 8, 10, 11, 13, 15, 16, 17, 18, 19],
  h: [5, 1, 2, 3, 4, 5, 8, 13, 19, 20],
  i: [1, 1, 3, 4, 5],
  j: [3, 5, 10, 11, 13, 14],
  k: [4, 1, 2, 3, 4, 5, 8, 12, 14, 20],
  l: [3, 1, 2, 3, 4, 10, 15],
  m: [5, 2, 3, 4, 5, 7, 13, 17, 22, 23, 24, 25],
  n: [4, 2, 3, 4, 5, 7, 12, 18, 19, 20],
  o: [4, 3, 4, 7, 10, 12, 15, 18, 19],
  ö: [4, 1, 3, 4, 7, 10, 12, 15, 16, 18, 19],
  p: [4, 2, 3, 4, 5, 7, 9, 12, 14, 18],
  q: [4, 3, 7, 9, 12, 14, 17, 18, 19, 20],
  r: [4, 3, 4, 5, 7, 12, 17],
  s: [4, 5, 8, 10, 12, 14, 17],
  t: [4, 1, 2, 3, 4, 8, 10, 13, 15, 20],
  u: [5, 2, 3, 4, 10, 15, 17, 18, 19, 20, 25],
  ü: [5, 2, 3, 4, 10, 15, 17, 18, 19, 20, 25],
  v: [5, 2, 3, 9, 15, 19, 22, 23],
  w: [5, 2, 3, 4, 5, 10, 14, 20, 22, 23, 24, 25],
  x: [4, 2, 5, 8, 9, 13, 14, 17, 20],
  y: [5, 2, 5, 8, 10, 14, 18, 22],
  z: [4, 2, 5, 7, 9, 10, 12, 13, 15, 17, 20],
  ' ': [5],
  '!': [1, 1, 2, 3, 5],
  '?': [5, 2, 6, 11, 13, 15, 16, 18, 22],
  ',': [2, 5, 9],
  '.': [1, 4],
  '[': [3, 1, 2, 3, 4, 5, 6, 10, 11, 15],
  ']': [3, 1, 5, 6, 10, 11, 12, 13, 14, 15],
  '{': [3, 3, 6, 7, 8, 9, 10, 11, 15],
  '}': [3, 1, 5, 6, 7, 8, 9, 10, 13],
  '(': [2, 2, 3, 4, 6, 10],
  ')': [2, 1, 5, 7, 8, 9],
  '<': [3, 3, 7, 9, 11, 15],
  '>': [3, 1, 5, 7, 9, 13],
  '/': [5, 5, 9, 13, 17, 21],
  '\\': [5, 1, 7, 13, 19, 25],
  ':': [1, 2, 4],
  ';': [2, 5, 7, 9],
  '"': [3, 1, 2, 11, 12],
  "'": [1, 1, 2],
  '@': [5, 2, 3, 4, 6, 10, 11, 13, 15, 16, 19, 22, 23, 24],
  '#': [5, 2, 4, 6, 7, 8, 9, 10, 12, 14, 16, 17, 18, 19, 20, 22, 24],
  '%': [5, 1, 2, 5, 6, 9, 13, 17, 20, 21, 24, 25],
  '^': [3, 2, 6, 12],
  '*': [3, 2, 4, 8, 12, 14],
  '-': [3, 3, 8, 13],
  '+': [3, 3, 7, 8, 9, 13],
  _: [5, 5, 10, 15, 20, 25],
  '=': [3, 2, 4, 7, 9, 12, 14],
  '|': [1, 1, 2, 3, 4, 5],
  '~': [4, 3, 8, 14, 19],
  '`': [2, 1, 7],
  '´': [2, 2, 6],
  '0': [4, 2, 3, 4, 6, 10, 11, 15, 17, 18, 19],
  '1': [3, 2, 5, 6, 7, 8, 9, 10, 15],
  '2': [4, 1, 4, 5, 6, 8, 10, 11, 13, 15, 17, 20],
  '3': [5, 1, 4, 6, 10, 11, 13, 15, 16, 17, 19],
  '4': [5, 3, 4, 7, 9, 11, 14, 16, 17, 18, 19, 20, 24],
  '5': [5, 1, 2, 3, 5, 6, 8, 10, 11, 13, 15, 16, 18, 20, 21, 24],
  '6': [5, 4, 8, 10, 12, 13, 15, 16, 18, 20, 24],
  '7': [5, 1, 5, 6, 9, 11, 13, 16, 17, 21],
  '8': [5, 2, 4, 6, 8, 10, 11, 13, 15, 16, 18, 20, 22, 24],
  '9': [5, 2, 6, 8, 10, 11, 13, 14, 16, 18, 22],
};

/** Brightness of the LEDs of a column, from top to bottom. */
type Column = number[];

/** Brightness of the LEDs of a matrix display, by row and column. */
export type MatrixFrame = number[][];

const blankColumn = (): Column => new Array<number>(MATRIX_SIZE).fill(0);

function glyphColumns(char: string): Column[] {
  const [width, ...pixels] = FONT[char] ?? FONT[' '];
  const columns = Array.from({ length: width }, blankColumn);
  for (const pixel of pixels) {
    columns[Math.floor((pixel - 1) / MATRIX_SIZE)][(pixel - 1) % MATRIX_SIZE] =
      MATRIX_MAX_BRIGHTNESS;
  }
  return columns;
}

/** Columns that `text` scrolls through the display with, 2 empty columns between characters. */
function scrollingColumns(text: string): Column[] {
  const columns = [blankColumn(), blankColumn()];
  for (const char of text) columns.push(...glyphColumns(char), blankColumn(), blankColumn());
  columns.push(blankColumn(), blankColumn(), blankColumn());
  return columns;
}

/** The frames of `text` shown character by character, each centered, then a blank frame. */
function characterFrames(text: string): MatrixFrame[] {
  const frames = [...text].map((char) => {
    const glyph = glyphColumns(char);
    const shift = Math.floor((MATRIX_SIZE - glyph.length) / 2);
    const columns = Array.from(
      { length: MATRIX_SIZE },
      (_, c) => glyph[c - shift] ?? blankColumn(),
    );
    return frameFromColumns(columns, 0);
  });
  if (frames.length > 1) frames.push(blankFrame());
  return frames;
}

function frameFromColumns(columns: readonly Column[], first: number): MatrixFrame {
  return Array.from({ length: MATRIX_SIZE }, (_, r) =>
    Array.from({ length: MATRIX_SIZE }, (_, c) => columns[first + c]?.[r] ?? 0),
  );
}

function blankFrame(): MatrixFrame {
  return Array.from({ length: MATRIX_SIZE }, () => new Array<number>(MATRIX_SIZE).fill(0));
}

/** How long a matrix display takes to show `display`, during which the program waits. */
export function matrixDisplayDurationMs(display: SimDisplay | null): number {
  switch (display?.kind) {
    case 'text':
      return (scrollingColumns(display.text).length - MATRIX_SIZE) * TEXT_STEP_MS;
    case 'character':
      return characterFrames(display.text).length * CHARACTER_STEP_MS;
    case 'animation':
      return display.images.length * ANIMATION_STEP_MS;
    default:
      return 0;
  }
}

/** What a matrix display shows of `display` at the time `nowMs`. */
export function matrixDisplayFrame(display: SimDisplay | null, nowMs: number): MatrixFrame {
  if (!display) return blankFrame();
  const step = (ms: number, count: number) =>
    Math.max(0, Math.min(count - 1, Math.floor((nowMs - display.sinceMs) / ms)));
  switch (display.kind) {
    case 'text': {
      const columns = scrollingColumns(display.text);
      return frameFromColumns(columns, step(TEXT_STEP_MS, columns.length - MATRIX_SIZE + 1));
    }
    case 'character': {
      const frames = characterFrames(display.text);
      return frames[step(CHARACTER_STEP_MS, frames.length)] ?? blankFrame();
    }
    case 'image':
    case 'animation': {
      const image = display.images[step(ANIMATION_STEP_MS, display.images.length)];
      return image ? imageFrame(image) : blankFrame();
    }
    case 'picture':
      return blankFrame();
  }
}

function imageFrame(rows: readonly number[][]): MatrixFrame {
  return Array.from({ length: MATRIX_SIZE }, (_, r) =>
    Array.from({ length: MATRIX_SIZE }, (_, c) =>
      Math.max(0, Math.min(MATRIX_MAX_BRIGHTNESS, Number(rows[r]?.[c]) || 0)),
    ),
  );
}

/** A brightness from 0 to 9, rounded; anything else is clamped, a non-number is 0. */
export function brightnessLevel(value: unknown): number {
  return Math.round(Math.max(0, Math.min(MATRIX_MAX_BRIGHTNESS, Number(value) || 0)));
}

/** `frame` with the LED in column x, row y set to `level`; LEDs outside the display are ignored. */
export function withPixel(frame: MatrixFrame, x: number, y: number, level: number): MatrixFrame {
  return frame.map((row, r) => row.map((value, c) => (r === y && c === x ? level : value)));
}

/** The directions an image is shifted in. */
export type ImageShift = 'up' | 'down' | 'left' | 'right';

/** Columns and rows an image moves per pixel it is shifted by. */
const SHIFT_STEPS: Readonly<Record<ImageShift, readonly [columns: number, rows: number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** `image` with bright and dark swapped. */
export function invertedImage(image: MatrixFrame): MatrixFrame {
  return image.map((row) => row.map((level) => MATRIX_MAX_BRIGHTNESS - level));
}

/** `image` shifted by `count` pixels, rounded; negative ones shift it the other way. */
export function shiftedImage(
  image: MatrixFrame,
  direction: ImageShift,
  count: number,
): MatrixFrame {
  const pixels = Math.round(count);
  const [columns, rows] = SHIFT_STEPS[direction];
  return image.map((row, r) =>
    row.map((_, c) => image[r - rows * pixels]?.[c - columns * pixels] ?? 0),
  );
}

/** What a matrix display shows of `display` at `nowMs`, dimmed by its `brightness` (0 to 9). */
export function litMatrixFrame(
  display: SimDisplay | null,
  brightness: number,
  nowMs: number,
): MatrixFrame {
  return matrixDisplayFrame(display, nowMs).map((row) =>
    row.map((level) => Math.round((level * brightness) / MATRIX_MAX_BRIGHTNESS)),
  );
}
