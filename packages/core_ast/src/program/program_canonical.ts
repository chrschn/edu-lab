/** Canonical form of stored programs and configurations: equal logic gives equal JSON. */
import { ALL_ROBOT_PLATFORMS, getPresetConfiguration } from '@edulab/platforms';
import type { ConfigurationModel, ProgramDocument, SharedProgram } from '@edulab/protocol';
import type { BlocklyWorkspaceState } from '../parser/block_state.js';
import { MAX_TREE_DEPTH } from '../parser/block_state.js';
import { isRecord, mapBlocks, restoreBlockIds } from './block_ids.js';

/** Where the start stack of a loaded version goes, as in a new program. */
export const START_STACK_POSITION = { x: 370, y: 70 };

/** Block types that start a program's main stack. */
const START_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'robControls_start',
  'robControls_start_ardu',
]);

/** Returns `value` as JSON with object keys sorted, so equal values give equal strings. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** `value` if it is a string, else ''. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const MAX_CHAIN_LENGTH = 2_000;

function sortKeys(value: unknown, depth = 0): unknown {
  if (depth > MAX_TREE_DEPTH) return null;
  if (Array.isArray(value)) return value.map((item) => sortKeys(item, depth + 1));
  if (!isRecord(value)) return value;

  // Traverse `.next.block` chains iteratively at constant tree depth so long flat stacks keep
  // sorted keys past 64 blocks without risking call-stack overflow.
  const chain: Array<{ block: Record<string, unknown>; nextWrapper?: Record<string, unknown> }> =
    [];
  let current: Record<string, unknown> | undefined = value;
  while (current && chain.length < MAX_CHAIN_LENGTH) {
    const nextVal: unknown = current['next'];
    if (isRecord(nextVal) && isRecord(nextVal['block'])) {
      chain.push({ block: current, nextWrapper: nextVal });
      current = nextVal['block'];
    } else {
      chain.push({ block: current });
      current = undefined;
    }
  }

  let nextSortedBlock: unknown = null;
  for (let i = chain.length - 1; i >= 0; i--) {
    const entry = chain[i];
    if (!entry) continue;
    let sortedNextWrapper: Record<string, unknown> | undefined;
    if (entry.nextWrapper) {
      const wrapper = entry.nextWrapper;
      sortedNextWrapper = Object.fromEntries(
        Object.keys(wrapper)
          .sort()
          .filter((k) => wrapper[k] !== undefined)
          .map((k) => [k, k === 'block' ? nextSortedBlock : sortKeys(wrapper[k], depth + 1)]),
      );
    }
    nextSortedBlock = Object.fromEntries(
      Object.keys(entry.block)
        .sort()
        .filter((k) => entry.block[k] !== undefined)
        .map((k) => [
          k,
          k === 'next' && sortedNextWrapper !== undefined
            ? sortedNextWrapper
            : sortKeys(entry.block[k], depth + 1),
        ]),
    );
  }
  return nextSortedBlock;
}

/**
 * Returns the workspace without what doesn't change the program: block IDs, workspace positions,
 * the order of top-level stacks, and random variable IDs.
 */
export function canonicalWorkspace(
  state: BlocklyWorkspaceState | Record<string, unknown>,
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...state };
  const { variables, ...rest } = copy;
  // Variable IDs are random; fields refer to them as `{id}`, so both are renumbered by name.
  const renamed = new Map<string, string>();
  const canonicalVariables = Array.isArray(variables)
    ? variables
        .filter(isRecord)
        .map((v) => ({ name: textOf(v['name']), type: v['type'], id: textOf(v['id']) }))
        .sort((a, b) =>
          canonicalJson([a.name, a.type]).localeCompare(canonicalJson([b.name, b.type])),
        )
        .map((v, i) => {
          const id = `v${i + 1}`;
          renamed.set(v.id, id);
          return { name: v.name, type: v.type, id };
        })
    : [];

  const stripped = mapBlocks(rest, ({ id: _id, ...block }) => {
    const fields = block['fields'];
    if (isRecord(fields) && renamed.size > 0) {
      block['fields'] = Object.fromEntries(
        Object.entries(fields).map(([name, value]) => {
          if (!isRecord(value)) return [name, value];
          const id = renamed.get(textOf(value['id']));
          return [name, id ? { ...value, id } : value];
        }),
      );
    }
    return block;
  });

  const blocks = stripped['blocks'];
  if (isRecord(blocks) && Array.isArray(blocks['blocks'])) {
    const stacks = blocks['blocks']
      .map((stack: unknown) => {
        if (!isRecord(stack)) return stack;
        const { x: _x, y: _y, ...unplaced } = stack;
        return unplaced;
      })
      .map((stack: unknown) => ({ stack, key: canonicalJson(stack) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ stack }) => stack);
    stripped['blocks'] = { ...blocks, blocks: stacks };
  }
  if (canonicalVariables.length > 0) stripped['variables'] = canonicalVariables;
  return stripped;
}

/** Returns `configuration`, or undefined if it equals its robot's preset. */
function configurationIfChanged(
  robot: string,
  configuration: ConfigurationModel | undefined,
  presetId: string | undefined,
): ConfigurationModel | undefined {
  if (!configuration) return undefined;
  const preset = getPresetConfiguration(robot, presetId);
  return canonicalJson(configuration) === canonicalJson(preset.configuration)
    ? undefined
    : configuration;
}

/** Returns the stored form of `shared`: canonical blocks, without its simulation start. */
export function canonicalProgramDocument(shared: SharedProgram | ProgramDocument): ProgramDocument {
  const document: ProgramDocument = {
    v: 1,
    robot: shared.robot,
    program: canonicalWorkspace(shared.program),
  };
  if (shared.preset) document.preset = shared.preset;
  const configuration = configurationIfChanged(shared.robot, shared.configuration, shared.preset);
  if (configuration) document.configuration = configuration;
  if (shared.extensions && shared.extensions.length > 0) {
    document.extensions = [...shared.extensions].sort();
  }
  const manifest = ALL_ROBOT_PLATFORMS.find((m) => m.id === shared.robot);
  const builtin = manifest?.builtinExtensions ?? [];
  if (shared.neuralNetwork && [...builtin, ...(document.extensions ?? [])].includes('nn')) {
    document.neuralNetwork = shared.neuralNetwork;
  }
  return document;
}

/**
 * Returns the workspace of a stored `program` with new block IDs: the start stack at its usual
 * place, the other stacks unplaced, for the editor to lay out.
 */
export function workspaceFromCanonical(program: Record<string, unknown>): BlocklyWorkspaceState {
  const state = restoreBlockIds(program);
  const stacks = state.blocks.blocks;
  const startIndex = stacks.findIndex((block) => START_BLOCK_TYPES.has(block.type));
  if (startIndex < 0) return state;
  const start = { ...stacks[startIndex], ...START_STACK_POSITION };
  const others = stacks.filter((_, i) => i !== startIndex);
  return { ...state, blocks: { ...state.blocks, blocks: [start, ...others] } };
}

/** Counts the blocks of a workspace, shadow blocks included. */
export function countBlocks(program: Record<string, unknown>): number {
  let count = 0;
  mapBlocks(program, (block) => {
    count++;
    return block;
  });
  return count;
}
