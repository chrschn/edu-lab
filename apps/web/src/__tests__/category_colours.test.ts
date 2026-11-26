// @vitest-environment jsdom
import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import { StandardCategorySchema } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { applyCategoryColourTokens, categoryColourProperty } from '../blockly/category_colours.js';

describe('category colours', () => {
  it('sets a --edu-block-<category> custom property for every standard category', () => {
    const root = document.createElement('div');
    applyCategoryColourTokens(root);

    expect(root.style.getPropertyValue('--edu-block-functions')).toBe('#179C7D');
    for (const category of StandardCategorySchema.options) {
      expect(root.style.getPropertyValue(categoryColourProperty(category))).toBe(
        STANDARD_CATEGORY_COLORS[category],
      );
    }
  });
});
