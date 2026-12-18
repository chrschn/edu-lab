/** Prints Blockly programs in the DSL, the text form the AI chat buddy reads and writes. */
import type { BlockFieldSpec, BlockSpec } from '@edulab/blocks';
import { parsePixelFieldName, pixelFieldName } from '@edulab/platforms';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../parser/block_state.js';
import {
  clampCount,
  getInputBlock,
  isBlockDisabled,
  MAX_BLOCK_ITEMS,
  MAX_TREE_DEPTH,
} from '../parser/block_state.js';
import type { DslContext } from './dsl_context.js';
import {
  ATOM_PRECEDENCE,
  BARE_WORD,
  binaryOperatorOf,
  CALL_NO_RETURN,
  CALL_RETURN,
  DEF_NO_RETURN,
  DEF_RETURN,
  EMPTY_VALUE,
  GLOBAL_DECLARE,
  IF_RETURN,
  LOCAL_DECLARE,
  MATRIX_IMAGE,
  NOT_PRECEDENCE,
  START_NAME,
  START_TYPE,
  UNARY_MINUS_PRECEDENCE,
} from './dsl_syntax.js';

/** A program in the DSL, with the Blockly block ID of each `#<n>` reference. */
export interface DslProgramText {
  text: string;
  refs: ReadonlyMap<number, string>;
}

const INDENT = '  ';
/** The line of an empty body, a comment the parser drops. */
const EMPTY_BODY = '# empty';

/** The prefix of the indexed value inputs that each mutator adds. */
const MUTATOR_INPUT_PREFIXES: Readonly<Record<string, string>> = {
  list_items: 'ADD',
  if_branches: 'IF',
  wait_branches: 'WAIT',
  call: 'ARG',
};

interface Line {
  ref?: number;
  depth: number;
  text: string;
}

interface Printed {
  text: string;
  precedence: number;
}

const atom = (text: string): Printed => ({ text, precedence: ATOM_PRECEDENCE });

/** The value of a field as the DSL writes it. */
function fieldText(value: unknown, field: BlockFieldSpec | undefined): string {
  const raw = scalarText(value);
  switch (field?.kind) {
    case 'text':
      return JSON.stringify(raw);
    case 'number':
      return Number.isFinite(Number(raw)) && raw.trim() !== ''
        ? String(Number(raw))
        : JSON.stringify(raw);
    case 'colour':
      return raw.toLowerCase();
    case 'variable':
      return `$${inlineToken(raw)}`;
    default: {
      // Legacy programs may write an option in another case, which the editor's field corrects.
      const option =
        field?.kind === 'dropdown'
          ? (field.options?.find((o) => o.toLowerCase() === raw.toLowerCase()) ?? raw)
          : raw;
      return BARE_WORD.test(option) || /^\d+$/.test(option) ? option : JSON.stringify(option);
    }
  }
}

/** The number of blocks in a block's tree, with its inputs and following blocks. */
function countBlocks(block: BlocklyBlockState | undefined, depth = 0): number {
  if (!block || depth > MAX_TREE_DEPTH) return 0;
  let count = 0;
  let current: BlocklyBlockState | undefined = block;
  while (current) {
    count++;
    for (const input of Object.values(current.inputs ?? {})) {
      count += countBlocks(input.block, depth + 1);
    }
    current = current.next?.block;
  }
  return count;
}

/** The index-suffixed input names with the prefix, e.g. `ADD0`, `ADD1`, in index order. */
function indexedInputs(block: BlocklyBlockState, prefix: string): string[] {
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  return Object.keys(block.inputs ?? {})
    .map((name) => ({ name, index: Number(pattern.exec(name)?.[1] ?? -1) }))
    .filter(({ index }) => index >= 0)
    .sort((a, b) => a.index - b.index)
    .map(({ name }) => name);
}

class DslPrinter {
  private readonly lines: Line[] = [];
  private readonly refs = new Map<number, string>();
  disabled = 0;

  constructor(private readonly context: DslContext) {}

  private spec(type: string): BlockSpec | undefined {
    return this.context.specs.get(type);
  }

  private name(type: string): string {
    return this.context.names.nameOf(type);
  }

  private line(depth: number, text: string, block?: BlocklyBlockState): void {
    if (!block) {
      this.lines.push({ depth, text });
      return;
    }
    const ref = this.refs.size + 1;
    this.refs.set(ref, block.id);
    this.lines.push({ ref, depth, text });
  }

  /** Prints the blocks from `first` on; disabled blocks are only counted. */
  chain(first: BlocklyBlockState | undefined, depth: number): void {
    if (depth > MAX_TREE_DEPTH) return;
    for (let block = first; block; block = block.next?.block) {
      if (isBlockDisabled(block)) {
        this.disabled += countBlocks({ ...block, next: undefined }, depth);
        continue;
      }
      this.statement(block, depth);
    }
  }

  /** Prints a top block with the blocks below it. */
  topBlock(block: BlocklyBlockState): void {
    if (block.type === START_TYPE) {
      this.line(0, START_NAME, block);
      this.chain(getInputBlock(block, 'ST'), 1);
      this.chain(block.next?.block, 1);
    } else if (block.type === DEF_NO_RETURN || block.type === DEF_RETURN) {
      this.definition(block);
    } else {
      this.chain(block, 0);
    }
  }

  private definition(block: BlocklyBlockState): void {
    const params: string[] = [];
    for (let p = getInputBlock(block, 'ST'); p; p = p.next?.block) {
      if (p.type === LOCAL_DECLARE) {
        params.push(`$${inlineToken(fieldRaw(p, 'VAR'))}: ${inlineToken(fieldRaw(p, 'TYPE'))}`);
      }
    }
    const result = block.type === DEF_RETURN ? ` -> ${inlineToken(fieldRaw(block, 'TYPE'))}` : '';
    this.line(
      0,
      `def ${inlineToken(fieldRaw(block, 'NAME'))}(${params.join(', ')})${result}:`,
      block,
    );
    this.chain(getInputBlock(block, 'STACK'), 1);
    const returned = getInputBlock(block, 'RETURN');
    if (returned) this.line(1, `return ${this.expr(returned, 0)}`);
  }

  private statement(block: BlocklyBlockState, depth: number): void {
    switch (block.type) {
      case GLOBAL_DECLARE: {
        const value = getInputBlock(block, 'VALUE');
        const init = value ? ` = ${this.expr(value, 0)}` : '';
        this.line(
          depth,
          `var $${inlineToken(fieldRaw(block, 'VAR'))}: ${inlineToken(fieldRaw(block, 'TYPE'))}${init}`,
          block,
        );
        return;
      }
      case 'variables_set': {
        const value = getInputBlock(block, 'VALUE');
        if (value) {
          this.line(
            depth,
            `$${inlineToken(fieldRaw(block, 'VAR'))} = ${this.expr(value, 0)}`,
            block,
          );
          return;
        }
        break;
      }
      case CALL_NO_RETURN:
        this.line(depth, this.call(block), block);
        return;
      case IF_RETURN: {
        const value = getInputBlock(block, 'VALUE');
        const args = [this.expr(getInputBlock(block, 'CONDITION'), 0)];
        if (value) args.push(this.expr(value, 0));
        this.line(depth, `return_if(${args.join(', ')})`, block);
        return;
      }
    }
    // A block with bodies ends with ":", as in the block list.
    const bodied = this.statementInputs(block, this.spec(block.type)).length > 0;
    this.line(depth, `${this.blockCall(block)}${bodied ? ':' : ''}`, block);
    this.bodies(block, depth);
  }

  /** The blocks of a body, or a comment line that says it is empty. */
  private body(first: BlocklyBlockState | undefined, depth: number): void {
    const lines = this.lines.length;
    this.chain(first, depth);
    if (this.lines.length === lines) this.line(depth, EMPTY_BODY);
  }

  /** The statement inputs of a block, in their order on the block. */
  private statementInputs(block: BlocklyBlockState, spec: BlockSpec | undefined): string[] {
    if (!spec) {
      // Without a spec, an input holding a statement block is a statement input.
      return Object.keys(block.inputs ?? {}).filter((name) => {
        const child = getInputBlock(block, name);
        return child !== undefined && this.spec(child.type)?.previous === true;
      });
    }
    const names: string[] = [];
    for (const input of spec.inputs) {
      if (input.kind !== 'statement' || (input.name === 'ST' && spec.mutator === 'declarations')) {
        continue;
      }
      names.push(input.name);
      // The extra branches follow the first one, before the else branch.
      if (input.name === 'DO0') {
        names.push(...indexedInputs(block, 'DO').filter((n) => n !== 'DO0'));
      }
    }
    return names;
  }

  private bodies(block: BlocklyBlockState, depth: number): void {
    const spec = this.spec(block.type);
    const names = this.statementInputs(block, spec);
    const branches = spec?.mutator === 'if_branches' || spec?.mutator === 'wait_branches';
    if (names.length === 1 && !branches) {
      this.body(getInputBlock(block, names[0] ?? ''), depth + 1);
      return;
    }
    for (const name of names) {
      this.line(depth + 1, `${name}:`);
      this.body(getInputBlock(block, name), depth + 2);
    }
  }

  private call(block: BlocklyBlockState, exprDepth = 0): string {
    const name =
      typeof block.extraState?.name === 'string' ? inlineToken(block.extraState.name) : '';
    const args = indexedInputs(block, 'ARG').map((input) =>
      this.expr(getInputBlock(block, input), 0, exprDepth + 1),
    );
    return `call ${name}(${args.join(', ')})`;
  }

  /** `name(args)` of a block, or its name alone if it has none. */
  private blockCall(block: BlocklyBlockState, exprDepth = 0): string {
    const spec = this.spec(block.type);
    const fields = block.fields ?? {};
    const specFields = spec?.fields ?? [];
    const variables = specFields.filter((f) => f.kind === 'variable' && f.name in fields);
    const keyed: string[] = [];
    for (const field of specFields) {
      if (field.kind !== 'variable' && field.name in fields) {
        keyed.push(`${field.name}: ${fieldText(fields[field.name], field)}`);
      }
    }
    // Blockly drops the fields a block doesn't have, e.g. those left over from legacy programs.
    if (!spec) {
      for (const [name, value] of Object.entries(fields)) {
        keyed.push(`${name}: ${fieldText(value, undefined)}`);
      }
    }
    const values = this.valueArgs(block, spec, exprDepth);
    const positional = variables.map((f) => fieldText(fields[f.name], f));
    // A variable and a single value read as `math_change($x, 1)`.
    if (variables.length === 1 && keyed.length + values.length === 1 && values.length === 1) {
      positional.push(values[0]?.text ?? '');
    } else {
      keyed.push(...values.map((v) => `${v.name}: ${v.text}`));
    }
    const args = [...positional, ...keyed];
    const name = this.name(block.type);
    return args.length > 0 ? `${name}(${args.join(', ')})` : name;
  }

  /** The connected value inputs of a block, with the item lists of list blocks. */
  private valueArgs(
    block: BlocklyBlockState,
    spec: BlockSpec | undefined,
    exprDepth = 0,
  ): Array<{ name: string; text: string }> {
    if (spec?.mutator === 'list_items') {
      const inputs = indexedInputs(block, 'ADD');
      const count = clampCount(block.extraState?.itemCount ?? inputs.length, MAX_BLOCK_ITEMS);
      const items = Array.from({ length: count }, (_, i) =>
        this.expr(getInputBlock(block, `ADD${i}`), 0, exprDepth + 1),
      );
      const others = this.connectedValues(block, spec, exprDepth).filter(
        (v) => !/^ADD\d+$/.test(v.name),
      );
      return [...others, { name: 'ADD', text: `[${items.join(', ')}]` }];
    }
    return this.connectedValues(block, spec, exprDepth);
  }

  private connectedValues(
    block: BlocklyBlockState,
    spec: BlockSpec | undefined,
    exprDepth = 0,
  ): Array<{ name: string; text: string }> {
    const statements = new Set(this.statementInputs(block, spec));
    const declared = spec?.inputs.filter((i) => i.kind === 'value').map((i) => i.name) ?? [];
    const prefix = MUTATOR_INPUT_PREFIXES[spec?.mutator ?? ''];
    // Without a spec, all inputs count; with one, only the inputs its mutator adds.
    const extra = Object.keys(block.inputs ?? {}).filter(
      (n) =>
        !declared.includes(n) &&
        !statements.has(n) &&
        n !== 'ST' &&
        (!spec || (prefix !== undefined && new RegExp(`^${prefix}\\d+$`).test(n))),
    );
    const names = [...declared, ...extra];
    return names.flatMap((name) => {
      const child = getInputBlock(block, name);
      return child ? [{ name, text: this.expr(child, 0, exprDepth + 1) }] : [];
    });
  }

  /** A value block as an expression; `minPrecedence` decides whether it needs parentheses. */
  expr(block: BlocklyBlockState | undefined, minPrecedence: number, exprDepth = 0): string {
    if (!block || exprDepth > MAX_TREE_DEPTH) return EMPTY_VALUE;
    const printed = this.exprOf(block, exprDepth);
    return printed.precedence < minPrecedence ? `(${printed.text})` : printed.text;
  }

  private exprOf(block: BlocklyBlockState, exprDepth: number): Printed {
    const fields = block.fields ?? {};
    switch (block.type) {
      case 'math_number': {
        const text = fieldText(fields.NUM, { name: 'NUM', kind: 'number' });
        return {
          text,
          precedence: text.startsWith('-') ? UNARY_MINUS_PRECEDENCE : ATOM_PRECEDENCE,
        };
      }
      case 'text':
        return atom(JSON.stringify(scalarText(fields.TEXT)));
      case 'logic_boolean':
        return atom(fields.BOOL === 'FALSE' ? 'false' : 'true');
      case 'logic_null':
        return atom('null');
      case 'robColour_picker':
        return atom(scalarText(fields.COLOUR).toLowerCase());
      case 'variables_get':
        return atom(`$${inlineToken(fieldRaw(block, 'VAR'))}`);
      case CALL_RETURN:
        return atom(this.call(block, exprDepth));
      case MATRIX_IMAGE:
        return atom(this.image(block));
      case 'logic_negate':
        return {
          text: `not ${this.expr(getInputBlock(block, 'BOOL'), NOT_PRECEDENCE, exprDepth + 1)}`,
          precedence: NOT_PRECEDENCE,
        };
      case 'math_single':
        if (fields.OP === 'NEG') {
          const operand = getInputBlock(block, 'NUM');
          // `-5` is the number itself, so the negation of a number keeps its parentheses.
          const text =
            operand?.type === 'math_number'
              ? `(${this.expr(operand, 0, exprDepth + 1)})`
              : this.expr(operand, UNARY_MINUS_PRECEDENCE, exprDepth + 1);
          return { text: `-${text}`, precedence: UNARY_MINUS_PRECEDENCE };
        }
        break;
    }
    const operator = binaryOperatorOf(block.type, fields.OP);
    if (operator) {
      const { precedence, rightAssociative } = operator;
      const left = this.expr(
        getInputBlock(block, operator.left),
        rightAssociative ? precedence + 1 : precedence,
        exprDepth + 1,
      );
      const right = this.expr(
        getInputBlock(block, operator.right),
        rightAssociative ? precedence : precedence + 1,
        exprDepth + 1,
      );
      return { text: `${left} ${operator.symbol} ${right}`, precedence };
    }
    return atom(this.blockCall(block, exprDepth));
  }

  /** `image("#...#", …)`: one string per row, `.` for an off pixel, `1` to `8` and `#` for on. */
  private image(block: BlocklyBlockState): string {
    let columns = 0;
    let rows = 0;
    for (const name of Object.keys(block.fields ?? {})) {
      const position = parsePixelFieldName(name);
      if (!position) continue;
      columns = Math.max(columns, position.column + 1);
      rows = Math.max(rows, position.row + 1);
    }
    const lines = Array.from({ length: rows }, (_, row) =>
      Array.from({ length: columns }, (_, column) => {
        const pixel = scalarText(block.fields?.[pixelFieldName(column, row)]);
        return pixel === '' ? '.' : pixel;
      }).join(''),
    );
    return `${this.name(MATRIX_IMAGE)}(${lines.map((l) => JSON.stringify(l)).join(', ')})`;
  }

  /** The lines with their references in a column of their own. */
  render(): string {
    const width = this.refs.size > 0 ? `#${this.refs.size}`.length + 1 : 0;
    return this.lines
      .map(({ ref, depth, text }) => {
        const prefix = (ref === undefined ? '' : `#${ref}`).padEnd(width);
        return `${prefix}${INDENT.repeat(depth)}${text}`;
      })
      .join('\n');
  }

  result(extra: string[] = []): DslProgramText {
    const text = [this.render(), ...extra].filter((t) => t !== '').join('\n');
    return { text, refs: this.refs };
  }
}

/** A field value as text; legacy variable fields hold an object with the name. */
function scalarText(value: unknown, depth = 0): string {
  if (depth > 8) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object' && value !== null && 'name' in value) {
    return scalarText(value.name, depth + 1);
  }
  return '';
}

function inlineToken(value: string): string {
  return value.replace(/[\r\n]+/g, ' ');
}

function fieldRaw(block: BlocklyBlockState, name: string): string {
  return scalarText(block.fields?.[name]);
}

const isProgramTop = (type: string) =>
  type === START_TYPE || type === DEF_NO_RETURN || type === DEF_RETURN;

/**
 * The program of a workspace in the DSL: the start block and the function definitions with the
 * blocks connected to them. Loose and disabled blocks are only counted, in a comment at the end.
 */
export function printDslProgram(
  workspace: BlocklyWorkspaceState,
  context: DslContext,
): DslProgramText {
  const printer = new DslPrinter(context);
  const tops = workspace.blocks.blocks;
  let loose = 0;
  // The start block first, then the functions in their order on the workspace.
  const ordered = [
    ...tops.filter((b) => b.type === START_TYPE),
    ...tops.filter((b) => b.type !== START_TYPE),
  ];
  for (const block of ordered) {
    if (!isProgramTop(block.type)) {
      loose += countBlocks(block);
    } else if (isBlockDisabled(block)) {
      printer.disabled += countBlocks(block);
    } else {
      printer.topBlock(block);
    }
  }
  const notes = [
    loose > 0 ? `${loose} not connected` : '',
    printer.disabled > 0 ? `${printer.disabled} disabled` : '',
  ].filter((n) => n !== '');
  return printer.result(notes.length > 0 ? [`# Not shown: blocks ${notes.join(', ')}`] : []);
}

/** Stacks of blocks in the DSL, e.g. a snippet: each top block with the blocks below it. */
export function printDslBlocks(
  blocks: readonly BlocklyBlockState[],
  context: DslContext,
): DslProgramText {
  const printer = new DslPrinter(context);
  for (const block of blocks) printer.topBlock(block);
  return printer.result();
}
