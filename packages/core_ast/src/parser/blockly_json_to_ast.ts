import type {
  NepoExpr,
  NepoMethodDecl,
  NepoMethodParam,
  NepoProgram,
  NepoSourceMeta,
  NepoStmt,
  NepoVarDecl,
} from '../ast/nodes.js';
import type { NeuralNetwork, RobotId } from '@edulab/protocol';
import { DEFAULT_ROBOT_ID, isRobotId } from '@edulab/protocol';
import type {
  BlockParser,
  BlocklyBlockState,
  BlocklyWorkspaceState,
  ParseContext,
} from './block_state.js';
import {
  defaultNumConst,
  extractMeta,
  getExtraStateString,
  getFieldString,
  getInputBlock,
  isBlockDisabled,
  MAX_TREE_DEPTH,
  normalizeDataType,
} from './block_state.js';
import { ACTIONS_EXPRESSIONS, ACTIONS_STATEMENTS } from './blocks/actions.js';
import { CONTROL_STATEMENTS } from './blocks/control.js';
import { EXTENSION_EXPRESSION, EXTENSION_STATEMENT } from './blocks/extensions.js';
import { FUNCTIONS_EXPRESSIONS, FUNCTIONS_STATEMENTS } from './blocks/functions.js';
import { LISTS_EXPRESSIONS, LISTS_STATEMENTS } from './blocks/lists.js';
import {
  GENERIC_SENSOR_EXPRESSION,
  SENSORS_EXPRESSIONS,
  SENSORS_STATEMENTS,
} from './blocks/sensors.js';
import { VALUES_EXPRESSIONS, VALUES_STATEMENTS } from './blocks/values.js';

export type { BlocklyBlockState, BlocklyWorkspaceState } from './block_state.js';
export { normalizeDataType } from './block_state.js';

/** The parsers of the value blocks, looked up by block type. */
const EXPRESSION_PARSERS = parserRegistry([
  ...VALUES_EXPRESSIONS,
  ...LISTS_EXPRESSIONS,
  ...SENSORS_EXPRESSIONS,
  ...FUNCTIONS_EXPRESSIONS,
  ...ACTIONS_EXPRESSIONS,
  GENERIC_SENSOR_EXPRESSION,
  EXTENSION_EXPRESSION,
]);

/** The parsers of the statement blocks, looked up by block type; `null` generates nothing. */
const STATEMENT_PARSERS = parserRegistry<NepoStmt | null>([
  ...VALUES_STATEMENTS,
  ...LISTS_STATEMENTS,
  ...CONTROL_STATEMENTS,
  ...SENSORS_STATEMENTS,
  ...FUNCTIONS_STATEMENTS,
  ...ACTIONS_STATEMENTS,
  EXTENSION_STATEMENT,
]);

interface ParserRegistry<T> {
  byType: ReadonlyMap<string, BlockParser<T>>;
  /** Parsers that match block types by pattern, tried in order. */
  matchers: ReadonlyArray<BlockParser<T>>;
}

/** Indexes parsers by their block types; a type may have only one parser. */
function parserRegistry<T>(parsers: ReadonlyArray<BlockParser<T>>): ParserRegistry<T> {
  const byType = new Map<string, BlockParser<T>>();
  for (const parser of parsers) {
    for (const type of parser.types ?? []) {
      if (byType.has(type)) throw new Error(`Two parsers for block type ${type}`);
      byType.set(type, parser);
    }
  }
  return { byType, matchers: parsers.filter((p) => p.matches) };
}

function findParser<T>(registry: ParserRegistry<T>, type: string): BlockParser<T> | undefined {
  return registry.byType.get(type) ?? registry.matchers.find((p) => p.matches?.(type));
}

/** Blocks that stand on the workspace: the program start and the function definitions. */
const TOP_LEVEL_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'robControls_start',
  'robControls_start_ardu',
  'robProcedures_defnoreturn',
  'robProcedures_defreturn',
]);

/** Whether the parser knows the block type, as a value, a statement, or a top-level block. */
export function isParsedBlockType(type: string): boolean {
  return (
    TOP_LEVEL_BLOCK_TYPES.has(type) ||
    findParser(EXPRESSION_PARSERS, type) !== undefined ||
    findParser(STATEMENT_PARSERS, type) !== undefined
  );
}

function parseContextAt(depth: number): ParseContext {
  return {
    expr: (block) => parseExprBlock(block, depth + 1),
    statements: (first) => parseStatementChain(first, depth + 1),
  };
}

function isBlockState(value: unknown): value is BlocklyBlockState {
  return (
    typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
  );
}

export function parseExprBlock(
  block: BlocklyBlockState | NepoExpr | undefined,
  depth = 0,
): NepoExpr {
  if (!block || depth > MAX_TREE_DEPTH) {
    return defaultNumConst(0);
  }
  if ('kind' in block) {
    return block;
  }
  if (!isBlockState(block)) {
    return defaultNumConst(0);
  }
  const parser = findParser(EXPRESSION_PARSERS, block.type);
  const meta = extractMeta(block);
  return parser ? parser.parse(block, meta, parseContextAt(depth)) : { kind: 'UnknownExpr', meta };
}

export function parseStatementChain(
  firstBlock: BlocklyBlockState | undefined,
  depth = 0,
): NepoStmt[] {
  if (depth > MAX_TREE_DEPTH) return [];
  const stmts: NepoStmt[] = [];
  let current: unknown = firstBlock;
  while (isBlockState(current)) {
    const parsed = isBlockDisabled(current) ? null : parseSingleStatement(current, depth);
    if (parsed) stmts.push(parsed);
    current = current.next?.block;
  }
  return stmts;
}

function parseSingleStatement(block: BlocklyBlockState, depth: number): NepoStmt | null {
  const parser = findParser(STATEMENT_PARSERS, block.type);
  const meta = extractMeta(block);
  return parser ? parser.parse(block, meta, parseContextAt(depth)) : { kind: 'UnknownStmt', meta };
}

function parseGlobalDeclarations(firstBlock: BlocklyBlockState | undefined): NepoVarDecl[] {
  const vars: NepoVarDecl[] = [];
  let current: unknown = firstBlock;
  while (isBlockState(current)) {
    if (current.type === 'robGlobalVariables_declare' && !isBlockDisabled(current)) {
      vars.push({
        meta: extractMeta(current),
        name: getFieldString(current, 'VAR', 'item'),
        varType: normalizeDataType(getFieldString(current, 'TYPE', 'NUMBER')),
        value: getInputBlock(current, 'VALUE')
          ? parseExprBlock(getInputBlock(current, 'VALUE'))
          : undefined,
      });
    }
    current = current.next?.block;
  }
  return vars;
}

function parseMethodDeclaration(block: BlocklyBlockState): NepoMethodDecl {
  const meta = extractMeta(block);
  const name = getFieldString(block, 'NAME', 'doSomething');
  const returnType =
    block.type === 'robProcedures_defreturn'
      ? normalizeDataType(
          getFieldString(block, 'TYPE', getExtraStateString(block, 'returnType', 'NUMBER')),
        )
      : 'VOID';

  const parameters: NepoMethodParam[] = [];
  let paramBlock = getInputBlock(block, 'ST');
  while (paramBlock && parameters.length < 64) {
    if (paramBlock.type === 'robLocalVariables_declare') {
      parameters.push({
        name: getFieldString(paramBlock, 'VAR', 'x'),
        paramType: normalizeDataType(getFieldString(paramBlock, 'TYPE', 'NUMBER')),
      });
    }
    paramBlock = paramBlock.next?.block;
  }

  const statements = parseStatementChain(getInputBlock(block, 'STACK'));
  const returnExpr =
    block.type === 'robProcedures_defreturn' && getInputBlock(block, 'RETURN')
      ? parseExprBlock(getInputBlock(block, 'RETURN'))
      : undefined;

  return {
    meta,
    name,
    parameters,
    returnType,
    statements,
    returnExpr,
  };
}

const START_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'robControls_start',
  'robControls_start_ardu',
]);

/** Converts a Blockly workspace state, with the program's neural network, into an AST. */
export function parseBlocklyWorkspaceToAst(
  workspace: BlocklyWorkspaceState,
  defaultRobot: RobotId = DEFAULT_ROBOT_ID,
  neuralNetwork?: NeuralNetwork,
): NepoProgram {
  const rawTopBlocks: unknown[] = Array.isArray(workspace?.blocks?.blocks)
    ? workspace.blocks.blocks
    : [];
  const topBlocks = rawTopBlocks.filter(isBlockState);
  const enabledStarts = topBlocks.filter(
    (b) => START_BLOCK_TYPES.has(b.type) && !isBlockDisabled(b),
  );
  const startBlock = enabledStarts[0];
  const duplicateStartBlockIds = enabledStarts.slice(1).map((b) => b.id);

  const startMeta: NepoSourceMeta = startBlock
    ? extractMeta(startBlock)
    : { blockId: 'start-default', blockType: 'robControls_start' };

  const globalVariables = startBlock
    ? parseGlobalDeclarations(getInputBlock(startBlock, 'ST'))
    : [];

  const mainStatements = startBlock ? parseStatementChain(startBlock.next?.block) : [];
  const arduinoLoopStatements =
    startBlock?.type === 'robControls_start_ardu'
      ? parseStatementChain(getInputBlock(startBlock, 'DO'))
      : undefined;

  const methods: NepoMethodDecl[] = [];
  const disabledMethodNames: string[] = [];
  for (const b of topBlocks) {
    if (b.type !== 'robProcedures_defnoreturn' && b.type !== 'robProcedures_defreturn') continue;
    if (isBlockDisabled(b)) {
      disabledMethodNames.push(getFieldString(b, 'NAME', 'doSomething'));
    } else {
      methods.push(parseMethodDeclaration(b));
    }
  }

  // Imported programs may name retired robots.
  const robot = workspace.edulabMeta?.robot;
  return {
    robot: isRobotId(robot) ? robot : defaultRobot,
    startMeta,
    ...(duplicateStartBlockIds.length > 0 ? { duplicateStartBlockIds } : {}),
    ...(neuralNetwork ? { neuralNetwork } : {}),
    globalVariables,
    methods,
    ...(disabledMethodNames.length > 0 ? { disabledMethodNames } : {}),
    mainStatements,
    arduinoLoopStatements,
  };
}
