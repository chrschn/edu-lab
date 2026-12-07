const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Parses a decimal number; a comma may be the decimal separator. */
function parseDecimal(text: string): number | undefined {
  // With a point, commas group thousands; without one, a comma is the decimal separator.
  const normalized = text.includes('.') ? text.replaceAll(',', '') : text.replace(',', '.');
  return DECIMAL.test(normalized) ? Number(normalized) : undefined;
}

/**
 * The value of a weight or bias as the user typed it, or undefined if it isn't a number.
 *
 * Accepts `1.5`, `1,5`, fractions such as `-1/15`, and `/x` or `:x` for `1 / x`; a leading `*`
 * is ignored. Empty input is 0.
 */
export function parseNnNumber(input: string): number | undefined {
  let text = input.trim().replaceAll(' ', '');
  if (text === '') return 0;
  const operator = text[0];
  if (operator === '*' || operator === '/' || operator === ':') text = text.slice(1);
  const reciprocal = operator === '/' || operator === ':';

  let value: number | undefined;
  const parts = text.split('/');
  if (parts.length === 2 && !reciprocal) {
    const [numerator, denominator] = parts.map(parseDecimal);
    if (numerator === undefined || denominator === undefined) return undefined;
    value = numerator / denominator;
  } else if (parts.length === 1) {
    const number = parseDecimal(text);
    value = number === undefined ? undefined : reciprocal ? 1 / number : number;
  }
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

/**
 * `input` changed by `step` in the notation it was typed in, or undefined if it isn't a number.
 *
 * The number after an operator and the numerator of a fraction step: `/2` becomes `/3`, `1/3`
 * becomes `4/3`. Where that gives no number (`/1` down to `/0`), the value steps instead.
 * @param format writes a plain number, e.g. with the user's decimal separator.
 */
export function steppedNnText(
  input: string,
  step: number,
  format: (value: number) => string,
): string | undefined {
  const text = input.trim().replaceAll(' ', '');
  const value = parseNnNumber(text);
  if (value === undefined) return undefined;
  const operator = text[0];
  const parts = text.split('/');
  let stepped: string | undefined;
  if (operator === '*' || operator === '/' || operator === ':') {
    const number = parseDecimal(text.slice(1));
    if (number !== undefined) stepped = operator + format(number + step);
  } else if (parts.length === 2) {
    const [numerator, denominator] = parts.map(parseDecimal);
    if (numerator !== undefined && denominator !== undefined) {
      stepped = `${format(numerator + step * denominator)}/${parts[1]}`;
    }
  }
  return stepped !== undefined && parseNnNumber(stepped) !== undefined
    ? stepped
    : format(value + step);
}
