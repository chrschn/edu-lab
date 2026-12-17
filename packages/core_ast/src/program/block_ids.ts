/** Block IDs of shared and stored programs: removed for the link or version, re-created on load. */
import type { BlocklyWorkspaceState } from '../parser/block_state.js';
import { MAX_TREE_DEPTH } from '../parser/block_state.js';

/** Returns a copy of the blocks of `program` (any workspace state), with `fn` applied to each. */
export function mapBlocks(
  program: Record<string, unknown>,
  fn: (block: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  const mapBlock = (block: unknown, depth: number): unknown => {
    if (!isRecord(block) || depth > MAX_TREE_DEPTH) return block;
    // Iterate `.next` chains so long statement stacks cannot overflow the call stack.
    let head: Record<string, unknown> | undefined;
    let prev: Record<string, unknown> | undefined;
    let current: unknown = block;
    while (isRecord(current)) {
      const copy = fn({ ...current });
      if (isRecord(copy['inputs'])) {
        copy['inputs'] = Object.fromEntries(
          Object.entries(copy['inputs']).map(([name, input]) => [
            name,
            mapConnection(input, depth + 1),
          ]),
        );
      }
      if (prev) {
        const prevNext = prev['next'];
        if (isRecord(prevNext)) prevNext['block'] = copy;
      } else {
        head = copy;
      }
      const next = copy['next'];
      if (isRecord(next) && 'block' in next && isRecord(next['block'])) {
        const nextCopy: Record<string, unknown> = { ...next };
        if ('shadow' in nextCopy) nextCopy['shadow'] = mapBlock(nextCopy['shadow'], depth + 1);
        copy['next'] = nextCopy;
        prev = copy;
        current = next['block'];
      } else {
        if ('next' in copy) copy['next'] = mapConnection(copy['next'], depth + 1);
        break;
      }
    }
    return head;
  };
  const mapConnection = (connection: unknown, depth: number): unknown => {
    if (!isRecord(connection) || depth > MAX_TREE_DEPTH) return connection;
    const copy: Record<string, unknown> = { ...connection };
    if ('block' in copy) copy['block'] = mapBlock(copy['block'], depth);
    if ('shadow' in copy) copy['shadow'] = mapBlock(copy['shadow'], depth);
    return copy;
  };
  const blocks = program['blocks'];
  if (!isRecord(blocks) || !Array.isArray(blocks['blocks'])) return { ...program };
  return {
    ...program,
    blocks: { ...blocks, blocks: blocks['blocks'].map((b) => mapBlock(b, 0)) },
  };
}

/** Returns `state` without block IDs, which are long and random and so hardly compress. */
export function stripBlockIds(state: BlocklyWorkspaceState): Record<string, unknown> {
  return mapBlocks({ ...state }, ({ id: _id, ...block }) => block);
}

/** Returns the workspace state of a shared `program`, with new block IDs. */
export function restoreBlockIds(program: Record<string, unknown>): BlocklyWorkspaceState {
  let count = 0;
  const restored = mapBlocks(program, (block) => ({ ...block, id: `b${++count}` }));
  const blocks = restored['blocks'];
  // An empty workspace, unless the shape was checked by the schema.
  if (!isRecord(blocks) || !Array.isArray(blocks['blocks'])) {
    return { blocks: { languageVersion: 0, blocks: [] } };
  }
  // The blocks themselves are checked by the parser, like any loaded program.
  return restored as unknown as BlocklyWorkspaceState;
}

/** Whether `value` is a non-array object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
