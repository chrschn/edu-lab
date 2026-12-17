import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import { safeExtensionSymbol } from '../../visitors/codegens/safe_codegen.js';
import type { BlockParser, BlocklyBlockState } from '../block_state.js';
import { getExtraStateString } from '../block_state.js';

const isExtensionBlock = (type: string) => type.startsWith('pxt_');

/** The parts of a MakeCode extension block that its node keeps. */
function extensionCall(block: BlocklyBlockState) {
  return {
    extensionId: getExtraStateString(block, 'extensionId', 'pxt'),
    symbol: safeExtensionSymbol(getExtraStateString(block, 'symbol', block.type)),
    args: { ...(block.fields as Record<string, string | number | boolean> | undefined) },
    // Executable code templates must never come from untrusted serialized block JSON.
  };
}

/** Value blocks of MakeCode extensions. */
export const EXTENSION_EXPRESSION: BlockParser<NepoExpr> = {
  matches: isExtensionBlock,
  parse: (block, meta) => ({ kind: 'CustomExtensionExpr', meta, ...extensionCall(block) }),
};

/** Statement blocks of MakeCode extensions. */
export const EXTENSION_STATEMENT: BlockParser<NepoStmt> = {
  matches: isExtensionBlock,
  parse: (block, meta) => ({ kind: 'CustomExtensionStmt', meta, ...extensionCall(block) }),
};
