import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlockParser, BlocklyBlockState, ParseContext } from '../block_state.js';
import {
  defaultBoolConst,
  getExtraStateString,
  getFieldString,
  getInputBlock,
  normalizeDataType,
  optionalInput,
} from '../block_state.js';

const MAX_PROCEDURE_ARGS = 64;

/** The arguments of a call, one per parameter of its signature, empty ones as placeholders. */
function parseCallArgs(block: BlocklyBlockState, parse: ParseContext): NepoExpr[] {
  const signatureArgs = block.extraState?.args;
  if (Array.isArray(signatureArgs)) {
    return signatureArgs
      .slice(0, MAX_PROCEDURE_ARGS)
      .map((_, i) => parse.expr(getInputBlock(block, `ARG${i}`)));
  }
  // Calls without a signature take their connected arguments.
  const args: NepoExpr[] = [];
  for (let i = 0; i < MAX_PROCEDURE_ARGS; i++) {
    const argBlock = getInputBlock(block, `ARG${i}`);
    if (argBlock) args.push(parse.expr(argBlock));
  }
  return args;
}

/** Parsers of the function definitions and calls blocks that are values. */
export const FUNCTIONS_EXPRESSIONS: ReadonlyArray<BlockParser<NepoExpr>> = [
  {
    types: ['robProcedures_callreturn'],
    parse: (block, meta, parse) => {
      const name = getExtraStateString(block, 'name', getFieldString(block, 'NAME', 'func'));
      const args = parseCallArgs(block, parse);
      return {
        kind: 'MethodCallExpr',
        meta,
        name,
        args,
        // `output_type` is the legacy mutation attribute, also used by the Blockly block.
        returnType: normalizeDataType(
          getExtraStateString(
            block,
            'output_type',
            getExtraStateString(block, 'outputType', 'NUMBER'),
          ),
        ),
      };
    },
  },
];

/** Parsers of the function definitions and calls blocks that are statements. */
export const FUNCTIONS_STATEMENTS: ReadonlyArray<BlockParser<NepoStmt>> = [
  // Procedure Calls & Returns
  {
    types: ['robProcedures_callnoreturn'],
    parse: (block, meta, parse) => {
      const name = getExtraStateString(block, 'name', getFieldString(block, 'NAME', 'func'));
      const args = parseCallArgs(block, parse);
      return { kind: 'MethodCallVoidStmt', meta, name, args };
    },
  },
  {
    types: ['robProcedures_ifreturn'],
    parse: (block, meta, parse) => {
      return {
        kind: 'MethodReturnStmt',
        meta,
        condition: parse.expr(getInputBlock(block, 'CONDITION') ?? defaultBoolConst(true)),
        // In a function without a return value, the block has no value input (`value` 0).
        returnValue: optionalInput(
          block,
          'VALUE',
          getExtraStateString(block, 'value', '1') !== '0',
          parse,
        ),
      };
    },
  },
];
