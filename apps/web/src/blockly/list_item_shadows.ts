/** The shadows of the items of typed lists, which follow the list's element type. */
import type { DataType } from '@edulab/protocol';
import * as Blockly from 'blockly';

/** The element type of a list as the list blocks' type field stores it, e.g. `IMAGE`. */
export type ListItemType = ElementType<DataType>;

// Generic, so the condition applies to each data type of the union.
type ElementType<T> = T extends `Array_${infer E}` ? Uppercase<E> : never;

/** The shadow of an item per list type: an empty or neutral value of that type. */
const LIST_ITEM_SHADOWS: Record<ListItemType, Blockly.serialization.blocks.State | null> = {
  NUMBER: { type: 'math_number', fields: { NUM: 0 } },
  BOOLEAN: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } },
  STRING: { type: 'text', fields: { TEXT: '' } },
  COLOUR: { type: 'robColour_picker' },
  IMAGE: { type: 'mbedImage_image' },
  // A connection only comes from connecting to a robot, so there is no value to suggest.
  CONNECTION: null,
};

/** A new list block has this many items. */
export const DEFAULT_LIST_ITEMS = 2;

/** A new list of the type, whose items show the type's shadow. */
export function newListState(listType: ListItemType): Blockly.serialization.blocks.State {
  const shadow = LIST_ITEM_SHADOWS[listType];
  const state: Blockly.serialization.blocks.State = {
    type: 'robLists_create_with',
    fields: { LIST_TYPE: listType },
  };
  if (shadow) {
    state.inputs = Object.fromEntries(
      Array.from({ length: DEFAULT_LIST_ITEMS }, (_, i) => [`ADD${i}`, { shadow }]),
    );
  }
  return state;
}

function isListItemType(type: string): type is ListItemType {
  return Object.hasOwn(LIST_ITEM_SHADOWS, type);
}

/** The item shadow for a list block's type, or `undefined` if it has no list type or an unknown one. */
function listItemShadow(
  block: Blockly.Block,
): Blockly.serialization.blocks.State | null | undefined {
  const type: unknown = block.getField('LIST_TYPE') ? block.getFieldValue('LIST_TYPE') : undefined;
  // Legacy programs may hold types this lab doesn't know; their items are left alone.
  return typeof type === 'string' && isListItemType(type) ? LIST_ITEM_SHADOWS[type] : undefined;
}

/** The connections of a list block's items: the inputs `ADD<i>` of a list, `ITEM` of a repetition. */
function listItemConnections(block: Blockly.Block): Blockly.Connection[] {
  return block.inputList
    .filter((input) => /^ADD\d+$/.test(input.name) || input.name === 'ITEM')
    .flatMap((input) => (input.connection ? [input.connection] : []));
}

/** Gives a new item input of a list block the shadow of the list's type. */
export function addListItemShadow(block: Blockly.Block, inputName: string): void {
  const shadow = listItemShadow(block);
  if (shadow) block.getInput(inputName)?.connection?.setShadowState(shadow);
}

/** Replaces the shadows of a list block's items when its type changes; plugged-in blocks stay. */
export function syncListItemShadows(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  if (!(e instanceof Blockly.Events.BlockChange) || this.isInFlyout) return;
  if (e.blockId !== this.id || e.element !== 'field' || e.name !== 'LIST_TYPE') return;
  const shadow = listItemShadow(this);
  if (shadow === undefined) return;
  // Shadows are not recorded for undo, so this also runs for the changes of undo and redo.
  const previousGroup = Blockly.Events.getGroup();
  // Same group as the type change, so one undo reverts both.
  if (e.group) Blockly.Events.setGroup(e.group);
  try {
    for (const connection of listItemConnections(this)) connection.setShadowState(shadow);
  } finally {
    Blockly.Events.setGroup(previousGroup);
  }
}
