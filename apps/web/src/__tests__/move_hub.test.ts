import { filterToolboxPlacements, validateProgramAgainstConfiguration } from '@edulab/core-ast';
import type { NepoExpr, NepoStmt } from '@edulab/core-ast';
import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';

const manifest = getRequiredPlatformManifest('movePybricks');

/** A block of the Move hub's editor. */
function block(type: string): Blockly.Block {
  setBlocklyRobotSource(() => manifest);
  return Blockly.serialization.blocks.append({ type }, new Blockly.Workspace());
}

function dropdownOptions(blk: Blockly.Block, name: string): string[] {
  const field = blk.getField(name);
  return field instanceof Blockly.FieldDropdown ? field.getOptions().map(([, value]) => value) : [];
}

const toolboxTypes = (presetId: string) =>
  filterToolboxPlacements(
    manifest,
    getPresetConfiguration('movePybricks', presetId).configuration,
    'expert',
  ).map((p) => p.blockType);

beforeAll(() => registerNepoBlocks());
afterEach(() => setBlocklyRobotSource(() => undefined));

describe('BOOST Move hub', () => {
  it('starts as the Boost starter bot, whose hub motors are built in', () => {
    const boost = getPresetConfiguration('movePybricks');
    expect(boost.name).toBe('Boost');
    const builtin = Object.values(boost.configuration.components)
      .filter((c) => c.isBuiltin)
      .map((c) => c.name);
    expect(builtin).toEqual(expect.arrayContaining(['A', 'B']));
    // The bare hub has its built-in parts and a drive on its two motors, but no ports in use.
    const hubOnly = getPresetConfiguration('movePybricks', 'movehub').configuration;
    const added = Object.values(hubOnly.components).filter((c) => !c.isBuiltin);
    expect(added.map((c) => c.componentType)).toEqual(['DIFFERENTIALDRIVE']);
    expect(added[0]?.connections).toEqual({ MOTOR_L: 'A', MOTOR_R: 'B' });
  });

  it('offers what the hub has, and no decimals, display or sound', () => {
    const types = toolboxTypes('boost');
    expect(types).toEqual(
      expect.arrayContaining([
        'robActions_motorDiff_on_for',
        'robSensors_colour_getSample',
        'robSensors_gyro_getSample',
        'robSensors_gesture_getSample',
        'robSensors_key_getSample',
        'robActions_led_on',
      ]),
    );
    for (const type of [
      'math_trig',
      'math_constant',
      'math_random_float',
      'robActions_display_text',
      'robActions_play_tone',
      'robSensors_gyro_reset',
    ]) {
      expect(types).not.toContain(type);
    }
  });

  it('reads the tilt about x and y, and the distance of the colour sensor', () => {
    expect(dropdownOptions(block('robSensors_gyro_getSample'), 'SLOT')).toEqual(['X', 'Y']);
    expect(block('robSensors_gyro_getSample').getField('MODE')).toBeNull();
    expect(dropdownOptions(block('robSensors_colour_getSample'), 'MODE')).toContain('DISTANCE');
  });

  it('validates a program for the starter bot without errors', () => {
    const meta = (blockId: string) => ({ blockId, blockType: 'test' });
    const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
    const sensor = (sensorType: string, mode: string, port: string, slot?: string): NepoExpr => ({
      kind: 'SensorExpr',
      meta: meta(`${sensorType}-${mode}`),
      sensorType,
      mode,
      port,
      slot,
    });
    const print = (value: NepoExpr): NepoStmt => ({
      kind: 'SerialWriteActionStmt',
      meta: meta('p'),
      value,
    });
    const statements: NepoStmt[] = [
      {
        kind: 'DriveActionStmt',
        meta: meta('d'),
        direction: 'FOREWARD',
        speed: num(50),
        distance: num(20),
      },
      print(sensor('COLOR', 'DISTANCE', 'C')),
      print(sensor('GYRO', 'ANGLE', 'NO_PORT', 'X')),
      print(sensor('GESTURE', 'TAPPED', 'NO_PORT')),
      print(sensor('KEYS', 'PRESSED', 'K')),
      print(sensor('ENCODER', 'DEGREE', 'D')),
    ];
    const { diagnostics } = validateProgramAgainstConfiguration(
      {
        robot: 'movePybricks',
        startMeta: meta('start'),
        globalVariables: [],
        methods: [],
        mainStatements: statements,
      },
      getPresetConfiguration('movePybricks').configuration,
      manifest,
    );
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
});
