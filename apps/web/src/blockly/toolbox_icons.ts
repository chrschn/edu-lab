/** Icons of the toolbox categories and subcategories. */
import { StandardCategorySchema } from '@edulab/protocol';
import type { StandardCategory } from '@edulab/protocol';
import type { IconName } from '../icons/icons.js';

const STANDARD_CATEGORY_ICONS: Record<StandardCategory, IconName> = {
  ACTION: 'catAction',
  SENSORS: 'catSensors',
  CONTROL: 'catControl',
  LOGIC: 'catLogic',
  MATH: 'catMath',
  TEXT: 'catText',
  LISTS: 'catLists',
  COLOUR: 'catColour',
  IMAGE: 'image',
  VARIABLES: 'catVariables',
  FUNCTIONS: 'catFunctions',
  MESSAGES: 'catMessages',
  NETWORK: 'catNetwork',
  PIN: 'catPin',
  NN: 'catNn',
};

/** Icons of the subcategories that `BlockPlacement`s of the manifests use. */
export const SUBCATEGORY_ICONS: ReadonlyMap<string, IconName> = new Map<string, IconName>([
  ['DRIVE', 'subDrive'],
  ['MOVE', 'subMove'],
  ['DISPLAY', 'subDisplay'],
  ['LIGHTS', 'subLights'],
  ['SOUND', 'subSound'],
  ['PIN', 'catPin'],
  ['LOOPS', 'subLoops'],
  ['DECISIONS', 'subDecisions'],
  ['WAIT', 'subWait'],
]);

/** The icon of a category. */
export function categoryIcon(categoryId: string): IconName {
  const standard = StandardCategorySchema.safeParse(categoryId);
  // Custom categories of robots and extensions share one icon.
  return standard.success ? STANDARD_CATEGORY_ICONS[standard.data] : 'catCustom';
}

/** The icon of a subcategory. */
export function subcategoryIcon(subcategory: string, categoryId: string): IconName {
  // A subcategory without an icon of its own uses that of its category.
  return SUBCATEGORY_ICONS.get(subcategory.toUpperCase()) ?? categoryIcon(categoryId);
}
