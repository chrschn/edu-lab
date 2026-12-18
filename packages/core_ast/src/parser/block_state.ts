import type { NepoDataType, NepoExpr, NepoSourceMeta, NepoStmt } from '../ast/nodes.js';

/** The type of field `F` of the expression node of kind `K`. */
export type ExprField<
  K extends NepoExpr['kind'],
  F extends keyof Extract<NepoExpr, { kind: K }>,
> = Extract<NepoExpr, { kind: K }>[F];

/** The type of field `F` of the statement node of kind `K`. */
export type StmtField<
  K extends NepoStmt['kind'],
  F extends keyof Extract<NepoStmt, { kind: K }>,
> = Extract<NepoStmt, { kind: K }>[F];

/** Serialized Blockly block (`Blockly.serialization.blocks.State`). */
export interface BlocklyBlockState {
  type: string;
  id: string;
  x?: number;
  y?: number;
  enabled?: boolean;
  disabledReasons?: string[];
  collapsed?: boolean;
  inline?: boolean;
  data?: string;
  extraState?: Record<string, unknown>;
  icons?: {
    comment?: {
      text: string;
      pinned?: boolean;
      height?: number;
      width?: number;
    };
  };
  fields?: Record<string, unknown>;
  inputs?: Record<
    string,
    {
      block?: BlocklyBlockState;
      shadow?: BlocklyBlockState;
    }
  >;
  next?: {
    block?: BlocklyBlockState;
  };
}

/** Serialized Blockly workspace (`Blockly.serialization.workspaces.State`). */
export interface BlocklyWorkspaceState {
  blocks: {
    languageVersion: number;
    blocks: BlocklyBlockState[];
  };
  variables?: Array<{
    name: string;
    id: string;
    type?: string;
  }>;
  edulabMeta?: {
    robot?: string;
    xmlVersion?: string;
    description?: string;
    tags?: string;
  };
}

/** Reasons the lab ignores: the validator reports a break or continue outside a loop instead. */
const IGNORED_DISABLED_REASONS: ReadonlySet<string> = new Set(['CONTROL_FLOW_NOT_IN_LOOP']);

/** Whether the block is disabled, so the program runs without it. */
export function isBlockDisabled(block: BlocklyBlockState): boolean {
  return (
    block.enabled === false ||
    (block.disabledReasons ?? []).some((reason) => !IGNORED_DISABLED_REASONS.has(reason))
  );
}

export function extractMeta(block: BlocklyBlockState): NepoSourceMeta {
  return {
    blockId: block.id,
    blockType: block.type,
    disabled: isBlockDisabled(block),
    collapsed: block.collapsed,
    inline: block.inline,
    comment: block.icons?.comment?.text,
    position:
      block.x !== undefined && block.y !== undefined ? { x: block.x, y: block.y } : undefined,
  };
}

export function getInputBlock(
  block: BlocklyBlockState,
  inputName: string,
): BlocklyBlockState | undefined {
  const input = block.inputs?.[inputName];
  return input?.block ?? input?.shadow;
}

export function getFieldString(block: BlocklyBlockState, fieldName: string, fallback = ''): string {
  const val = block.fields?.[fieldName];
  if (val === undefined || val === null) {
    return fallback;
  }
  if (typeof val === 'object' && 'name' in val) {
    return String((val as { name: unknown }).name);
  }
  return isScalar(val) ? String(val) : fallback;
}

/** Reads a closed-set field against `allowed`, returning `fallback` for unknown values. */
export function getEnumField<T extends string>(
  block: BlocklyBlockState,
  fieldName: string,
  allowed: readonly T[],
  fallback: T,
  upper = false,
): T {
  const raw = getFieldString(block, fieldName, fallback);
  const candidate = upper ? raw.toUpperCase() : raw;
  return (allowed as readonly string[]).includes(candidate) ? (candidate as T) : fallback;
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** Upper bound on dynamic items in list/text-join blocks. */
export const MAX_BLOCK_ITEMS = 256;

/** Upper bound on dynamic branches in if/wait blocks. */
export const MAX_CONDITION_BRANCHES = 64;

/** Upper bound on nested XML, Blockly JSON, and canonical tree depth. */
export const MAX_TREE_DEPTH = 128;

/** Clamps an untrusted numeric count into `[0, max]`. */
export function clampCount(value: unknown, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(0, Math.trunc(n)), max) : 0;
}

/** The blocks of the `ADD<i>` item inputs of a list or text join block, `undefined` if empty. */
export function listItemBlocks(block: BlocklyBlockState): Array<BlocklyBlockState | undefined> {
  const connected = Object.keys(block.inputs ?? {}).flatMap((name) => {
    const match = /^ADD(\d+)$/.exec(name);
    if (!match) return [];
    const index = Number(match[1]);
    return index < MAX_BLOCK_ITEMS ? [index + 1] : [];
  });
  // Without an item count, e.g. in hand-written programs, the connected items count.
  const count = clampCount(
    block.extraState?.itemCount ?? Math.max(0, ...connected),
    MAX_BLOCK_ITEMS,
  );
  return Array.from({ length: count }, (_, i) => getInputBlock(block, `ADD${i}`));
}

/** The highest index of a condition input `<prefix><i>` that holds a block, or 0. */
function highestConditionIndex(block: BlocklyBlockState, prefix: string): number {
  const pattern = new RegExp(`^(?:${prefix}|DO)(\\d+)$`);
  return Math.max(
    0,
    ...Object.keys(block.inputs ?? {}).flatMap((name) => {
      const match = pattern.exec(name);
      if (!match) return [];
      const index = Number(match[1]);
      return index < MAX_CONDITION_BRANCHES ? [index] : [];
    }),
  );
}

/** The condition and statement blocks of each branch of an if or wait block, by `extraState`. */
export function conditionBranchBlocks(
  block: BlocklyBlockState,
  prefix: 'IF' | 'WAIT',
  countKey: 'elseIfCount' | 'waitCount',
): Array<{ condition?: BlocklyBlockState; statements?: BlocklyBlockState }> {
  const extra = clampCount(block.extraState?.[countKey] ?? 0, MAX_CONDITION_BRANCHES - 1);
  const count = Math.min(
    Math.max(extra, highestConditionIndex(block, prefix)),
    MAX_CONDITION_BRANCHES - 1,
  );
  return Array.from({ length: count + 1 }, (_, i) => ({
    condition: getInputBlock(block, `${prefix}${i}`),
    statements: getInputBlock(block, `DO${i}`),
  }));
}

/** Reads a scalar `extraState` entry as a string, or returns `fallback` if it is missing. */
export function getExtraStateString(
  block: BlocklyBlockState,
  key: string,
  fallback: string,
): string {
  const val = block.extraState?.[key];
  return isScalar(val) ? String(val) : fallback;
}

/** The AST data type of a Blockly or legacy type name, e.g. `Array_Number`. */
export function normalizeDataType(raw: string | undefined): NepoDataType {
  switch ((raw ?? 'NUMBER').toUpperCase()) {
    case 'NUMBER':
    case 'NUMERIC':
      return 'NUMBER';
    case 'STRING':
      return 'STRING';
    case 'BOOLEAN':
      return 'BOOLEAN';
    case 'COLOUR':
    case 'COLOR':
      return 'COLOUR';
    case 'IMAGE':
      return 'IMAGE';
    case 'ARRAY_NUMBER':
      return 'ARRAY_NUMBER';
    case 'ARRAY_STRING':
      return 'ARRAY_STRING';
    case 'ARRAY_BOOLEAN':
      return 'ARRAY_BOOLEAN';
    case 'ARRAY_COLOUR':
      return 'ARRAY_COLOUR';
    case 'ARRAY_IMAGE':
      return 'ARRAY_IMAGE';
    case 'CONNECTION':
      return 'CONNECTION';
    case 'ARRAY_CONNECTION':
      return 'ARRAY_CONNECTION';
    case 'VOID':
      return 'VOID';
    default:
      return 'ANY';
  }
}

export function defaultNumConst(value = 0): NepoExpr {
  return {
    kind: 'NumConst',
    meta: { blockId: 'synthetic-num', blockType: 'math_number' },
    value,
  };
}

export function defaultBoolConst(value = true): NepoExpr {
  return {
    kind: 'BoolConst',
    meta: { blockId: 'synthetic-bool', blockType: 'logic_boolean' },
    value,
  };
}

export function defaultStringConst(value = ''): NepoExpr {
  return {
    kind: 'StringConst',
    meta: { blockId: 'synthetic-str', blockType: 'text' },
    value,
  };
}

/** The parsers of nested blocks, for block parsers that have inputs or statement lists. */
export interface ParseContext {
  expr(block: BlocklyBlockState | NepoExpr | undefined): NepoExpr;
  statements(first: BlocklyBlockState | undefined): NepoStmt[];
}

/** Parses the blocks of the given types, or of the types it `matches`, into AST nodes. */
export interface BlockParser<T> {
  types?: readonly string[];
  matches?: (type: string) => boolean;
  parse(block: BlocklyBlockState, meta: NepoSourceMeta, parse: ParseContext): T;
}

/** The input `name` if the block has it, as `required` tells, or if it holds a block. */
export function optionalInput(
  block: BlocklyBlockState,
  name: string,
  required: boolean,
  parse: ParseContext,
): NepoExpr | undefined {
  return required || getInputBlock(block, name)
    ? parse.expr(getInputBlock(block, name))
    : undefined;
}
