import { filterToolboxPlacements } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import type { FieldComponentPort } from '../blockly/sensor_ports.js';
import { setBlocklyConfigurationSource } from '../blockly/sensor_ports.js';

/** A block of the robot's editor in the configuration of the preset. */
function block(robotId: RobotId, type: string, presetId = 'standard'): Blockly.Block {
  const manifest = getRequiredPlatformManifest(robotId);
  const preset = manifest.presetConfigurations.find((p) => p.id === presetId);
  setBlocklyRobotSource(() => manifest);
  setBlocklyConfigurationSource(() => preset?.configuration);
  return Blockly.serialization.blocks.append({ type }, new Blockly.Workspace());
}

function ports(b: Blockly.Block): string[] {
  return (b.getField('SENSORPORT') as FieldComponentPort).configuredPorts();
}

function toolboxTypes(robotId: RobotId, presetId = 'standard'): string[] {
  const manifest = getRequiredPlatformManifest(robotId);
  const preset = manifest.presetConfigurations.find((p) => p.id === presetId);
  if (!preset) throw new Error(`no preset ${presetId}`);
  return filterToolboxPlacements(manifest, preset.configuration, 'expert').map((p) => p.blockType);
}

beforeAll(() => registerNepoBlocks());
afterEach(() => {
  setBlocklyRobotSource(() => undefined);
  setBlocklyConfigurationSource(() => undefined);
});

describe('Calliope sensor blocks', () => {
  it.each([
    'robSensors_light_getSample',
    'robSensors_temperature_getSample',
    'robSensors_sound_getSample',
    'robSensors_compass_getSample',
    'robSensors_gyro_getSample',
    'robSensors_logotouch_getSample',
  ])('have no port for the built-in sensor of %s', (type) => {
    expect(block('calliopev3', type).getField('SENSORPORT')).toBeNull();
  });

  it('keep the port of other robots, and the gyro modes', () => {
    expect(block('ev3dev', 'robSensors_light_getSample').getField('SENSORPORT')).not.toBeNull();
    expect(block('ev3dev', 'robSensors_gyro_getSample').getField('MODE')).not.toBeNull();
    expect(block('calliope2017', 'robSensors_gyro_getSample').getField('SLOT')).not.toBeNull();
  });

  it('offer buttons A and B on the key block and the bumpers on the front button block', () => {
    expect(ports(block('calliope2017NoBlue', 'robSensors_key_getSample', 'callibot2'))).toEqual([
      'A',
      'B',
      'ANY',
    ]);
    expect(ports(block('calliope2017NoBlue', 'robSensors_keyc_getSample', 'callibot2'))).toEqual([
      'K_L',
      'K_R',
    ]);
  });

  it('offer the logo on the V3, the front buttons with a Calli:bot, and a digital pin', () => {
    expect(toolboxTypes('calliopev3')).toContain('robSensors_logotouch_getSample');
    expect(toolboxTypes('calliopev3')).not.toContain('robSensors_touch_getSample');
    expect(toolboxTypes('calliope2017NoBlue')).not.toContain('robSensors_logotouch_getSample');
    expect(toolboxTypes('calliope2017NoBlue')).not.toContain('robSensors_keyc_getSample');
    expect(toolboxTypes('calliope2017NoBlue', 'callibot2')).toContain('robSensors_keyc_getSample');
    expect(toolboxTypes('calliope2017NoBlue', 'callibot2')).not.toContain(
      'robSensors_encoder_getSample',
    );
    expect(toolboxTypes('calliopev3')).not.toContain('robSensors_getSample');
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    expect(
      manifest.programmingBlocks
        .filter((p) => p.blockType === 'robSensors_pin_getSample')
        .filter((p) => p.codegenFeature === 'board-sensors')
        .map((p) => p.defaultFields?.MODE),
    ).toEqual([undefined, 'DIGITAL']);
  });
});
