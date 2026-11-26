/** The standard category colours as CSS custom properties. */
import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import type { StandardCategory } from '@edulab/protocol';
import { StandardCategorySchema } from '@edulab/protocol';

/** Prefix of the CSS custom properties holding the category colours. */
const CATEGORY_COLOUR_PROPERTY_PREFIX = '--edu-block-';

/** Name of the CSS custom property holding a category's colour, e.g. `--edu-block-functions`. */
export function categoryColourProperty(
  category: StandardCategory,
): `${typeof CATEGORY_COLOUR_PROPERTY_PREFIX}${string}` {
  return `${CATEGORY_COLOUR_PROPERTY_PREFIX}${category.toLowerCase()}`;
}

/** Sets a `--edu-block-<category>` custom property on `root` for every standard category. */
export function applyCategoryColourTokens(root: HTMLElement = document.documentElement): void {
  for (const category of StandardCategorySchema.options) {
    root.style.setProperty(categoryColourProperty(category), STANDARD_CATEGORY_COLORS[category]);
  }
}
