/** Block search: finds the toolbox blocks whose localized field texts match a query. */
import * as Blockly from 'blockly';
import { flyoutLabel } from './blockly_typing.js';

type ToolboxItem = Blockly.utils.toolbox.ToolboxItemInfo;
type BlockInfo = Blockly.utils.toolbox.BlockInfo;
type FlyoutItems = Blockly.utils.toolbox.FlyoutItemInfoArray;

/** CSS class of the category headings in the result flyout. */
const SECTION_LABEL_CLASS = 'edu-search-section';

/** Separates a category and its subcategory in the headings. */
const SECTION_SEPARATOR = ' › ';

/** Block texts by toolbox entry. */
const textCache = new WeakMap<BlockInfo, string>();

const isBlockInfo = (item: ToolboxItem): item is BlockInfo => item.kind.toLowerCase() === 'block';

/** Lower case without diacritics, so that "uber" finds "Über". */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The texts of the block's own visible fields, without its child blocks. */
function ownText(block: Blockly.Block): string {
  return block.inputList
    .flatMap((input) => input.fieldRow.filter((f) => f.isVisible()).map((f) => f.getText()))
    .join(' ');
}

/** The normalized text of a toolbox block, created in `ws` to read its fields. */
function blockText(info: BlockInfo, ws: Blockly.Workspace): string {
  const cached = textCache.get(info);
  if (cached !== undefined) return cached;
  let text = '';
  if (info.type) {
    const extraState: unknown = info.extraState;
    const state: Blockly.serialization.blocks.State = {
      type: info.type,
      ...(info.fields && { fields: info.fields }),
      ...(info.inputs && { inputs: info.inputs }),
      ...(extraState !== undefined && { extraState }),
    };
    try {
      text = normalize(ownText(Blockly.serialization.blocks.append(state, ws)));
    } catch {
      // A block that cannot be created is not found, but still offered by its category.
    }
  }
  textCache.set(info, text);
  return text;
}

/** The name of a category, or `''` for other toolbox items. */
function categoryName(item: ToolboxItem): string {
  return 'name' in item && typeof item.name === 'string' ? item.name : '';
}

/** The toolbox blocks matching `query`, grouped by (sub)category. */
export function searchToolbox(
  toolbox: Blockly.utils.toolbox.ToolboxInfo,
  query: string,
  dynamicContents: (custom: string) => FlyoutItems,
): FlyoutItems {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const results: FlyoutItems = [];
  const ws = new Blockly.Workspace();
  Blockly.Events.disable();
  try {
    // A block matches if its text contains every word of the query.
    const matches = (info: BlockInfo) => {
      const text = blockText(info, ws);
      return words.every((w) => text.includes(w));
    };
    // In toolbox order: a category's own blocks under its heading, then its subcategories.
    const visit = (category: ToolboxItem, path: readonly string[]) => {
      const name = categoryName(category);
      const heading = name ? [...path, name] : path;
      const contents: readonly ToolboxItem[] =
        'custom' in category
          ? dynamicContents(category.custom)
          : 'contents' in category
            ? category.contents
            : [];
      const found = contents.filter(isBlockInfo).filter(matches);
      if (found.length > 0) {
        results.push(flyoutLabel(heading.join(SECTION_SEPARATOR), SECTION_LABEL_CLASS));
        results.push(...found);
      }
      for (const item of contents) {
        if (item.kind.toLowerCase() === 'category') visit(item, heading);
      }
    };
    for (const item of toolbox.contents) {
      if (item.kind.toLowerCase() === 'category') visit(item, []);
    }
  } finally {
    Blockly.Events.enable();
    ws.dispose();
  }
  return results;
}
