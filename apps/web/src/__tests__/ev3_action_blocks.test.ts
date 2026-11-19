import { filterToolboxPlacements } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyCodegenSource } from '../blockly/robot_features.js';

const SOUND_BLOCKS = [
  'robActions_play_file',
  'robActions_play_setVolume',
  'robActions_sayText',
  'robActions_sayText_parameters',
];

/** The block types of the expert toolbox of the robot's preset configuration. */
function toolboxTypes(robotId: string): string[] {
  const manifest = getRequiredPlatformManifest(robotId);
  const config = manifest.presetConfigurations[0].configuration;
  return filterToolboxPlacements(manifest, config, 'expert').map((p) => p.blockType);
}

describe('EV3 sound blocks', () => {
  it.each(['ev3lejosv1', 'ev3dev', 'xNN'])('are offered for %s', (robotId) => {
    expect(toolboxTypes(robotId)).toEqual(expect.arrayContaining(SOUND_BLOCKS));
  });

  it('are not offered for robots without a speaker', () => {
    const types = toolboxTypes('calliope2017');
    expect(SOUND_BLOCKS.filter((type) => types.includes(type))).toEqual([]);
  });
});

describe('robActions_motor_stop', () => {
  beforeAll(() => registerNepoBlocks());
  afterEach(() => setBlocklyCodegenSource(() => undefined));

  function stopBlock(robotId: string): Blockly.Block {
    setBlocklyCodegenSource(() => getRequiredPlatformManifest(robotId).codegen);
    const ws = new Blockly.Workspace();
    return Blockly.serialization.blocks.append(
      { type: 'robActions_motor_stop', fields: { MODE: 'NONFLOAT' } },
      ws,
    );
  }

  it('offers floating or braking where the robot supports it', () => {
    expect(stopBlock('ev3dev').getFieldValue('MODE')).toBe('NONFLOAT');
    expect(stopBlock('ev3lejosv1').getFieldValue('MODE')).toBe('NONFLOAT');
  });

  it('has no stop mode for other robots', () => {
    expect(stopBlock('mbot').getField('MODE')).toBeNull();
  });
});

describe('EV3 motor power blocks', () => {
  it('are offered only where the code generation reads and sets the power', () => {
    expect(toolboxTypes('ev3dev')).toEqual(
      expect.arrayContaining(['robActions_motor_getPower', 'robActions_motor_setPower']),
    );
    expect(toolboxTypes('ev3dev')).toContain('robActions_play_getVolume');
    expect(toolboxTypes('calliope2017')).not.toContain('robActions_motor_setPower');
  });
});

describe('EV3 picture block', () => {
  it('replaces the image block where the code generation shows EV3 pictures', () => {
    expect(toolboxTypes('ev3dev')).toContain('robActions_display_picture');
    expect(toolboxTypes('ev3dev')).not.toContain('robActions_display_picture_new');
    expect(toolboxTypes('microbit')).not.toContain('robActions_display_picture');
    expect(toolboxTypes('microbit')).toContain('robActions_display_picture_new');
  });
});

describe('Bluetooth blocks', () => {
  it('are offered with the connection type only where the code generation connects', () => {
    expect(toolboxTypes('ev3dev')).toEqual(
      expect.arrayContaining([
        'robCommunication_startConnection',
        'robCommunication_sendBlock',
        'robCommunication_receiveBlock',
        'robCommunication_waitForConnection',
        'robCommunication_checkConnection',
      ]),
    );
    expect(getRequiredPlatformManifest('ev3dev').dataTypes).toContain('Connection');
    expect(toolboxTypes('ev3lejosv1')).not.toContain('robCommunication_sendBlock');
    expect(getRequiredPlatformManifest('ev3lejosv1').dataTypes).not.toContain('Connection');
  });
});
