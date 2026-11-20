/** Colours of the standard toolbox categories, for Blockly and as CSS custom properties. */
import type { StandardCategory } from '@edulab/protocol';
import { StandardCategorySchema } from '@edulab/protocol';

/** Colours of the standard categories. */
export const STANDARD_CATEGORY_COLORS: Record<StandardCategory, string> = {
  ACTION: '#F29400',
  SENSORS: '#8FA402',
  CONTROL: '#EB6A0A',
  LOGIC: '#33B8CA',
  MATH: '#005A94',
  TEXT: '#BACC1E',
  LISTS: '#39378B',
  COLOUR: '#EBC300',
  IMAGE: '#DF01D7',
  VARIABLES: '#9085BA',
  FUNCTIONS: '#179C7D',
  MESSAGES: '#E4003B',
  NETWORK: '#DF01D7',
  PIN: '#8FA402',
  NN: '#00B6AC',
};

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
