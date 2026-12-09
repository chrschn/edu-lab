import { SUPPORTED_LOCALES, loadLocale } from '@edulab/i18n';
import type { LocaleCode } from '@edulab/i18n';
import { ALL_ROBOT_PLATFORMS, getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import { buildDynamicBlocklyToolbox } from '../blockly/toolbox_builder.js';

/** The blocks of the expert toolbox of every robot, in `locale`. */
function toolboxBlocks(
  locale: LocaleCode,
): Array<{ robot: string; block: Record<string, unknown> }> {
  const blocksOf = (items: readonly unknown[]): Array<Record<string, unknown>> =>
    items.flatMap((item) => {
      if (typeof item !== 'object' || item === null || !('kind' in item)) return [];
      if (item.kind === 'block') return [{ ...item }];
      return 'contents' in item && Array.isArray(item.contents) ? blocksOf(item.contents) : [];
    });
  return ALL_ROBOT_PLATFORMS.flatMap((manifest) => {
    const toolbox = buildDynamicBlocklyToolbox(
      manifest,
      manifest.presetConfigurations[0].configuration,
      'expert',
      manifest.supportedExtensions,
      [],
      locale,
    );
    return blocksOf(toolbox.contents).map((block) => ({ robot: manifest.id, block }));
  });
}

/** The value at `path` in nested objects, or `undefined`. */
function valueAt(value: unknown, ...path: string[]): unknown {
  for (const key of path) {
    if (typeof value !== 'object' || value === null || !(key in value)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** The default text of the `ADD0` input of the first text join block. */
function joinText(locale: LocaleCode): unknown {
  const join = toolboxBlocks(locale).find(({ block }) => block.type === 'robText_join');
  return valueAt(join?.block, 'inputs', 'ADD0', 'shadow', 'fields', 'TEXT');
}

describe('toolbox defaults', () => {
  beforeAll(async () => {
    registerNepoBlocks();
    // Fills Blockly.Msg with the lab's block texts, which some block definitions need.
    setBlocklyLocale('en');
    await Promise.all(SUPPORTED_LOCALES.map((l) => loadLocale(l.code)));
  });

  it('defines a Blockly block for every block that a toolbox offers', () => {
    const undefinedTypes = ALL_ROBOT_PLATFORMS.flatMap((m) => m.programmingBlocks)
      .map((p) => p.blockType)
      .filter((type) => !(type in Blockly.Blocks));
    expect([...new Set(undefinedTypes)]).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES.map((l) => l.code))('translates every default text in %s', (code) => {
    const unresolved = toolboxBlocks(code).filter(({ block }) =>
      JSON.stringify(block).includes('%{BKY_'),
    );
    expect(unresolved.map(({ robot, block }) => `${robot}: ${String(block.type)}`)).toEqual([]);
  });

  it('shows the default texts in the UI language', () => {
    expect(joinText('en')).toBe('Hello');
    expect(joinText('de')).toBe('Hallo');
  });

  it('gives defaults only to inputs and fields that exist', () => {
    const ws = new Blockly.Workspace();
    const failures: string[] = [];
    for (const { robot, block } of toolboxBlocks('en')) {
      const { kind: _kind, type, ...rest } = block;
      if (typeof type !== 'string') throw new Error(`${robot}: toolbox block without a type`);
      const state: Blockly.serialization.blocks.State = { ...rest, type };
      // The robot's own variant of the block, as its editor has it.
      setBlocklyRobotSource(() => getRequiredPlatformManifest(robot));
      try {
        // Loading throws for an input that the block does not have.
        Blockly.serialization.blocks.append(state, ws);
      } catch (error) {
        failures.push(`${robot}: ${type}: ${String(error)}`);
      }
    }
    setBlocklyRobotSource(() => undefined);
    expect(failures).toEqual([]);
  });
});
