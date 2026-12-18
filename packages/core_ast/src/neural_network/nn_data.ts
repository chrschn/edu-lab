/** Test and training data of a network as CSV: one row per example, one column per neuron. */
import { parseNnNumber } from './nn_number.js';

/** Columns are separated by semicolons, as the decimal comma rules out commas, or by tabs. */
const SEPARATOR = /[;\t]/;

/** Upper bound on rows accepted from an imported neural-network CSV. */
export const MAX_NN_CSV_ROWS = 10_000;

/**
 * The rows of `text` as cell texts, or undefined unless every row has `columns` numbers. A first
 * row that isn't all numbers is taken as a header of neuron names and skipped.
 */
export function parseNnCsv(text: string, columns: number): string[][] | undefined {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0 || lines.length > MAX_NN_CSV_ROWS + 1) return undefined;
  const rows = lines.map((line) => line.split(SEPARATOR).map((cell) => cell.trim()));
  const isNumbers = (row: string[]) => row.every((cell) => parseNnNumber(cell) !== undefined);
  const first = rows[0];
  if (first && !isNumbers(first)) rows.shift();
  if (rows.length === 0 || rows.length > MAX_NN_CSV_ROWS) return undefined;
  return rows.every((row) => row.length === columns && isNumbers(row)) ? rows : undefined;
}

const PLAIN_NUMBER = /^-?\d+(?:[.,]\d+)?$/;
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Escapes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tab, CR) and CSV special characters. */
function csvCell(raw: string): string {
  // Plain numbers (including decimal commas like `-1,5`) cannot trigger formulas and stay unquoted.
  if (PLAIN_NUMBER.test(raw)) return raw;
  const formula = FORMULA_PREFIX.test(raw);
  const safe = formula ? `'${raw}` : raw;
  return formula || /[;,"\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** `rows` as CSV with a header row of `names`; empty cells are written as 0. */
export function nnCsv(names: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const lines = [names, ...rows.map((row) => names.map((_, i) => row[i] || '0'))];
  return `${lines.map((line) => line.map(csvCell).join(';')).join('\n')}\n`;
}
