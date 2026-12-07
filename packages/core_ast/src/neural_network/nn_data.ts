/** Test and training data of a network as CSV: one row per example, one column per neuron. */
import { parseNnNumber } from './nn_number.js';

/** Columns are separated by semicolons, as the decimal comma rules out commas, or by tabs. */
const SEPARATOR = /[;\t]/;

/**
 * The rows of `text` as cell texts, or undefined unless every row has `columns` numbers. A first
 * row that isn't all numbers is taken as a header of neuron names and skipped.
 */
export function parseNnCsv(text: string, columns: number): string[][] | undefined {
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => line.split(SEPARATOR).map((cell) => cell.trim()));
  const isNumbers = (row: string[]) => row.every((cell) => parseNnNumber(cell) !== undefined);
  const first = rows[0];
  if (first && !isNumbers(first)) rows.shift();
  if (rows.length === 0) return undefined;
  return rows.every((row) => row.length === columns && isNumbers(row)) ? rows : undefined;
}

/** `rows` as CSV with a header row of `names`; empty cells are written as 0. */
export function nnCsv(names: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const lines = [names, ...rows.map((row) => names.map((_, i) => row[i] || '0'))];
  return `${lines.map((line) => line.join(';')).join('\n')}\n`;
}
