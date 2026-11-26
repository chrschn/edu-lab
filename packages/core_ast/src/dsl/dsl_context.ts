/** What the DSL printer and parser know about a robot's blocks. */
import type { BlockSpec } from '@edulab/blocks';
import { blockSpecContext, blockSpecs } from '@edulab/blocks';
import type { BlockPlacement, DataType, RobotPluginManifest } from '@edulab/protocol';
import { supportedColours } from '../visitors/codegens/index.js';
import { BlockNames } from './block_names.js';

/** Blocks every program may contain, though no toolbox placement offers them. */
export const STRUCTURAL_BLOCK_TYPES: readonly string[] = [
  'robControls_start',
  'robGlobalVariables_declare',
  'robLocalVariables_declare',
  'robProcedures_defnoreturn',
  'robProcedures_defreturn',
  'robProcedures_callnoreturn',
  'robProcedures_callreturn',
  'robProcedures_ifreturn',
  'variables_get',
  'variables_set',
];

export interface DslContext {
  specs: ReadonlyMap<string, BlockSpec>;
  names: BlockNames;
  /** The robot's placements by block type, with the defaults of new blocks. */
  placements: ReadonlyMap<string, BlockPlacement>;
  /** The block types the robot ever offers; snippets may only use these. */
  available: ReadonlySet<string>;
  dataTypes: readonly DataType[];
}

/** The DSL context of a robot. */
export function dslContext(manifest: RobotPluginManifest): DslContext {
  const specs = blockSpecs(blockSpecContext(manifest, supportedColours(manifest)));
  const placements = new Map(manifest.programmingBlocks.map((p) => [p.blockType, p]));
  return {
    specs,
    names: new BlockNames([...specs.keys(), ...placements.keys()]),
    placements,
    available: new Set([...placements.keys(), ...STRUCTURAL_BLOCK_TYPES]),
    dataTypes: manifest.dataTypes,
  };
}
