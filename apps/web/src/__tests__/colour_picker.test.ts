import type { NepoExpr } from '@edulab/core-ast';
import { filterToolboxPlacements, supportedColours, supportsNode } from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS, closestColour, getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { colourPickerBlock } from '../blockly/blocks/value_blocks.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';

const colourConst = (hexValue: string): NepoExpr => ({
  kind: 'ColorConst',
  meta: { blockId: 'c', blockType: 'robColour_picker' },
  hexValue,
});

describe('colour picker', () => {
  beforeAll(() => registerNepoBlocks());
  afterEach(() => setBlocklyRobotSource(() => undefined));

  it('offers only the colours that the robot programs can use', () => {
    const ev3 = supportedColours(getRequiredPlatformManifest('ev3dev'));
    expect(ev3).toContain('#B30006');
    expect(supportedColours(getRequiredPlatformManifest('ev3lejosv1'))).toEqual(ev3);
    expect(supportedColours(getRequiredPlatformManifest('spike'))).toContain('#E701A7');
    // Robots with RGB LEDs take any colour.
    expect(supportedColours(getRequiredPlatformManifest('calliope2017'))).toBeUndefined();

    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const colours = supportedColours(manifest);
      if (!colours) continue;
      for (const colour of colours) {
        expect(supportsNode(manifest.targetLanguage, colourConst(colour), manifest.codegen)).toBe(
          true,
        );
      }
      expect(supportsNode(manifest.targetLanguage, colourConst('#123456'), manifest.codegen)).toBe(
        false,
      );
    }
  });

  it("presets in the toolbox only colours the robot's programs can use", () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const colours = supportedColours(manifest);
      if (!colours) continue;
      const config = manifest.presetConfigurations[0].configuration;
      const presets = filterToolboxPlacements(manifest, config, 'expert')
        .filter((p) => p.blockType === 'robColour_picker')
        .map((p) => String(p.defaultFields?.['COLOUR']).toUpperCase());
      expect(
        presets.filter((hex) => !colours.includes(hex)),
        manifest.id,
      ).toEqual([]);
    }
  });

  it('restricts the picker to the colours, and starts with the one closest to red', () => {
    const [field] = colourPickerBlock(['#585858', '#B30006', '#0057A6']).args0 ?? [];
    expect(field).toMatchObject({
      colour: '#b30006',
      colourOptions: ['#585858', '#b30006', '#0057a6'],
    });
    const [anyColour] = colourPickerBlock().args0 ?? [];
    expect(anyColour).not.toHaveProperty('colourOptions');
    expect(closestColour('#ff0000', ['#000000', '#fa010c', '#ffffff'])).toBe('#fa010c');

    setBlocklyRobotSource(() => getRequiredPlatformManifest('ev3dev'));
    const block = new Blockly.Workspace().newBlock('robColour_picker');
    expect(block.getFieldValue('COLOUR')).toBe('#b30006');
  });
});
