import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import { loadLocale } from '@edulab/i18n';
import type { CustomCategoryDef } from '@edulab/protocol';
import { beforeAll, describe, expect, it } from 'vitest';
import { categoryColour, categoryName, subcategoryName } from '../blockly/toolbox_category_info.js';

const CUSTOM: CustomCategoryDef[] = [
  { id: 'ROVER', nameI18nKey: 'TOOLBOX_ACTION', colour: '#123456', order: 100 },
];

describe('toolbox category info', () => {
  beforeAll(() => loadLocale('de'));

  it('gives standard and custom categories their colour', () => {
    expect(categoryColour('CONTROL', CUSTOM)).toBe(STANDARD_CATEGORY_COLORS.CONTROL);
    expect(categoryColour('ROVER', CUSTOM)).toBe('#123456');
  });

  it('names categories and subcategories in the locale', () => {
    expect(categoryName('ACTION', [], 'de')).toBe('Aktion');
    expect(categoryName('ROVER', CUSTOM, 'de')).toBe('Aktion');
    expect(subcategoryName('DRIVE', 'de')).toBe('Fahren');
  });
});
