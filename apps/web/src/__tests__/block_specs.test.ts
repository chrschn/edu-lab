import type { BlockFieldSpec, BlockSpec } from '@edulab/blocks';
import { blockSpecContext, blockSpecs } from '@edulab/blocks';
import { filterToolboxPlacements, supportedColours } from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyDataTypeSource } from '../blockly/variable_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';

/** Blocks outside the toolbox placements that programs still contain. */
const UNPLACED_TYPES = [
  'robControls_start',
  'robGlobalVariables_declare',
  'robLocalVariables_declare',
  'robProcedures_callnoreturn',
  'robProcedures_callreturn',
];

/** Inputs a mutator adds or removes, which a new block may lack. */
const DYNAMIC_INPUT = /^(ADD\d+|IF[1-9]\d*|WAIT[1-9]\d*|DO[1-9]\d*|ARG\d+|ST|DIVISOR|ELSE)$/;

interface Shape {
  previous: boolean;
  next: boolean;
  output: boolean;
  inputs: string[];
  fields: string[];
}

/** The fields of the spec a block has: optional ones only where it has them. */
function specFields(spec: BlockSpec, block: Blockly.Block): BlockFieldSpec[] {
  return spec.fields.filter((f) => !f.optional || block.getField(f.name)?.isSerializable());
}

/** The connections, inputs and saved fields of a new block, with the options of `dropdowns`. */
function registryShape(block: Blockly.Block, dropdowns: ReadonlySet<string>): Shape {
  return {
    previous: Boolean(block.previousConnection),
    next: Boolean(block.nextConnection),
    output: Boolean(block.outputConnection),
    inputs: block.inputList
      .filter((i) => i.type !== Blockly.inputs.inputTypes.DUMMY && !DYNAMIC_INPUT.test(i.name))
      .map(
        (i) =>
          `${i.type === Blockly.inputs.inputTypes.STATEMENT ? 'statement' : 'value'} ${i.name}`,
      ),
    fields: block.inputList
      .flatMap((i) => i.fieldRow)
      .filter((f) => f.name && f.isSerializable())
      .map((f) =>
        f instanceof Blockly.FieldDropdown && dropdowns.has(f.name ?? '')
          ? `${f.name}: ${f
              .getOptions(false)
              .map((o) => String(o[1]))
              .join(' ')}`
          : (f.name ?? ''),
      ),
  };
}

function specShape(spec: BlockSpec, fields: BlockFieldSpec[]): Shape {
  return {
    previous: spec.previous,
    next: spec.next,
    output: spec.output !== undefined,
    inputs: spec.inputs
      .filter((i) => !DYNAMIC_INPUT.test(i.name))
      .map((i) => `${i.kind} ${i.name}`),
    fields: fields.map((f) =>
      f.kind === 'dropdown' ? `${f.name}: ${(f.options ?? []).join(' ')}` : f.name,
    ),
  };
}

beforeAll(async () => {
  await loadLabLocale('en');
  setBlocklyLocale('en');
  registerNepoBlocks();
});
afterEach(() => setBlocklyRobotSource(() => undefined));

describe('block specs', () => {
  it.each(ALL_ROBOT_PLATFORMS.map((m) => [m.id, m] as const))(
    'describe every block of %s as Blockly creates it',
    (_id, manifest) => {
      setBlocklyRobotSource(() => manifest);
      setBlocklyDataTypeSource(() => manifest.dataTypes);
      const specs = blockSpecs(blockSpecContext(manifest, supportedColours(manifest)));
      const config = manifest.presetConfigurations[0]?.configuration ?? {
        robot: manifest.id,
        components: {},
      };
      // Robots without lists still place the list blocks, whose empty type dropdown Blockly refuses.
      const creatable = (type: string) =>
        !specs.get(type)?.fields.some((f) => f.kind === 'dropdown' && f.options?.length === 0);
      const placed = filterToolboxPlacements(manifest, config, 'expert')
        .map((p) => p.blockType)
        .filter(creatable);
      const mismatches = [...new Set([...placed, ...UNPLACED_TYPES])].flatMap((type) => {
        const spec = specs.get(type);
        if (!spec) return [`${type}: no spec`];
        const block = new Blockly.Workspace().newBlock(type);
        const fields = specFields(spec, block);
        const dropdowns = new Set(fields.filter((f) => f.kind === 'dropdown').map((f) => f.name));
        const expected = JSON.stringify(registryShape(block, dropdowns));
        const actual = JSON.stringify(specShape(spec, fields));
        return actual === expected
          ? []
          : [`${type}:\n  spec     ${actual}\n  registry ${expected}`];
      });
      expect(mismatches).toEqual([]);
    },
  );
});
