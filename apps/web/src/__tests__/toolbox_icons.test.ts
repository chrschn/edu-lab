import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { buildDynamicBlocklyToolbox } from '../blockly/toolbox_builder.js';
import { SUBCATEGORY_ICONS } from '../blockly/toolbox_icons.js';
import { isIconName } from '../icons/icons.js';

/** The categories of toolbox items, including nested subcategories. */
function categoriesOf(items: readonly unknown[]): Array<Record<string, unknown>> {
  return items.flatMap((item) => {
    if (typeof item !== 'object' || item === null || !('kind' in item)) return [];
    if (item.kind !== 'category') return [];
    const nested = 'contents' in item && Array.isArray(item.contents) ? item.contents : [];
    return [item as Record<string, unknown>, ...categoriesOf(nested)];
  });
}

describe('toolbox icons', () => {
  it('has an own icon for every subcategory used by a robot', () => {
    const subcategories = new Set(
      ALL_ROBOT_PLATFORMS.flatMap((m) => m.programmingBlocks.flatMap((p) => p.subcategory ?? [])),
    );
    for (const subcategory of subcategories) {
      expect(SUBCATEGORY_ICONS.has(subcategory), subcategory).toBe(true);
    }
  });

  it('gives every category of every robot an existing icon', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const config = manifest.presetConfigurations[0].configuration;
      const toolbox = buildDynamicBlocklyToolbox(
        manifest,
        config,
        'expert',
        manifest.supportedExtensions,
        [],
        'en',
      );
      for (const category of categoriesOf(toolbox.contents)) {
        const icon = category.eduIcon;
        expect(
          typeof icon === 'string' && isIconName(icon),
          `${manifest.id}: ${String(category.name)}`,
        ).toBe(true);
      }
    }
  });
});
