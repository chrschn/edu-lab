/** Splits DSL text into indented lines of tokens. */
import type { DslErrorKind } from '@edulab/protocol';

export type TokenKind = 'word' | 'variable' | 'number' | 'string' | 'colour' | 'symbol' | 'end';

export interface Token {
  kind: TokenKind;
  /** The word, the variable name without `$`, the number's text, the string's content, … */
  text: string;
  column: number;
}

export interface DslLine {
  /** 1-based, as in the text. */
  lineNumber: number;
  indent: number;
  tokens: Token[];
}

/** A problem in DSL text, with a message for the model that wrote it. */
export interface DslError {
  line: number;
  column: number;
  kind: DslErrorKind;
  message: string;
}

export class DslSyntaxError extends Error {
  constructor(
    readonly line: number,
    readonly column: number,
    message: string,
    readonly kind: DslErrorKind = 'syntax',
  ) {
    super(message);
  }

  toDslError(): DslError {
    return { line: this.line, column: this.column, kind: this.kind, message: this.message };
  }
}

const SYMBOLS = [
  '->',
  '==',
  '!=',
  '<=',
  '>=',
  '(',
  ')',
  '[',
  ']',
  ',',
  ':',
  '=',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
];

/** Tokenizes one line, from `start` (the first column after the indentation). */
function tokenize(text: string, lineNumber: number, start: number): Token[] {
  const tokens: Token[] = [];
  let i = start;
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    const column = i + 1;
    const rest = text.slice(i);
    const colour = /^#[0-9a-fA-F]{6}(?![\w])/.exec(rest);
    if (colour) {
      tokens.push({ kind: 'colour', text: colour[0].toLowerCase(), column });
      i += colour[0].length;
      continue;
    }
    // Anything else after `#` is a comment, e.g. a block's label.
    if (c === '#') break;
    const word = /^\$?[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (word) {
      const variable = word[0].startsWith('$');
      tokens.push({
        kind: variable ? 'variable' : 'word',
        text: variable ? word[0].slice(1) : word[0],
        column,
      });
      i += word[0].length;
      continue;
    }
    const number = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(rest);
    if (number) {
      tokens.push({ kind: 'number', text: number[0], column });
      i += number[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      const end = stringEnd(text, i, c);
      if (end < 0) throw new DslSyntaxError(lineNumber, column, 'The text has no closing quote.');
      tokens.push({ kind: 'string', text: unescape(text.slice(i + 1, end)), column });
      i = end + 1;
      continue;
    }
    const symbol = SYMBOLS.find((s) => rest.startsWith(s));
    if (!symbol) throw new DslSyntaxError(lineNumber, column, `Unexpected character "${c}".`);
    tokens.push({ kind: 'symbol', text: symbol, column });
    i += symbol.length;
  }
  tokens.push({ kind: 'end', text: '', column: text.length + 1 });
  return tokens;
}

/** The index of the quote that closes the string starting at `start`, or -1. */
function stringEnd(text: string, start: number, quote: string): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text.charAt(i) === '\\') i++;
    else if (text.charAt(i) === quote) return i;
  }
  return -1;
}

function unescape(text: string): string {
  return text.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
}

/**
 * The lines of a DSL text with their tokens. A `#<n>` reference at the start of a line counts as
 * indentation, so a printed program parses with the same structure; blank and comment lines drop.
 */
export function lexDsl(text: string): DslLine[] {
  const lines: DslLine[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const lineNumber = index + 1;
    const line = raw
      .replace(/^#\d+(?= |$)/, (ref) => ' '.repeat(ref.length))
      .replace(/\t/g, '    ');
    const indent = line.length - line.trimStart().length;
    const tokens = tokenize(line, lineNumber, indent);
    const [label, colon, first] = tokens;
    if (
      label?.kind === 'word' &&
      /^[A-Z][A-Z0-9_]*$/.test(label.text) &&
      colon?.text === ':' &&
      first &&
      first.kind !== 'end'
    ) {
      // A body label with its first statement on the same line, as in "DO0: motorDiff_stop".
      lines.push({
        lineNumber,
        indent,
        tokens: [label, colon, { ...first, kind: 'end', text: '' }],
      });
      lines.push({ lineNumber, indent: first.column - 1, tokens: tokens.slice(2) });
    } else if (tokens.length > 1) {
      lines.push({ lineNumber, indent, tokens });
    }
  });
  return lines;
}
