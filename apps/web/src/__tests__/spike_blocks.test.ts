import * as fs from 'node:fs';
import * as path from 'node:path';
import { filterToolboxPlacements, migrateLegacyXml } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { normalizePixel } from '../blockly/blocks/feature_blocks.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyCodegenSource } from '../blockly/robot_features.js';

const LEGACY_PROGRAMS = path.resolve(
  import.meta.dirname,
  '../../../../packages/core_ast/src/__tests__/fixtures/legacy_programs/spike_pybricks',
);

/** A block of the robot's editor, created with the fields. */
function block(robotId: string, type: string, fields: Record<string, string> = {}): Blockly.Block {
  setBlocklyCodegenSource(() => getRequiredPlatformManifest(robotId).codegen);
  return Blockly.serialization.blocks.append({ type, fields }, new Blockly.Workspace());
}

function toolboxTypes(robotId: string): string[] {
  const manifest = getRequiredPlatformManifest(robotId);
  const config = manifest.presetConfigurations[0].configuration;
  return filterToolboxPlacements(manifest, config, 'expert').map((p) => p.blockType);
}

beforeAll(() => registerNepoBlocks());
afterEach(() => setBlocklyCodegenSource(() => undefined));

describe('SPIKE blocks', () => {
  it.each(['spikePybricks', 'spike'])(
    'offer regulation, stop modes and more modes on %s',
    (robot) => {
      expect(
        block(robot, 'robActions_motor_on', { REGULATION: 'FALSE' }).getFieldValue('REGULATION'),
      ).toBe('FALSE');
      expect(block(robot, 'robActions_motorDiff_curve').getField('REGULATION')).not.toBeNull();
      expect(
        block(robot, 'robActions_motorDiff_stop', { MODE: 'NONFLOAT' }).getFieldValue('MODE'),
      ).toBe('NONFLOAT');
      expect(
        block(robot, 'robSensors_touch_getSample', { MODE: 'FORCE' }).getFieldValue('MODE'),
      ).toBe('FORCE');
      expect(
        block(robot, 'robSensors_colour_getSample', { MODE: 'REDCHANNEL' }).getFieldValue('MODE'),
      ).toBe('REDCHANNEL');
      expect(
        block(robot, 'robSensors_encoder_getSample', { MODE: 'DISTANCE' }).getFieldValue('MODE'),
      ).toBe('DISTANCE');
      expect(block(robot, 'robSensors_gyro_getSample', { SLOT: 'Y' }).getFieldValue('SLOT')).toBe(
        'Y',
      );
      expect(
        block(robot, 'robActions_display_picture_new', { TYPE: 'ANIMATION' }).getFieldValue('TYPE'),
      ).toBe('ANIMATION');
    },
  );

  it('keep the standard blocks for robots without these features', () => {
    expect(block('ev3dev', 'robActions_motor_on').getField('REGULATION')).toBeNull();
    expect(block('ev3dev', 'robActions_motorDiff_stop').getField('MODE')).toBeNull();
    expect(block('ev3dev', 'robSensors_touch_getSample').getField('MODE')).toBeNull();
    expect(block('calliope2017', 'robActions_display_picture_new').getField('TYPE')).toBeNull();
  });

  it('offer gestures and images in the toolbox', () => {
    expect(toolboxTypes('spikePybricks')).toContain('robSensors_gesture_getSample');
    expect(toolboxTypes('ev3dev')).not.toContain('robSensors_gesture_getSample');
  });

  it('offer "show image" once with a matrix image and once with a predefined one', () => {
    const manifest = getRequiredPlatformManifest('spikePybricks');
    const config = manifest.presetConfigurations[0].configuration;
    const showImages = filterToolboxPlacements(manifest, config, 'expert').filter(
      (p) => p.blockType === 'robActions_display_picture_new',
    );
    expect(showImages.map((p) => p.defaultInputs)).toEqual([
      { VALUE: { block: { type: 'mbedImage_image' } } },
      { VALUE: { block: { type: 'mbedImage_get_image' } } },
    ]);
    expect(toolboxTypes('spikePybricks')).not.toContain('mbedImage_image');
  });

  it('take pixels from 1 to 9 or #, and nothing else', () => {
    expect(['', '0', '5', '9', '#', ' 7', 'x'].map(normalizePixel)).toEqual([
      '',
      '',
      '5',
      '#',
      '#',
      '7',
      null,
    ]);
  });

  it.each(fs.readdirSync(LEGACY_PROGRAMS))(
    'load the legacy program %s with all its values',
    (file) => {
      const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8');
      const { programWorkspace } = migrateLegacyXml(xml, 'spikePybricks');
      setBlocklyCodegenSource(() => getRequiredPlatformManifest('spikePybricks').codegen);
      const workspace = new Blockly.Workspace();
      Blockly.serialization.workspaces.load({ blocks: programWorkspace.blocks }, workspace);
      // Each block has the field values of the program and all its inputs' blocks.
      const lost: string[] = [];
      forEachBlockState(programWorkspace.blocks, (state) => {
        const loaded = workspace.getBlockById(state.id ?? '');
        if (!loaded) return lost.push(`${state.type} ${state.id}`);
        for (const [name, value] of Object.entries(state.fields ?? {})) {
          const field = loaded.getField(name);
          // Colours and list types are stored in upper or lower case.
          if (field && String(field.getValue()).toUpperCase() !== String(value).toUpperCase()) {
            lost.push(`${state.type}.${name}=${String(value)}`);
          }
        }
      });
      expect(lost).toEqual([]);
    },
  );
});

/** Calls `fn` with each block of the serialized blocks, including nested and following ones. */
function forEachBlockState(
  blocks: Blockly.serialization.blocks.State[] | { blocks?: Blockly.serialization.blocks.State[] },
  fn: (state: Blockly.serialization.blocks.State) => void,
): void {
  const visit = (state: Blockly.serialization.blocks.State | undefined): void => {
    if (!state) return;
    fn(state);
    for (const input of Object.values(state.inputs ?? {})) visit(input.block);
    visit(state.next?.block);
  };
  (Array.isArray(blocks) ? blocks : (blocks.blocks ?? [])).forEach(visit);
}
