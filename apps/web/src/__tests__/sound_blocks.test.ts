import { filterToolboxPlacements } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId, Tier } from '@edulab/protocol';
import { soundFiles } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';

const TONES = ['robActions_play_tone', 'robActions_play_note'];
const FILE = 'robActions_play_file';
const EXPRESSION = 'robActions_play_expression';
const SET_VOLUME = 'robActions_play_setVolume';
const GET_VOLUME = 'robActions_play_getVolume';
const SPEAKER = 'robActions_sound_toggle';
const ALL = [...TONES, FILE, EXPRESSION, SET_VOLUME, GET_VOLUME, SPEAKER];

/** The sound blocks of the toolbox of the robot's preset configuration. */
function soundBlocks(robot: RobotId, tier: Tier = 'expert'): string[] {
  const manifest = getRequiredPlatformManifest(robot);
  const config = manifest.presetConfigurations[0].configuration;
  return filterToolboxPlacements(manifest, config, tier)
    .map((p) => p.blockType)
    .filter((type) => ALL.includes(type));
}

describe('sound blocks', () => {
  it.each([
    ['calliope2017', TONES],
    ['calliopev3', [...TONES, FILE, EXPRESSION, SET_VOLUME, SPEAKER]],
    ['microbitv2', [...TONES, FILE, EXPRESSION, SET_VOLUME, SPEAKER]],
    ['joycar', [...TONES, FILE, SET_VOLUME]],
    ['ev3lejosv1', [...TONES, FILE, SET_VOLUME, GET_VOLUME]],
    ['ev3dev', [...TONES, FILE, SET_VOLUME, GET_VOLUME]],
    ['xNN', [...TONES, FILE, SET_VOLUME, GET_VOLUME]],
    ['spike', TONES],
    ['rcj', TONES],
    ['edisonv2', [...TONES, FILE]],
    ['thymio', [...TONES, FILE]],
    ['txt4', [FILE]],
    ['mbot', TONES],
    ['mbot2', [...TONES, SET_VOLUME, GET_VOLUME]],
    ['botnroll', TONES],
    ['rob3rta', []],
    ['robotino', []],
  ] as const)('of %s', (robot, types) => {
    expect(soundBlocks(robot)).toEqual(types);
  });

  it('play files at the beginner tier where the legacy lab did', () => {
    expect(soundBlocks('edisonv3', 'beginner')).toContain(FILE);
    expect(soundBlocks('txt4', 'beginner')).toContain(FILE);
    expect(soundBlocks('ev3dev', 'beginner')).not.toContain(FILE);
  });
});

describe('robActions_play_file', () => {
  beforeAll(async () => {
    await loadLabLocale('de');
    setBlocklyLocale('de');
    registerNepoBlocks();
  });
  afterEach(() => setBlocklyRobotSource(() => undefined));

  /** The options of the block's dropdown, as label and value. */
  function options(robot: RobotId): string[][] {
    setBlocklyRobotSource(() => getRequiredPlatformManifest(robot));
    const block = Blockly.serialization.blocks.append({ type: FILE }, new Blockly.Workspace());
    const field = block.getField('FILE');
    if (!(field instanceof Blockly.FieldDropdown)) throw new Error('FILE is no dropdown');
    return field
      .getOptions()
      .map(([label, value]) => [typeof label === 'string' ? label : '', value]);
  }

  it.each(['ev3dev', 'edisonv2', 'thymio', 'microbit', 'calliopev3', 'txt4'] as const)(
    'offers the sounds of %s',
    (robot) => {
      const { runtime } = getRequiredPlatformManifest(robot).codegen;
      expect(options(robot).map(([, value]) => value)).toEqual(soundFiles(runtime));
    },
  );

  it('numbers the sounds of the EV3 from 1', () => {
    expect(options('ev3dev')[0]).toEqual(['1', '0']);
  });

  it('labels every sound with a text', () => {
    for (const robot of ['thymio', 'microbit', 'txt4'] as const) {
      const labels = options(robot).map(([label]) => label);
      expect(new Set(labels).size).toBe(labels.length);
      expect(labels.every((label) => !/BKY_|NaN/.test(label))).toBe(true);
    }
  });
});
