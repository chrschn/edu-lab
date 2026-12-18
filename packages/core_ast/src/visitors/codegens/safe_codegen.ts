/** Sanitizes AST identifiers, ports, addresses and literals before emitting Python or C++. */

const ASCII_IDENT = /^[A-Za-z0-9_]+$/;
const EXTENSION_SYMBOL = /^[A-Za-z_][A-Za-z0-9_]*(?:(?:\.|::)[A-Za-z_][A-Za-z0-9_]*)*$/;
const I2C_ADDRESS = /^0x[0-9a-fA-F]{1,2}$/;

/**
 * Turns `name` into a safe ASCII identifier fragment (`[A-Za-z0-9_]+`), leaving plain ASCII
 * identifiers unchanged and encoding any other character deterministically as `_u<hex>_`.
 */
export function safeIdentifier(name: string): string {
  if (!name) return '_';
  if (ASCII_IDENT.test(name)) return name;
  let out = '';
  for (const ch of name) {
    if (ASCII_IDENT.test(ch)) {
      out += ch;
    } else {
      const cp = ch.codePointAt(0) ?? 0;
      out += `_u${cp.toString(16)}_`;
    }
  }
  return out || '_';
}

/** A timer port number (`1`, `2`, …), defaulting to `'1'` for invalid input. */
export function safeTimerPort(port: string): string {
  return /^\d+$/.test(port) ? port : '1';
}

/** A hardware pin or port token (`[A-Za-z0-9_]+`), falling back to `fallback`. */
export function safePinToken(pin: string, fallback = '0'): string {
  return ASCII_IDENT.test(pin) ? pin : fallback;
}

/** A 7-bit I2C hex address (`0x00`..`0xff`), falling back to `fallback`. */
export function safeI2cAddress(address: unknown, fallback: string): string {
  return typeof address === 'string' && I2C_ADDRESS.test(address) ? address : fallback;
}

/** An extension call symbol (`a.b`, `a::b`, or identifier), else mangled. */
export function safeExtensionSymbol(symbol: string): string {
  return EXTENSION_SYMBOL.test(symbol) ? symbol : safeIdentifier(symbol);
}

/** Emits `value` as a single- or double-quoted Python string literal with escaping. */
export function pyString(value: string, quote: "'" | '"' = "'"): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\0', '\\x00')
    .replaceAll(quote, `\\${quote}`);
  return `${quote}${escaped}${quote}`;
}

/** Emits `value` as a double-quoted C++ string literal, escaping `?` against C++11 trigraphs. */
export function cppString(value: string): string {
  return JSON.stringify(value).replaceAll('?', '\\?');
}
