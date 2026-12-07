import { NN_BLOCKS } from '@edulab/blocks';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../parser/block_state.js';

/** The fields that name neurons, by block type. */
const NEURON_FIELDS: ReadonlyMap<string, readonly string[]> = new Map(
  NN_BLOCKS.map((block) => [
    block.type,
    (block.args0 ?? []).flatMap((arg) =>
      typeof arg === 'object' && arg !== null && 'type' in arg && arg.type === 'field_neuron'
        ? ['name' in arg ? String(arg.name) : '']
        : [],
    ),
  ]),
);

/** `workspace` with the neuron fields that name `oldName` naming `newName` instead. */
export function withNeuronRenamedInBlocks(
  workspace: BlocklyWorkspaceState,
  oldName: string,
  newName: string,
): BlocklyWorkspaceState {
  const renameBlock = (block: BlocklyBlockState): BlocklyBlockState => {
    const neuronFields = NEURON_FIELDS.get(block.type) ?? [];
    const renamed: BlocklyBlockState = { ...block };
    if (block.fields && neuronFields.length > 0) {
      renamed.fields = Object.fromEntries(
        Object.entries(block.fields).map(([name, value]) => [
          name,
          neuronFields.includes(name) && value === oldName ? newName : value,
        ]),
      );
    }
    if (block.inputs) {
      renamed.inputs = Object.fromEntries(
        Object.entries(block.inputs).map(([name, input]) => [
          name,
          {
            ...input,
            ...(input.block ? { block: renameBlock(input.block) } : {}),
            ...(input.shadow ? { shadow: renameBlock(input.shadow) } : {}),
          },
        ]),
      );
    }
    if (block.next?.block) renamed.next = { ...block.next, block: renameBlock(block.next.block) };
    return renamed;
  };
  return {
    ...workspace,
    blocks: { ...workspace.blocks, blocks: workspace.blocks.blocks.map(renameBlock) },
  };
}
