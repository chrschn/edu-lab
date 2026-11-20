/** The colours of a palette by upper-case hex value, each name written by `format`. */
export function coloursByHex<Name extends string>(
  names: Readonly<Record<string, Name>>,
  format: (name: Name) => string,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(names).map(([hex, name]) => [hex.toUpperCase(), format(name)]),
  );
}
