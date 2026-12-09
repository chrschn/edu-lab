import { getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';

/** The values of the block's MODE dropdown in the robot's editor. */
function modes(robotId: string, type: string): string[] {
  setBlocklyRobotSource(() => getRequiredPlatformManifest(robotId));
  const block = Blockly.serialization.blocks.append({ type }, new Blockly.Workspace());
  const field = block.getField('MODE');
  if (!(field instanceof Blockly.FieldDropdown)) throw new Error(`${type} has no MODE dropdown`);
  return field.getOptions(false).map(([, value]) => String(value));
}

describe('EV3 sensor and display blocks', () => {
  beforeAll(() => registerNepoBlocks());
  afterEach(() => setBlocklyRobotSource(() => undefined));

  it.each(['ev3lejosv1', 'ev3dev', 'ev3pybricks', 'xNN'])(
    'read ambient light, RGB and IR beacons on %s',
    (robotId) => {
      expect(modes(robotId, 'robSensors_colour_getSample')).toEqual([
        'COLOUR',
        'LIGHT',
        'AMBIENTLIGHT',
        'RGB',
      ]);
      expect(modes(robotId, 'robSensors_infrared_getSample')).toEqual(['DISTANCE', 'PRESENCE']);
    },
  );

  it.each(['ev3lejosv1', 'ev3dev', 'ev3pybricks', 'xNN'])(
    'show text at a column and row on %s',
    (robotId) => {
      setBlocklyRobotSource(() => getRequiredPlatformManifest(robotId));
      const block = Blockly.serialization.blocks.append(
        { type: 'robActions_display_text' },
        new Blockly.Workspace(),
      );
      expect(block.inputList.map((input) => input.name)).toEqual(['OUT', 'COL', 'ROW']);
    },
  );

  it('keep the standard modes on other robots', () => {
    expect(modes('mbot', 'robSensors_infrared_getSample')).not.toContain('PRESENCE');
    expect(modes('calliope2017', 'robSensors_colour_getSample')).toEqual(['COLOUR', 'LIGHT']);
  });
});
