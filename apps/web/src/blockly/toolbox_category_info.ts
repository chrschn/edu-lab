/** Colours and names of the toolbox categories and subcategories. */
import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import { t } from '@edulab/i18n';
import { StandardCategorySchema } from '@edulab/protocol';
import type { CustomCategoryDef } from '@edulab/protocol';

/** The colour of a category without one of its own. */
const FALLBACK_COLOUR = '#33B8CA';

/** The colour of a standard category, or of a robot's or extension's custom one. */
export function categoryColour(
  categoryId: string,
  customCategories: readonly CustomCategoryDef[],
): string {
  const standard = StandardCategorySchema.safeParse(categoryId);
  if (standard.success) return STANDARD_CATEGORY_COLORS[standard.data];
  return customCategories.find((c) => c.id === categoryId)?.colour ?? FALLBACK_COLOUR;
}

/** The toolbox's name of a category in the locale. */
export function categoryName(
  categoryId: string,
  customCategories: readonly CustomCategoryDef[],
  locale: string,
): string {
  const custom = customCategories.find((c) => c.id === categoryId);
  return t(custom?.nameI18nKey ?? `TOOLBOX_${categoryId}`, undefined, locale);
}

/** The toolbox's name of a subcategory in the locale. */
export function subcategoryName(subcategory: string, locale: string): string {
  return t(`SUBCATEGORY_${subcategory.toUpperCase()}`, undefined, locale);
}
