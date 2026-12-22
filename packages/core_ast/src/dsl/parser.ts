/** Parses DSL text into Blockly block states, deriving each block's `extraState`. */
import type { BlockFieldSpec, BlockSpec } from '@edulab/blocks';
import { normalizePixel } from '@edulab/blocks';
import { parsePixelFieldName, pixelFieldName } from '@edulab/platforms';
import type { DslContext } from './dsl_context.js';
import {
  BINARY_OPERATORS,
  CALL_NO_RETURN,
  CALL_RETURN,
  DEF_NO_RETURN,
  DEF_RETURN,
  EMPTY_VALUE,
  GLOBAL_DECLARE,
  IF_RETURN,
  KEYWORDS,
  LOCAL_DECLARE,
  MATRIX_IMAGE,
  NOT_PRECEDENCE,
  START_NAME,
  START_TYPE,
  UNARY_MINUS_PRECEDENCE,
} from './dsl_syntax.js';
import type { DslErrorKind } from '@edulab/protocol';
import type { DslError, DslLine, Token } from './lexer.js';
import { DslSyntaxError, lexDsl } from './lexer.js';
import { resolveMessagesDeep } from './messages.js';

/** A block as `Blockly.serialization.blocks.append` takes it; Blockly assigns the IDs. */
export interface DslBlockState {
  type: string;
  fields?: Record<string, string | number>;
  inputs?: Record<string, DslInput>;
  next?: { block: DslBlockState };
  /** Built-in Blockly blocks keep theirs as legacy mutation XML. */
  extraState?: Record<string, unknown> | string;
}

export interface DslInput {
  block?: DslBlockState;
  shadow?: DslBlockState;
}

/** A variable of the program, or one that a snippet declares with a `var` line. */
export interface DslVariable {
  name: string;
  type: string;
}

export interface DslDeclaration extends DslVariable {
  value?: DslInput;
}

/** A function's signature, as calls need it. */
export interface DslFunction {
  name: string;
  params: readonly DslVariable[];
  /** Unset for functions without a return value. */
  returnType?: string;
}

export interface DslParseOptions {
  /** The locale of the texts that the toolbox defaults fill in; English if unset. */
  locale?: string;
  /** The program's global variables, which snippets may use without declaring them. */
  variables?: readonly DslVariable[];
  /** The program's functions, which snippets may call. */
  functions?: readonly DslFunction[];
}

export interface DslParseResult {
  /** The top blocks, each with the blocks below it. */
  blocks: DslBlockState[];
  /** `var` lines outside a start block, to be declared where the blocks are added. */
  declarations: DslDeclaration[];
  /** The signatures of the text's definitions, so other snippets can call them. */
  functions: DslFunction[];
  /** All variables the text declares, those in a start block included. */
  variables: DslVariable[];
  errors: DslError[];
}

interface LineNode {
  line: DslLine;
  children: LineNode[];
}

/** An expression's block, and whether it was a literal that may stand in for a shadow. */
interface ParsedValue {
  block: DslBlockState;
  literal: boolean;
}

/** The lines nested by indentation, like Python blocks. */
function lineTree(lines: readonly DslLine[]): LineNode[] {
  const roots: LineNode[] = [];
  const open: Array<{ indent: number; children: LineNode[] }> = [
    { indent: lines[0]?.indent ?? 0, children: roots },
  ];
  let previous: LineNode | undefined;
  for (const line of lines) {
    const node: LineNode = { line, children: [] };
    let level = open[open.length - 1];
    if (previous && level && line.indent > level.indent) {
      open.push({ indent: line.indent, children: previous.children });
    } else {
      while (open.length > 1 && line.indent < (open[open.length - 1]?.indent ?? 0)) open.pop();
      level = open[open.length - 1];
      if (!level || level.indent !== line.indent) {
        throw new DslSyntaxError(
          line.lineNumber,
          1,
          'The indentation matches no line above.',
          'structure',
        );
      }
    }
    open[open.length - 1]?.children.push(node);
    previous = node;
  }
  return roots;
}

const END_OF_LINE: Token = { kind: 'end', text: '', column: 1 };

/** The tokens of one line, read from left to right. */
class TokenStream {
  private index = 0;

  constructor(readonly line: DslLine) {}

  /** The token at `offset`; past the end, the line's end token. */
  peek(offset = 0): Token {
    const tokens = this.line.tokens;
    return tokens[Math.min(this.index + offset, tokens.length - 1)] ?? END_OF_LINE;
  }

  next(): Token {
    const token = this.peek();
    if (token.kind !== 'end') this.index++;
    return token;
  }

  isSymbol(symbol: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token.kind === 'symbol' && token.text === symbol;
  }

  isWord(word: string): boolean {
    const token = this.peek();
    return token.kind === 'word' && token.text === word;
  }

  accept(symbol: string): boolean {
    if (!this.isSymbol(symbol)) return false;
    this.next();
    return true;
  }

  expect(symbol: string): void {
    if (!this.accept(symbol)) throw this.error(`Expected "${symbol}".`);
  }

  /** Expects the end of the line; a trailing `:` is allowed. */
  expectEnd(): void {
    this.accept(':');
    if (this.peek().kind !== 'end') throw this.error(`Unexpected "${this.peek().text}".`);
  }

  error(
    message: string,
    token: Token = this.peek(),
    kind: DslErrorKind = 'syntax',
  ): DslSyntaxError {
    return new DslSyntaxError(this.line.lineNumber, token.column, message, kind);
  }
}

/** A body label like `DO0:`; input names are in capitals, which tells them from `block:`. */
const isLabel = (node: LineNode) => {
  const [word, colon, end] = node.line.tokens;
  return (
    word?.kind === 'word' &&
    /^[A-Z][A-Z0-9_]*$/.test(word.text) &&
    colon?.text === ':' &&
    end?.kind === 'end'
  );
};

const literal = (block: DslBlockState): ParsedValue => ({ block, literal: true });
const computed = (block: DslBlockState): ParsedValue => ({ block, literal: false });

/** A copy of a placement's JSON default, with its texts translated as the toolbox shows them. */
function copyDefault(value: unknown, locale: string): DslInput | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const copy = resolveMessagesDeep(value, locale);
  return isDslInput(copy) ? copy : undefined;
}

function isDslInput(value: unknown): value is DslInput {
  return typeof value === 'object' && value !== null && ('block' in value || 'shadow' in value);
}

/** The parser of one DSL text. */
class DslParser {
  private readonly errors: DslError[] = [];
  private readonly declarations: DslDeclaration[] = [];
  private readonly defined: DslFunction[] = [];
  private readonly declared: DslVariable[] = [];
  private readonly functions = new Map<string, DslFunction>();
  private readonly variables = new Map<string, string>();
  private readonly locale: string;
  /** Variables used, checked at the end against all declarations and loop variables. */
  private readonly references: Array<{ name: string; line: number; column: number }> = [];
  private readonly loopVariables = new Set<string>();
  /** The function whose body is parsed, if any. */
  private currentDef: DslFunction | undefined;
  private currentParams = new Set<string>();

  constructor(
    private readonly context: DslContext,
    options: DslParseOptions,
  ) {
    for (const v of options.variables ?? []) this.variables.set(v.name, v.type);
    for (const f of options.functions ?? []) this.functions.set(f.name, f);
    this.locale = options.locale ?? 'en';
  }

  parse(text: string): DslParseResult {
    let roots: LineNode[];
    try {
      roots = lineTree(lexDsl(text));
    } catch (error) {
      if (error instanceof DslSyntaxError)
        return {
          blocks: [],
          declarations: [],
          functions: [],
          variables: [],
          errors: [error.toDslError()],
        };
      throw error;
    }
    this.collectSignatures(roots);
    const blocks: DslBlockState[] = [];
    let stack: DslBlockState[] = [];
    const endStack = () => {
      const first = this.link(stack);
      if (first) blocks.push(first);
      stack = [];
    };
    for (const node of roots) {
      const head = node.line.tokens[0];
      try {
        if (head?.kind === 'word' && head.text === START_NAME) {
          endStack();
          blocks.push(this.start(node));
        } else if (head?.kind === 'word' && head.text === 'def') {
          endStack();
          blocks.push(this.definition(node));
        } else if (head?.kind === 'word' && head.text === 'var') {
          this.declarations.push(this.declaration(node));
        } else {
          stack.push(this.statement(node));
        }
      } catch (error) {
        if (!(error instanceof DslSyntaxError)) throw error;
        this.errors.push(error.toDslError());
      }
    }
    endStack();
    this.checkReferences();
    return {
      blocks,
      declarations: this.declarations,
      functions: this.defined,
      variables: this.declared,
      errors: this.errors,
    };
  }

  /** Reads the signatures of all definitions first, so calls may come before them. */
  private collectSignatures(roots: readonly LineNode[]): void {
    for (const node of roots) {
      if (node.line.tokens[0]?.text !== 'def') continue;
      try {
        const signature = this.signature(new TokenStream(node.line));
        this.functions.set(signature.name, signature);
        this.defined.push(signature);
      } catch (error) {
        if (!(error instanceof DslSyntaxError)) throw error;
        // Reported when the definition itself is parsed.
      }
    }
  }

  private checkReferences(): void {
    for (const ref of this.references) {
      if (this.variables.has(ref.name) || this.loopVariables.has(ref.name)) continue;
      this.errors.push({
        line: ref.line,
        column: ref.column,
        kind: 'undeclared_variable',
        message: `$${ref.name} is not declared; add a line "var $${ref.name}: <type> = <value>".`,
      });
    }
  }

  /** Chains statements; the first one is returned. */
  private link(blocks: readonly DslBlockState[]): DslBlockState | undefined {
    for (let i = 0; i < blocks.length - 1; i++) {
      const block = blocks[i];
      const next = blocks[i + 1];
      if (block && next) block.next = { block: next };
    }
    return blocks[0];
  }

  private statements(nodes: readonly LineNode[]): DslBlockState | undefined {
    return this.link(nodes.map((node) => this.statement(node)));
  }

  private start(node: LineNode): DslBlockState {
    const tokens = new TokenStream(node.line);
    tokens.next();
    tokens.expectEnd();
    const declarations = node.children.filter((c) => c.line.tokens[0]?.text === 'var');
    const body = node.children.filter((c) => c.line.tokens[0]?.text !== 'var');
    const block: DslBlockState = { type: START_TYPE };
    if (declarations.length > 0) {
      const chain = this.link(declarations.map((d) => this.globalDeclare(this.declaration(d))));
      if (chain) block.inputs = { ST: { block: chain } };
      block.extraState = { declare: true };
    }
    const next = this.statements(body);
    if (next) block.next = { block: next };
    return block;
  }

  private declaration(node: LineNode): DslDeclaration {
    const tokens = new TokenStream(node.line);
    tokens.next();
    const { name, type } = this.typedVariable(tokens);
    const known = this.variables.get(name);
    if (known !== undefined && known !== type) {
      throw tokens.error(
        `$${name} is already a variable of type ${known}.`,
        undefined,
        'type_mismatch',
      );
    }
    this.variables.set(name, type);
    this.declared.push({ name, type });
    let value: DslInput | undefined;
    if (tokens.accept('=')) {
      value = this.place(GLOBAL_DECLARE, 'VALUE', this.expression(tokens));
    }
    tokens.expectEnd();
    if (node.children.length > 0) throw this.nestedError(node);
    return { name, type, ...(value && { value }) };
  }

  private globalDeclare(declaration: DslDeclaration): DslBlockState {
    return {
      type: GLOBAL_DECLARE,
      fields: { VAR: declaration.name, TYPE: declaration.type },
      ...(declaration.value && { inputs: { VALUE: declaration.value } }),
    };
  }

  /** `$name: Type`. */
  private typedVariable(tokens: TokenStream): DslVariable {
    const token = tokens.next();
    if (token.kind !== 'variable') throw tokens.error('Expected a variable like $speed.', token);
    tokens.expect(':');
    const typeToken = tokens.next();
    const type = this.context.dataTypes.find(
      (t) => t.toLowerCase() === typeToken.text.toLowerCase(),
    );
    if (!type) {
      throw tokens.error(
        `Unknown type "${typeToken.text}"; use one of ${this.context.dataTypes.join(', ')}.`,
        typeToken,
        'type_mismatch',
      );
    }
    return { name: token.text, type };
  }

  /** `def name($a: Number, …) -> Type`. */
  private signature(tokens: TokenStream): DslFunction {
    tokens.next();
    const name = tokens.next();
    if (name.kind !== 'word') throw tokens.error('Expected the function name.', name);
    tokens.expect('(');
    const params: DslVariable[] = [];
    while (!tokens.accept(')')) {
      params.push(this.typedVariable(tokens));
      if (!tokens.isSymbol(')')) tokens.expect(',');
    }
    let returnType: string | undefined;
    if (tokens.accept('->')) {
      const typeToken = tokens.next();
      returnType = this.context.dataTypes.find(
        (t) => t.toLowerCase() === typeToken.text.toLowerCase(),
      );
      if (!returnType) {
        throw tokens.error(`Unknown type "${typeToken.text}".`, typeToken, 'type_mismatch');
      }
    }
    tokens.expectEnd();
    return { name: name.text, params, ...(returnType && { returnType }) };
  }

  private definition(node: LineNode): DslBlockState {
    const signature = this.signature(new TokenStream(node.line));
    const type = signature.returnType ? DEF_RETURN : DEF_NO_RETURN;
    const block: DslBlockState = { type, fields: { NAME: signature.name } };
    if (signature.returnType && block.fields) block.fields.TYPE = signature.returnType;
    const inputs: Record<string, DslInput> = {};
    const params = this.link(
      signature.params.map((p) => ({ type: LOCAL_DECLARE, fields: { VAR: p.name, TYPE: p.type } })),
    );
    if (params) {
      inputs.ST = { block: params };
      block.extraState = { declare: true };
    }
    this.currentDef = signature;
    this.currentParams = new Set(signature.params.map((p) => p.name));
    try {
      let body = node.children;
      const last = body[body.length - 1];
      if (last?.line.tokens[0]?.text === 'return') {
        body = body.slice(0, -1);
        const tokens = new TokenStream(last.line);
        tokens.next();
        if (!signature.returnType) {
          throw tokens.error(
            'Only a function with "-> Type" returns a value.',
            undefined,
            'function_mismatch',
          );
        }
        inputs.RETURN = this.place(type, 'RETURN', this.expression(tokens));
        tokens.expectEnd();
      }
      const stack = this.statements(body);
      if (stack) inputs.STACK = { block: stack };
    } finally {
      this.currentDef = undefined;
      this.currentParams = new Set();
    }
    if (Object.keys(inputs).length > 0) block.inputs = inputs;
    return block;
  }

  private statement(node: LineNode): DslBlockState {
    const tokens = new TokenStream(node.line);
    const head = tokens.peek();
    let block: DslBlockState;
    if (head.kind === 'variable' && tokens.isSymbol('=', 1)) {
      tokens.next();
      tokens.next();
      this.reference(head, node.line);
      block = {
        type: 'variables_set',
        fields: { VAR: head.text },
        inputs: { VALUE: this.place('variables_set', 'VALUE', this.expression(tokens)) },
      };
    } else if (head.kind === 'word' && head.text === 'call') {
      block = this.call(tokens, node.line, false);
    } else if (head.kind === 'word' && head.text === 'return_if') {
      block = this.ifReturn(tokens);
    } else if (
      head.kind === 'word' &&
      (head.text === 'return' || head.text === 'var' || head.text === 'def')
    ) {
      throw tokens.error(
        head.text === 'return'
          ? '"return" may only be the last line of a function with a return value.'
          : `"${head.text}" is only allowed at the top, not inside other blocks.`,
        undefined,
        'structure',
      );
    } else {
      block = this.blockCall(tokens, node.line, 'statement');
      tokens.expectEnd();
      this.bodies(block, node);
      return block;
    }
    tokens.expectEnd();
    if (node.children.length > 0) throw this.nestedError(node);
    return block;
  }

  private nestedError(node: LineNode): DslSyntaxError {
    const child = node.children[0]?.line;
    return new DslSyntaxError(
      child?.lineNumber ?? node.line.lineNumber,
      1,
      'This line is indented, but the block above has no body.',
      'structure',
    );
  }

  private ifReturn(tokens: TokenStream): DslBlockState {
    tokens.next();
    if (!this.currentDef) {
      throw tokens.error(
        '"return_if" is only allowed inside a function.',
        undefined,
        'function_mismatch',
      );
    }
    tokens.expect('(');
    const inputs: Record<string, DslInput> = {
      CONDITION: this.place(IF_RETURN, 'CONDITION', this.expression(tokens)),
    };
    const returns = this.currentDef.returnType !== undefined;
    if (tokens.accept(',')) {
      if (!returns) {
        throw tokens.error(
          'A function without "-> Type" returns no value.',
          undefined,
          'function_mismatch',
        );
      }
      inputs.VALUE = this.place(IF_RETURN, 'VALUE', this.expression(tokens));
    }
    tokens.expect(')');
    return { type: IF_RETURN, inputs, extraState: { value: returns ? 1 : 0 } };
  }

  /** `call name(args)`, a statement or, for functions with a return value, an expression. */
  private call(tokens: TokenStream, line: DslLine, asValue: boolean): DslBlockState {
    tokens.next();
    const name = tokens.next();
    const signature = this.functions.get(name.text);
    if (!signature) {
      const known = [...this.functions.keys()];
      throw tokens.error(
        `Unknown function "${name.text}"${known.length > 0 ? `; known: ${known.join(', ')}` : ''}.`,
        name,
        'unknown_function',
      );
    }
    if (asValue && !signature.returnType) {
      throw tokens.error(
        `${signature.name} returns no value, so it can only be a statement.`,
        name,
        'function_mismatch',
      );
    }
    if (!asValue && signature.returnType) {
      throw tokens.error(
        `${signature.name} returns a value; use it inside another block.`,
        name,
        'function_mismatch',
      );
    }
    tokens.expect('(');
    const inputs: Record<string, DslInput> = {};
    let index = 0;
    while (!tokens.accept(')')) {
      const value = this.optionalExpression(tokens);
      if (value) inputs[`ARG${index}`] = { block: value.block };
      index++;
      if (!tokens.isSymbol(')')) tokens.expect(',');
    }
    if (index !== signature.params.length) {
      throw new DslSyntaxError(
        line.lineNumber,
        name.column,
        `${signature.name} takes ${signature.params.length} argument(s), not ${index}.`,
        'function_mismatch',
      );
    }
    return {
      type: asValue ? CALL_RETURN : CALL_NO_RETURN,
      extraState: {
        name: signature.name,
        args: signature.params.map((p) => ({ name: p.name, type: p.type })),
        ...(signature.returnType && { output_type: signature.returnType }),
      },
      ...(Object.keys(inputs).length > 0 && { inputs }),
    };
  }

  /** The type a DSL name stands for, if the robot ever offers it. */
  private blockType(token: Token, tokens: TokenStream): { type: string; spec: BlockSpec } {
    const type = KEYWORDS.has(token.text) ? undefined : this.context.names.typeOf(token.text);
    const spec = type ? this.context.specs.get(type) : undefined;
    if (!type || !spec || !this.context.available.has(type)) {
      throw tokens.error(
        `Unknown block "${token.text}"; use the blocks of the block list.`,
        token,
        'unknown_block',
      );
    }
    return { type, spec };
  }

  /** `name(args)` or `name`, as a statement or a value. */
  private blockCall(tokens: TokenStream, line: DslLine, use: 'statement' | 'value'): DslBlockState {
    const token = tokens.next();
    if (token.kind !== 'word') throw tokens.error('Expected a block.', token);
    const { type, spec } = this.blockType(token, tokens);
    const block: DslBlockState = { type };
    const fields: Record<string, string | number> = {};
    const inputs: Record<string, DslInput> = {};
    let given = new Set<string>();
    if (type === MATRIX_IMAGE) {
      Object.assign(fields, this.imageRows(tokens, spec));
    } else if (tokens.accept('(')) {
      given = this.args(tokens, line, spec, fields, inputs);
    }
    // A list written with its items, even none, gets none of the toolbox block's default items.
    const itemsGiven = given.has('ADD');
    // The list get block is a statement in its REMOVE mode, and a value otherwise.
    const statement =
      spec.mutator === 'list_get_mode'
        ? use === 'statement'
        : spec.previous || (!spec.output && spec.next);
    if (spec.mutator === 'list_get_mode') {
      if (use === 'statement') fields.MODE ??= 'REMOVE';
      if ((fields.MODE === 'REMOVE') !== statement) {
        throw tokens.error(
          use === 'statement'
            ? `${token.text} is a statement only with MODE: REMOVE.`
            : `${token.text} with MODE: REMOVE is a statement.`,
          token,
          'statement_value_mismatch',
        );
      }
      if (statement) block.extraState = { statement: true };
    } else if (use === 'statement' && !statement) {
      throw tokens.error(
        `${token.text} is a value; use it inside another block.`,
        token,
        'statement_value_mismatch',
      );
    } else if (use === 'value' && spec.output === undefined) {
      throw tokens.error(
        `${token.text} is a statement, not a value.`,
        token,
        'statement_value_mismatch',
      );
    }
    this.applyDefaults(type, spec, fields, inputs, tokens, token, itemsGiven);
    if (spec.mutator === 'list_items') {
      const count = Object.keys(inputs).filter((n) => /^ADD\d+$/.test(n)).length;
      block.extraState = { itemCount: Math.max(count, itemCountOf(inputs)) };
    }
    if (spec.mutator === 'divisor_input') {
      block.extraState = `<mutation divisor_input="${fields.PROPERTY === 'DIVISIBLE_BY'}"></mutation>`;
    }
    if (spec.mutator === 'list_op') {
      block.extraState = `<mutation op="${String(fields.OP ?? '')}"></mutation>`;
    }
    if (Object.keys(fields).length > 0) block.fields = fields;
    if (Object.keys(inputs).length > 0) block.inputs = inputs;
    return block;
  }

  /** The arguments after `(`: positional ones in the order of the block's parameters, then keyed. */
  private args(
    tokens: TokenStream,
    line: DslLine,
    spec: BlockSpec,
    fields: Record<string, string | number>,
    inputs: Record<string, DslInput>,
  ): Set<string> {
    const given = new Set<string>();
    const params = [
      ...spec.fields.filter((f) => f.kind === 'variable').map((f) => f.name),
      ...spec.fields.filter((f) => f.kind !== 'variable').map((f) => f.name),
      ...spec.inputs.filter((i) => i.kind === 'value').map((i) => i.name),
    ];
    let position = 0;
    while (!tokens.accept(')')) {
      let name: string;
      if (tokens.peek().kind === 'word' && tokens.isSymbol(':', 1)) {
        name = tokens.next().text;
        tokens.next();
      } else {
        const param = params[position++];
        if (!param) {
          throw tokens.error(
            `Too many arguments; ${this.paramList(spec)}.`,
            undefined,
            'unknown_parameter',
          );
        }
        name = param;
      }
      if (given.has(name)) {
        throw tokens.error(`${name} is given twice.`, undefined, 'unknown_parameter');
      }
      given.add(name);
      this.arg(tokens, line, spec, name, fields, inputs);
      if (!tokens.isSymbol(')')) tokens.expect(',');
    }
    return given;
  }

  private paramList(spec: BlockSpec): string {
    const names = [
      ...spec.fields.map((f) => f.name),
      ...spec.inputs.filter((i) => i.kind === 'value').map((i) => i.name),
    ];
    return names.length > 0 ? `it takes ${names.join(', ')}` : 'it takes none';
  }

  private arg(
    tokens: TokenStream,
    line: DslLine,
    spec: BlockSpec,
    name: string,
    fields: Record<string, string | number>,
    inputs: Record<string, DslInput>,
  ): void {
    const field = spec.fields.find((f) => f.name === name);
    if (field) {
      fields[name] = this.fieldValue(tokens, line, field);
      return;
    }
    if (spec.mutator === 'list_items' && name === 'ADD') {
      tokens.expect('[');
      let index = 0;
      while (!tokens.accept(']')) {
        const value = this.optionalExpression(tokens);
        inputs[`ADD${index}`] = value ? this.place(spec.type, `ADD${index}`, value) : {};
        index++;
        if (!tokens.isSymbol(']')) tokens.expect(',');
      }
      return;
    }
    const branchPrefix = branchPrefixOf(spec);
    const isInput =
      spec.inputs.some((i) => i.kind === 'value' && i.name === name) ||
      (branchPrefix !== undefined && new RegExp(`^${branchPrefix}\\d+$`).test(name));
    if (!isInput) {
      throw tokens.error(
        `${this.context.names.nameOf(spec.type)} has no ${name}; ${this.paramList(spec)}.`,
        undefined,
        'unknown_parameter',
      );
    }
    const value = this.optionalExpression(tokens);
    if (value) inputs[name] = this.place(spec.type, name, value);
  }

  /** A field's value: a bare word, a string, a number, a colour or a variable. */
  private fieldValue(tokens: TokenStream, line: DslLine, field: BlockFieldSpec): string | number {
    const token = tokens.next();
    const negative = token.kind === 'symbol' && token.text === '-';
    const value = negative ? tokens.next() : token;
    const text = negative ? `-${value.text}` : value.text;
    switch (field.kind) {
      case 'number':
        if (value.kind !== 'number') {
          throw tokens.error(`${field.name} takes a number.`, value, 'invalid_value');
        }
        return Number(text);
      case 'variable':
        if (value.kind !== 'variable') {
          throw tokens.error(`${field.name} takes a variable like $x.`, value, 'invalid_value');
        }
        this.reference(value, line);
        return value.text;
      case 'checkbox':
        if (/^(true|false)$/i.test(text)) return text.toUpperCase();
        throw tokens.error(`${field.name} takes TRUE or FALSE.`, value, 'invalid_value');
      case 'colour':
        if (field.options && !field.options.includes(text.toLowerCase())) {
          throw tokens.error(
            `${field.name} takes one of ${field.options.join(', ')}.`,
            value,
            'invalid_value',
          );
        }
        if (value.kind !== 'colour') {
          throw tokens.error(`${field.name} takes a colour like #ff0000.`, value, 'invalid_value');
        }
        return text.toLowerCase();
      case 'dropdown': {
        const option =
          field.options?.find((o) => o === text) ??
          field.options?.find((o) => o.toLowerCase() === text.toLowerCase()) ??
          (value.kind === 'number' ? nearestNumber(field.options ?? [], Number(text)) : undefined);
        if (option === undefined) {
          throw tokens.error(
            `${field.name} takes one of ${(field.options ?? []).join(', ')}.`,
            value,
            'invalid_value',
          );
        }
        return option;
      }
      case 'text':
        if (field.name === 'VAR') this.loopVariables.add(text);
        return text;
      default:
        if (value.kind === 'end' || value.kind === 'symbol') {
          throw tokens.error(`${field.name} needs a value.`, value, 'invalid_value');
        }
        return text;
    }
  }

  /** The pixels of `image("#...#", …)`. */
  private imageRows(tokens: TokenStream, spec: BlockSpec): Record<string, string> {
    const pixels = spec.fields.flatMap((f) =>
      f.kind === 'pixel' ? (parsePixelFieldName(f.name) ?? []) : [],
    );
    const columns = Math.max(0, ...pixels.map((p) => p.column + 1));
    const rows = Math.max(0, ...pixels.map((p) => p.row + 1));
    const shape = `${rows} strings of ${columns} pixels each, e.g. "${'#'.repeat(columns)}"`;
    tokens.expect('(');
    const fields: Record<string, string> = {};
    let row = 0;
    while (!tokens.accept(')')) {
      const token = tokens.next();
      if (token.kind !== 'string' || token.text.length !== columns || row >= rows) {
        throw tokens.error(`An image takes ${shape}.`, token, 'invalid_value');
      }
      [...token.text].forEach((c, column) => {
        const pixel = c === '.' || c === ' ' ? '' : normalizePixel(c);
        if (pixel === null) {
          throw tokens.error(
            `"${c}" is no pixel; use ".", "1" to "9" or "#".`,
            token,
            'invalid_value',
          );
        }
        fields[pixelFieldName(column, row)] = pixel;
      });
      row++;
      if (!tokens.isSymbol(')')) tokens.expect(',');
    }
    if (row !== rows) throw tokens.error(`An image takes ${shape}.`, undefined, 'invalid_value');
    return fields;
  }

  /** Fills in the defaults of the toolbox block for what the text leaves out. */
  private applyDefaults(
    type: string,
    spec: BlockSpec,
    fields: Record<string, string | number>,
    inputs: Record<string, DslInput>,
    tokens: TokenStream,
    token: Token,
    itemsGiven: boolean,
  ): void {
    const placement = this.context.placements.get(type);
    for (const field of spec.fields) {
      if (field.name in fields || field.optional) continue;
      const fallback = placement?.defaultFields?.[field.name] ?? field.defaultValue;
      if (field.kind === 'variable') {
        throw tokens.error(
          `${token.text} needs a variable, e.g. ${token.text}($x, …).`,
          token,
          'invalid_value',
        );
      }
      if (fallback !== undefined)
        fields[field.name] =
          typeof fallback === 'boolean' ? String(fallback).toUpperCase() : fallback;
    }
    for (const [name, value] of Object.entries(placement?.defaultInputs ?? {})) {
      if (name in inputs || (itemsGiven && /^ADD\d+$/.test(name))) continue;
      const input = copyDefault(value, this.locale);
      if (input) inputs[name] = input;
    }
  }

  /** The input state of a value; a literal fills the input's default shadow. */
  private place(type: string, inputName: string, value: ParsedValue): DslInput {
    const fallback = copyDefault(
      this.context.placements.get(type)?.defaultInputs?.[inputName],
      this.locale,
    );
    const shadow = fallback?.shadow;
    if (value.literal && shadow && shadow.type === value.block.type) return { shadow: value.block };
    return shadow ? { shadow, block: value.block } : { block: value.block };
  }

  /** The statement inputs of a block, filled from the indented lines below it. */
  private bodies(block: DslBlockState, node: LineNode): void {
    const spec = this.context.specs.get(block.type);
    if (!spec) return;
    const names = spec.inputs
      .filter(
        (i) => i.kind === 'statement' && !(i.name === 'ST' && spec.mutator === 'declarations'),
      )
      .map((i) => i.name);
    const branches = branchPrefixOf(spec) !== undefined;
    if (node.children.length === 0) {
      this.normalizeBranches(block, spec, new Set());
      return;
    }
    const inputs: Record<string, DslInput> = block.inputs ?? {};
    const prefix = branchPrefixOf(spec);
    const conditions = Object.keys(inputs).filter((n) => prefix && n.startsWith(prefix));
    if (!node.children.some(isLabel) && prefix && conditions.length <= 1) {
      // A single branch needs no label: its body is DO0.
      const body = this.statements(node.children);
      if (body) inputs.DO0 = { block: body };
      this.normalizeBranches(block, spec, new Set());
    } else if (!node.children.some(isLabel)) {
      if (names.length !== 1 || branches) {
        if (names.length === 0) throw this.nestedError(node);
        throw this.nestedLabelError(node, names);
      }
      const body = this.statements(node.children);
      if (body && names[0]) inputs[names[0]] = { block: body };
    } else {
      const labels = new Set<string>();
      for (const child of node.children) {
        if (!isLabel(child)) throw this.nestedLabelError(child, names);
        const label = child.line.tokens[0]?.text ?? '';
        // Either if block takes an else body; the one that fits is picked below.
        const valid =
          names.includes(label) ||
          (branches && /^DO\d+$/.test(label)) ||
          (spec.mutator === 'if_branches' && label === 'ELSE');
        if (!valid || labels.has(label)) {
          throw new DslSyntaxError(
            child.line.lineNumber,
            1,
            labels.has(label)
              ? `${label} is given twice.`
              : `Unknown body "${label}"; use ${names.join(', ')}.`,
            'structure',
          );
        }
        labels.add(label);
        const body = this.statements(child.children);
        if (body) inputs[label] = { block: body };
      }
      this.normalizeBranches(block, spec, labels);
    }
    if (Object.keys(inputs).length > 0) block.inputs = inputs;
  }

  private nestedLabelError(node: LineNode, names: readonly string[]): DslSyntaxError {
    return new DslSyntaxError(
      node.line.lineNumber,
      1,
      `Label each body of this block with a line like "${names[0] ?? 'DO0'}:".`,
      'structure',
    );
  }

  /** Counts the extra branches, and picks the if block with or without else by its bodies. */
  private normalizeBranches(
    block: DslBlockState,
    spec: BlockSpec,
    labels: ReadonlySet<string>,
  ): void {
    const prefix = branchPrefixOf(spec);
    if (!prefix) return;
    const indices = [...Object.keys(block.inputs ?? {}), ...labels].map((name) =>
      Number(new RegExp(`^(?:${prefix}|DO)(\\d+)$`).exec(name)?.[1] ?? 0),
    );
    const count = Math.max(0, ...indices);
    if (prefix === 'IF') {
      const withElse = labels.has('ELSE');
      const type = withElse ? 'robControls_ifElse' : 'robControls_if';
      if (spec.type.startsWith('robControls_if') && this.context.available.has(type))
        block.type = type;
      if (count > 0) block.extraState = { elseIfCount: count };
    } else if (count > 0) {
      block.extraState = { waitCount: count };
    }
  }

  private reference(token: Token, line: DslLine): void {
    if (this.currentParams.has(token.text)) return;
    this.references.push({ name: token.text, line: line.lineNumber, column: token.column });
  }

  /** An expression, or nothing for `_`. */
  private optionalExpression(tokens: TokenStream): ParsedValue | undefined {
    if (tokens.isWord(EMPTY_VALUE)) {
      tokens.next();
      return undefined;
    }
    return this.expression(tokens);
  }

  expression(tokens: TokenStream, minPrecedence = 0): ParsedValue {
    let left = this.unary(tokens);
    for (;;) {
      const token = tokens.peek();
      const operator = BINARY_OPERATORS.find(
        (o) => (token.kind === 'symbol' || token.kind === 'word') && o.symbol === token.text,
      );
      if (!operator || operator.precedence < minPrecedence) return left;
      tokens.next();
      const right = this.expression(
        tokens,
        operator.rightAssociative ? operator.precedence : operator.precedence + 1,
      );
      left = computed({
        type: operator.type,
        ...(operator.op && { fields: { OP: operator.op } }),
        inputs: {
          [operator.left]: this.place(operator.type, operator.left, left),
          [operator.right]: this.place(operator.type, operator.right, right),
        },
      });
    }
  }

  private unary(tokens: TokenStream): ParsedValue {
    if (tokens.isWord('not')) {
      tokens.next();
      const operand = this.expression(tokens, NOT_PRECEDENCE);
      return computed({
        type: 'logic_negate',
        inputs: { BOOL: this.place('logic_negate', 'BOOL', operand) },
      });
    }
    if (tokens.isSymbol('-')) {
      tokens.next();
      // `-5` is a negative number; `-(5)`, `-$x` and `-2 ^ 2` negate.
      if (tokens.peek().kind === 'number' && !tokens.isSymbol('^', 1)) {
        const number = tokens.next();
        return literal({ type: 'math_number', fields: { NUM: -Number(number.text) } });
      }
      const operand = this.expression(tokens, UNARY_MINUS_PRECEDENCE);
      return computed({
        type: 'math_single',
        fields: { OP: 'NEG' },
        inputs: { NUM: this.place('math_single', 'NUM', operand) },
      });
    }
    return this.primary(tokens);
  }

  private primary(tokens: TokenStream): ParsedValue {
    const token = tokens.peek();
    const line = tokens.line;
    switch (token.kind) {
      case 'number':
        tokens.next();
        return literal({ type: 'math_number', fields: { NUM: Number(token.text) } });
      case 'string':
        tokens.next();
        return literal({ type: 'text', fields: { TEXT: token.text } });
      case 'colour':
        tokens.next();
        return literal({ type: 'robColour_picker', fields: { COLOUR: token.text } });
      case 'variable':
        tokens.next();
        this.reference(token, line);
        return computed({ type: 'variables_get', fields: { VAR: token.text } });
      case 'symbol':
        if (token.text === '(') {
          tokens.next();
          const inner = this.expression(tokens);
          tokens.expect(')');
          return inner;
        }
        break;
      case 'word':
        if (token.text === 'true' || token.text === 'false') {
          tokens.next();
          return literal({ type: 'logic_boolean', fields: { BOOL: token.text.toUpperCase() } });
        }
        if (token.text === 'null') {
          tokens.next();
          return literal({ type: 'logic_null' });
        }
        if (token.text === 'call') return computed(this.call(tokens, line, true));
        return computed(this.blockCall(tokens, line, 'value'));
      default:
        break;
    }
    throw tokens.error(
      token.kind === 'end' ? 'A value is missing.' : `Unexpected "${token.text}".`,
    );
  }
}

/**
 * The numeric option closest to the value, if it is within 3%: the block list shows long numeric
 * dropdowns, like the notes' pitches, only by their range.
 */
function nearestNumber(options: readonly string[], value: number): string | undefined {
  let best: string | undefined;
  let distance = Infinity;
  for (const option of options) {
    const d = Math.abs(Number(option) - value);
    if (Number.isFinite(d) && d < distance) {
      best = option;
      distance = d;
    }
  }
  return best !== undefined && distance <= Math.abs(value) * 0.03 ? best : undefined;
}

/** The prefix of a branch block's condition inputs, `IF` or `WAIT`. */
function branchPrefixOf(spec: BlockSpec): string | undefined {
  if (spec.mutator === 'if_branches') return 'IF';
  if (spec.mutator === 'wait_branches') return 'WAIT';
  return undefined;
}

/** The item count from the highest `ADD<i>` input. */
function itemCountOf(inputs: Readonly<Record<string, DslInput>>): number {
  const indices = Object.keys(inputs).map((n) => Number(/^ADD(\d+)$/.exec(n)?.[1] ?? -1));
  return Math.max(-1, ...indices) + 1;
}

/** Parses DSL text, e.g. a snippet of the AI chat buddy or a printed program. */
export function parseDsl(
  text: string,
  context: DslContext,
  options: DslParseOptions = {},
): DslParseResult {
  return new DslParser(context, options).parse(text);
}
