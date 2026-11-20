/** Toolbox categories drawn as buttons in their colour, with an icon. */
import * as Blockly from 'blockly';
import { createIconSvg, isIconName } from '../icons/icons.js';
import type { IconName } from '../icons/icons.js';

/** The icon named by the category's `eduIcon` (see `toolboxCategory`), or the custom one. */
function iconOf(categoryDef: Blockly.utils.toolbox.CategoryInfo): IconName {
  const icon = 'eduIcon' in categoryDef ? categoryDef.eduIcon : undefined;
  return typeof icon === 'string' && isIconName(icon) ? icon : 'catCustom';
}

/** The category's icon, in a `<span>` as Blockly expects. */
function createCategoryIcon(categoryDef: Blockly.utils.toolbox.CategoryInfo): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'edu-toolbox-icon';
  span.append(createIconSvg(iconOf(categoryDef)));
  return span;
}

/** Fills the row with the category colour. */
function styleRow(row: HTMLDivElement, colour: string, level: number): void {
  // Subcategories are indented by CSS, not by Blockly's padding.
  row.style.removeProperty('padding-left');
  row.style.removeProperty('padding-right');
  row.style.setProperty('--edu-category-colour', colour);
  row.classList.toggle('edu-subcategory', level > 0);
}

/** A category with blocks or a dynamic flyout. */
class EduToolboxCategory extends Blockly.ToolboxCategory {
  override createDom_(): HTMLDivElement {
    const div = super.createDom_();
    // Names the button where the compact toolbox shows only its icon.
    this.rowDiv_?.setAttribute('title', this.name_);
    return div;
  }

  protected override createIconDom_(): HTMLSpanElement {
    return createCategoryIcon(this.toolboxItemDef_);
  }

  protected override addColourBorder_(colour: string): void {
    if (this.rowDiv_) styleRow(this.rowDiv_, colour, this.getLevel());
  }
}

/** A category with subcategories, with a chevron that turns while it is expanded. */
class EduCollapsibleToolboxCategory extends Blockly.CollapsibleToolboxCategory {
  override createDom_(): HTMLDivElement {
    const div = super.createDom_();
    this.rowContents_?.append(createIconSvg('chevronDown', 'edu-icon edu-toolbox-chevron'));
    this.rowDiv_?.setAttribute('title', this.name_);
    return div;
  }

  override createIconDom_(): HTMLSpanElement {
    return createCategoryIcon(this.toolboxItemDef_);
  }

  protected override addColourBorder_(colour: string): void {
    if (this.rowDiv_) styleRow(this.rowDiv_, colour, this.getLevel());
  }

  // The expanded state is shown by the chevron (`aria-expanded`), not by switching icon classes.
  protected override openIcon_(): void {}

  protected override closeIcon_(): void {}

  /** Shows the selection only while the category's blocks are in the flyout. */
  override setSelected(isSelected: boolean): void {
    super.setSelected(isSelected && this.getContents().length > 0);
  }
}

/** The stable ID of a category or subcategory across toolbox rebuilds. */
export function toolboxCategoryId(categoryId: string, subcategory?: string): string {
  return subcategory ? `edu-category-${categoryId}-${subcategory}` : `edu-category-${categoryId}`;
}

/** Replaces the toolbox and keeps its open category open, if it still exists. */
export function updateToolboxKeepingSelection(
  ws: Blockly.WorkspaceSvg,
  toolboxDef: Blockly.utils.toolbox.ToolboxInfo,
): void {
  const toolbox = ws.getToolbox();
  if (!(toolbox instanceof Blockly.Toolbox)) {
    ws.updateToolbox(toolboxDef);
    return;
  }
  const selectedId = toolbox.getSelectedItem()?.getId();
  toolbox.clearSelection();
  ws.updateToolbox(toolboxDef);

  const item = selectedId ? toolbox.getToolboxItemById(selectedId) : null;
  if (!item?.isSelectable()) return;
  for (let parent = item.getParent(); parent; parent = parent.getParent()) {
    if (parent instanceof Blockly.CollapsibleToolboxCategory) parent.setExpanded(true);
  }
  if (item instanceof Blockly.CollapsibleToolboxCategory) item.setExpanded(true);
  toolbox.setSelectedItem(item);
}

/** Makes every toolbox draw its categories as {@link EduToolboxCategory} buttons. */
export function registerToolboxCategories(): void {
  const { TOOLBOX_ITEM } = Blockly.registry.Type;
  Blockly.registry.register(
    TOOLBOX_ITEM,
    Blockly.ToolboxCategory.registrationName,
    EduToolboxCategory,
    true,
  );
  Blockly.registry.register(
    TOOLBOX_ITEM,
    Blockly.CollapsibleToolboxCategory.registrationName,
    EduCollapsibleToolboxCategory,
    true,
  );
}
