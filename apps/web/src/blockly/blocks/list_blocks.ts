import { STANDARD_CATEGORY_COLORS } from '../category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** Blockly JSON definitions of the blocks for lists. */
export const LIST_BLOCKS: NepoBlockJson[] = [
  // LISTS blocks
  {
    type: 'robLists_create_with',
    // The item inputs `ADD<i>` are added by the `edu_list_items` mutator.
    message0: '%{BKY_LISTS_CREATE_TITLE} %1',
    args0: [{ type: 'field_list_type', name: 'LIST_TYPE' }],
    output: 'Array',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
    mutator: 'edu_list_items',
    extensions: ['edu_list_item_shadows'],
  },
  {
    type: 'robLists_repeat',
    message0: '%{BKY_LISTS_REPEAT_TYPED_TITLE}',
    args0: [
      { type: 'field_list_type', name: 'LIST_TYPE' },
      { type: 'input_value', name: 'ITEM' },
      { type: 'input_value', name: 'NUM', check: 'Number' },
    ],
    output: 'Array',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
    extensions: ['edu_list_item_shadows'],
  },
  {
    type: 'robLists_length',
    message0: '%{BKY_LISTS_LENGTH_TITLE}',
    args0: [{ type: 'input_value', name: 'VALUE', check: 'Array' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
  {
    type: 'robLists_isEmpty',
    message0: '%{BKY_LISTS_ISEMPTY_TITLE}',
    args0: [{ type: 'input_value', name: 'VALUE', check: 'Array' }],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
  {
    type: 'robLists_indexOf',
    message0: '%{BKY_LISTS_INDEX_OF_INPUT_IN_LIST} %1 %2 %3',
    args0: [
      { type: 'input_value', name: 'VALUE', check: 'Array' },
      {
        type: 'field_dropdown',
        name: 'END',
        options: [
          ['%{BKY_LISTS_INDEX_OF_FIRST}', 'FIRST'],
          ['%{BKY_LISTS_INDEX_OF_LAST}', 'LAST'],
        ],
      },
      { type: 'input_value', name: 'FIND' },
    ],
    output: 'Number',
    inputsInline: true,
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
  {
    type: 'robLists_getIndex',
    message0: '%{BKY_LISTS_GET_INDEX_INPUT_IN_LIST} %1 %2 %3 %4 %5',
    args0: [
      { type: 'input_value', name: 'VALUE', check: 'Array' },
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_LISTS_GET_INDEX_GET}', 'GET'],
          ['%{BKY_LISTS_GET_INDEX_GET_REMOVE}', 'GET_REMOVE'],
          ['%{BKY_LISTS_GET_INDEX_REMOVE}', 'REMOVE'],
        ],
      },
      {
        type: 'field_dropdown',
        name: 'WHERE',
        options: [
          ['%{BKY_LISTS_GET_INDEX_FROM_START}', 'FROM_START'],
          ['%{BKY_LISTS_GET_INDEX_FROM_END}', 'FROM_END'],
          ['%{BKY_LISTS_GET_INDEX_FIRST}', 'FIRST'],
          ['%{BKY_LISTS_GET_INDEX_LAST}', 'LAST'],
        ],
      },
      // The position stays on its own input, so hiding the index input keeps it.
      { type: 'input_dummy' },
      { type: 'input_value', name: 'AT', check: 'Number' },
    ],
    output: null,
    inputsInline: true,
    colour: STANDARD_CATEGORY_COLORS.LISTS,
    mutator: 'edu_list_get_mode',
    extensions: ['edu_list_index_inputs'],
  },
  {
    type: 'robLists_setIndex',
    message0:
      '%{BKY_LISTS_SET_INDEX_INPUT_IN_LIST} %1 %2 %3 %4 %5 %{BKY_LISTS_SET_INDEX_INPUT_TO} %6',
    args0: [
      { type: 'input_value', name: 'LIST', check: 'Array' },
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_LISTS_SET_INDEX_SET}', 'SET'],
          ['%{BKY_LISTS_SET_INDEX_INSERT}', 'INSERT'],
        ],
      },
      {
        type: 'field_dropdown',
        name: 'WHERE',
        options: [
          ['%{BKY_LISTS_GET_INDEX_FROM_START}', 'FROM_START'],
          ['%{BKY_LISTS_GET_INDEX_FROM_END}', 'FROM_END'],
          ['%{BKY_LISTS_GET_INDEX_FIRST}', 'FIRST'],
          ['%{BKY_LISTS_GET_INDEX_LAST}', 'LAST'],
        ],
      },
      // The position stays on its own input, so hiding the index input keeps it.
      { type: 'input_dummy' },
      { type: 'input_value', name: 'AT', check: 'Number' },
      { type: 'input_value', name: 'TO' },
    ],
    previousStatement: null,
    nextStatement: null,
    inputsInline: true,
    colour: STANDARD_CATEGORY_COLORS.LISTS,
    extensions: ['edu_list_index_inputs'],
  },
  {
    type: 'robLists_getSublist',
    message0:
      '%{BKY_LISTS_GET_SUBLIST_INPUT_IN_LIST} %1 %2 %3 %4 %5 %6 %7 %{BKY_LISTS_GET_SUBLIST_TAIL}',
    args0: [
      { type: 'input_value', name: 'LIST', check: 'Array' },
      {
        type: 'field_dropdown',
        name: 'WHERE1',
        options: [
          ['%{BKY_LISTS_GET_SUBLIST_START_FROM_START}', 'FROM_START'],
          ['%{BKY_LISTS_GET_SUBLIST_START_FROM_END}', 'FROM_END'],
          ['%{BKY_LISTS_GET_SUBLIST_START_FIRST}', 'FIRST'],
        ],
      },
      // The position stays on its own input, so hiding the index input keeps it.
      { type: 'input_dummy' },
      { type: 'input_value', name: 'AT1', check: 'Number' },
      {
        type: 'field_dropdown',
        name: 'WHERE2',
        options: [
          ['%{BKY_LISTS_GET_SUBLIST_END_FROM_START}', 'FROM_START'],
          ['%{BKY_LISTS_GET_SUBLIST_END_FROM_END}', 'FROM_END'],
          ['%{BKY_LISTS_GET_SUBLIST_END_LAST}', 'LAST'],
        ],
      },
      { type: 'input_dummy' },
      { type: 'input_value', name: 'AT2', check: 'Number' },
    ],
    output: 'Array',
    inputsInline: true,
    tooltip: '%{BKY_LISTS_GET_SUBLIST_TOOLTIP}',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
    extensions: ['edu_list_index_inputs'],
  },
];
