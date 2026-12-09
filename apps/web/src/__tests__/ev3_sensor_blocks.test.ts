import { getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import { sensorChoices } from '../blockly/sensor_choices.js';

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

  it.each([
    ['ev3dev', true],
    ['ev3pybricks', true],
    ['ev3lejosv1', false],
    ['xNN', false],
  ])('read the IR remote buttons on %s: %s', (robotId, offered) => {
    const manifest = getRequiredPlatformManifest(robotId);
    const { configuration } = manifest.presetConfigurations[0];
    const components = Object.fromEntries(
      Object.entries(configuration.components).map(([key, comp]) => [
        key,
        comp.componentType === 'ULTRASONIC' ? { ...comp, componentType: 'INFRARED' } : comp,
      ]),
    );
    const remote = sensorChoices(manifest, { ...configuration, components }).filter((c) =>
      c.id.startsWith('IRREMOTE_'),
    );
    expect(remote.map((c) => c.id)).toEqual(
      offered
        ? [
            'IRREMOTE_LEFT_UP',
            'IRREMOTE_LEFT_DOWN',
            'IRREMOTE_RIGHT_UP',
            'IRREMOTE_RIGHT_DOWN',
            'IRREMOTE_BEACON',
          ]
        : [],
    );
    if (offered)
      expect(remote[0]?.args.SLOT?.options?.map(([, v]) => v)).toEqual(['1', '2', '3', '4']);
  });

  it('keep the standard modes on other robots', () => {
    expect(modes('mbot', 'robSensors_infrared_getSample')).not.toContain('PRESENCE');
    expect(modes('calliope2017', 'robSensors_colour_getSample')).toEqual(['COLOUR', 'LIGHT']);
  });
});
