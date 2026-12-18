import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import { safeExtensionSymbol } from '../../visitors/codegens/safe_codegen.js';
import type { BlockParser, BlocklyBlockState } from '../block_state.js';
import { getExtraStateString } from '../block_state.js';

const isExtensionBlock = (type: string) => type.startsWith('pxt_');
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

function scalarFields(
  fields: Record<string, unknown> | undefined,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [key, value] of Object.entries(fields)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

/** The parts of a MakeCode extension block that its node keeps. */
function extensionCall(block: BlocklyBlockState) {
  return {
    extensionId: getExtraStateString(block, 'extensionId', 'pxt'),
    symbol: safeExtensionSymbol(getExtraStateString(block, 'symbol', block.type)),
    args: scalarFields(block.fields),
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
