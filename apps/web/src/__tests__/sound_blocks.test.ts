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
