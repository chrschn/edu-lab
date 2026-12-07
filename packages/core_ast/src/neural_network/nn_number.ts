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
