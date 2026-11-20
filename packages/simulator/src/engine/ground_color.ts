/** Color sensor readings of the floor: recognized colors and reflected light. */
import { paletteColourNames } from '@edulab/platforms';

/** Red, green, and blue, each 0..255. */
export type Rgb = readonly [number, number, number];

/** Average floor color within `radius` cm of (`x`, `y`), or `undefined` where it is unknown. */
export type GroundRgbSampler = (x: number, y: number, radius: number) => Rgb | undefined;

/** Colors a color sensor tells apart. */
export type SensedColor =
  | 'BLACK'
  | 'RED'
  | 'YELLOW'
  | 'BROWN'
  | 'WHITE'
  | 'GREEN'
  | 'BLUE'
  | 'NONE';

/** Hex value of each sensed color for robots whose palette has no matching color. */
const SENSED_COLOR_HEX: Readonly<Record<SensedColor, string>> = {
  BLACK: '#000000',
  RED: '#fa010c',
  YELLOW: '#f7f700',
  BROWN: '#532115',
  WHITE: '#ffffff',
  GREEN: '#00852a',
  BLUE: '#1e5aa8',
  NONE: '#585858',
};

/** Hue in degrees (0..360), saturation and value in percent (0..100), each rounded down. */
export function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = (g - b) / d;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.floor(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : Math.floor((d / max) * 100);
  return [h, s, Math.floor((max / 255) * 100)];
}

/** The color a color sensor recognizes in `rgb`. */
export function senseColor(rgb: Rgb): SensedColor {
  const [h, s, v] = rgbToHsv(rgb);
  if (v <= 10) return 'BLACK';
  if ((h < 10 || h > 350) && s > 90 && v > 50) return 'RED';
  if (h > 40 && h < 70 && s > 90 && v > 50) return 'YELLOW';
  if (h < 50 && s > 50 && s < 100 && v < 50) return 'BROWN';
  if (s < 10 && v > 90) return 'WHITE';
  if (h > 70 && h < 160 && s > 80) return 'GREEN';
  if (h > 200 && h < 250 && s > 90 && v > 50) return 'BLUE';
  return 'NONE';
}

/** Parses `#rrggbb` (or `#rgb`); `undefined` for anything else. */
export function hexToRgb(hex: string): Rgb | undefined {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return undefined;
  const digits = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const n = parseInt(digits, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** The robot's palette colour that is sensed as `color`, or `undefined`. */
export function paletteColor(color: SensedColor, palette: readonly string[]): string | undefined {
  const names = paletteColourNames(palette);
  // Palettes without names: the colour that looks like `color` to the simulated sensor.
  return palette.find((hex) =>
    names ? names[hex.toLowerCase()] === color : guessedColorName(hex) === color,
  );
}

/** Names of the colours of the robot's colour palette. */
export function paletteColorNames(palette: readonly string[]): Record<string, string> {
  const names = paletteColourNames(palette);
  const result: Record<string, string> = {};
  for (const hex of palette) {
    const name = names ? names[hex.toLowerCase()] : guessedColorName(hex);
    // A guessed NONE only means the colour looks like none of the sensed ones.
    if (name && (names || name !== 'NONE')) result[hex.toLowerCase()] = name;
  }
  return result;
}

function guessedColorName(hex: string): SensedColor | undefined {
  const rgb = hexToRgb(hex);
  return rgb && senseColor(rgb);
}

/** The value a program compares color readings with. */
export function sensedColorValue(color: SensedColor, palette: readonly string[]): string {
  // The color of the robot's palette, or the default value if the palette has none.
  return paletteColor(color, palette) ?? SENSED_COLOR_HEX[color];
}

/** Reflected light in percent: the mean of the color channels. */
export function lightPercent([r, g, b]: Rgb): number {
  return (r + g + b) / 3 / 2.55;
}
