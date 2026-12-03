/** Block IDs of shared and stored programs: removed for the link or version, re-created on load. */
import type { BlocklyWorkspaceState } from '../parser/block_state.js';

/** Returns a copy of the blocks of `program` (any workspace state), with `fn` applied to each. */
export function mapBlocks(
  program: Record<string, unknown>,
  fn: (block: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  const mapBlock = (block: unknown): unknown => {
    if (!isRecord(block)) return block;
    const copy = fn({ ...block });
    if (isRecord(copy['inputs'])) {
      copy['inputs'] = Object.fromEntries(
        Object.entries(copy['inputs']).map(([name, input]) => [name, mapConnection(input)]),
      );
    }
    if ('next' in copy) copy['next'] = mapConnection(copy['next']);
    return copy;
  };
  const mapConnection = (connection: unknown): unknown => {
    if (!isRecord(connection)) return connection;
    const copy: Record<string, unknown> = { ...connection };
    if ('block' in copy) copy['block'] = mapBlock(copy['block']);
    if ('shadow' in copy) copy['shadow'] = mapBlock(copy['shadow']);
    return copy;
  };
  const blocks = program['blocks'];
  if (!isRecord(blocks) || !Array.isArray(blocks['blocks'])) return { ...program };
  return { ...program, blocks: { ...blocks, blocks: blocks['blocks'].map(mapBlock) } };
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
