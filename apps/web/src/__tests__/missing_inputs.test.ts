// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseBlocklyWorkspaceToAst, validateProgramAgainstConfiguration } from '@edulab/core-ast';
import type { BlocklyBlockState } from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS, getPresetConfiguration } from '@edulab/platforms';
import type { ValidationDiagnostic } from '@edulab/protocol';
import { setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import { setBlocklyConfigurationSource } from '../blockly/sensor_ports.js';
import { setBlocklyDataTypeSource } from '../blockly/variable_blocks.js';
import { isDiagnosticShown } from '../store/use_lab_store.js';

/** Blocks whose empty inputs take a default: the position of an EV3 picture. */
const OPTIONAL_INPUT_BLOCKS: ReadonlySet<string> = new Set(['robActions_display_picture']);

/** Whether the robot can create a block of the type; list blocks need list types, for example. */
function canCreate(type: string): boolean {
  const ws = new Blockly.Workspace();
  try {
    ws.newBlock(type);
    return true;
  } catch {
    return false;
  } finally {
    ws.dispose();
  }
}

/** The dropdown settings of a new block of the type, which may change its inputs. */
function dropdownSettings(type: string): Array<[string, string] | undefined> {
  const ws = new Blockly.Workspace();
  const block = ws.newBlock(type);
  const settings = block.inputList.flatMap((input) =>
    input.fieldRow.flatMap(
      (field): Array<[string, string]> =>
        field instanceof Blockly.FieldDropdown && field.name
          ? field
              .getOptions(false)
              .flatMap(
                (o): Array<[string, string]> =>
                  typeof o === 'string' ? [] : [[field.name ?? '', String(o[1])]],
              )
          : [],
    ),
  );
  ws.dispose();
  return [undefined, ...settings];
}

/** A program with a new block of the type whose inputs are empty, and the names of those. */
function programWithEmptyBlock(
  type: string,
  setting: [string, string] | undefined,
): { blocks: BlocklyBlockState[]; emptyInputs: string[] } {
  const ws = new Blockly.Workspace();
  const block = ws.newBlock(type, 'tested');
  if (setting) block.setFieldValue(setting[1], setting[0]);
  const emptyInputs = block.inputList
    .filter((i) => i.type === Blockly.inputs.inputTypes.VALUE && !i.connection?.targetBlock())
    .map((i) => i.name);
  const state: BlocklyBlockState = Blockly.serialization.blocks.save(block, {
    addCoordinates: false,
  }) as BlocklyBlockState;
  const isTopLevel = !block.previousConnection && !block.outputConnection;
  ws.dispose();
  // Values are assigned, statements follow the start block.
  const placed: BlocklyBlockState = block.outputConnection
    ? {
        type: 'variables_set',
        id: 'set',
        fields: { VAR: 'x' },
        inputs: { VALUE: { block: state } },
      }
    : state;
  const start: BlocklyBlockState = { type: 'robControls_start', id: 'start' };
  return {
    blocks: isTopLevel ? [start, state] : [{ ...start, next: { block: placed } }],
    emptyInputs,
  };
}

describe('empty inputs', () => {
  beforeAll(() => {
    registerNepoBlocks();
    setBlocklyLocale('en');
  });

  it('are reported for every block of every robot that has one, and only then', () => {
    const mismatches = new Set<string>();
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const configuration = getPresetConfiguration(manifest.id).configuration;
      setBlocklyRobotSource(() => manifest);
      setBlocklyConfigurationSource(() => configuration);
      setBlocklyDataTypeSource(() => manifest.dataTypes);
      const types = new Set(manifest.programmingBlocks.map((p) => p.blockType));
      for (const type of [...types].filter((t) => Blockly.Blocks[t] && canCreate(t))) {
        for (const setting of dropdownSettings(type)) {
          const { blocks, emptyInputs } = programWithEmptyBlock(type, setting);
          const ast = parseBlocklyWorkspaceToAst({ blocks: { languageVersion: 0, blocks } });
          const reported = validateProgramAgainstConfiguration(
            ast,
            configuration,
            manifest,
          ).diagnostics.some((d) => d.code === 'MISSING_INPUT' && d.blockId === 'tested');
          const expected = emptyInputs.length > 0 && !OPTIONAL_INPUT_BLOCKS.has(type);
          if (reported !== expected) {
            mismatches.add(`${type} ${setting?.join('=') ?? ''} [${emptyInputs.join(', ')}]`);
          }
        }
      }
    }
    setBlocklyRobotSource(() => undefined);
    setBlocklyConfigurationSource(() => undefined);
    expect([...mismatches]).toEqual([]);
  }, 60_000);

  it('are shown on their block only once a run was refused for it', () => {
    const missing: ValidationDiagnostic = {
      severity: 'error',
      code: 'MISSING_INPUT',
      messageI18nKey: 'VALIDATION_MISSING_INPUT',
      messageParams: {},
      blockId: 'b',
    };
    expect(isDiagnosticShown(missing, null)).toBe(false);
    expect(isDiagnosticShown(missing, { blockIds: ['other'], id: 1 })).toBe(false);
    expect(isDiagnosticShown(missing, { blockIds: ['b'], id: 2 })).toBe(true);
    expect(isDiagnosticShown({ ...missing, code: 'TYPE_MISMATCH' }, null)).toBe(true);
  });
});
