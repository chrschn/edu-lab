import { STANDARD_CATEGORY_COLORS } from '../category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** Blockly JSON definitions of the blocks for lists. */
export const LIST_BLOCKS: NepoBlockJson[] = [
  // LISTS blocks
  {
    type: 'robLists_create_with',
    message0: '%{BKY_LISTS_CREATE_TITLE} %1 %2 %3',
    args0: [
      {
        type: 'field_dropdown',
        name: 'LIST_TYPE',
        options: [
          ['%{BKY_VARIABLES_TYPE_NUMBER}', 'NUMBER'],
          ['%{BKY_VARIABLES_TYPE_STRING}', 'STRING'],
          ['%{BKY_VARIABLES_TYPE_BOOLEAN}', 'BOOLEAN'],
        ],
      },
      { type: 'input_value', name: 'ADD0' },
      { type: 'input_value', name: 'ADD1' },
    ],
    output: 'Array',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
  {
    type: 'robLists_repeat',
    message0: '%{BKY_LISTS_REPEAT_TITLE}',
    args0: [
      { type: 'input_value', name: 'ITEM' },
      { type: 'input_value', name: 'NUM', check: 'Number' },
    ],
    output: 'Array',
    colour: STANDARD_CATEGORY_COLORS.LISTS,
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
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
  {
    type: 'robLists_getIndex',
    message0: '%{BKY_LISTS_GET_INDEX_INPUT_IN_LIST} %1 %2 %3 %4',
    args0: [
      { type: 'input_value', name: 'VALUE', check: 'Array' },
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_LISTS_GET_INDEX_GET}', 'GET'],
          ['%{BKY_LISTS_GET_INDEX_GET_REMOVE}', 'GET_REMOVE'],
        ],
      },
      {
        type: 'field_dropdown',
        name: 'WHERE',
        options: [
          ['%{BKY_LISTS_GET_INDEX_FROM_START}', 'FROM_START'],
          ['%{BKY_LISTS_GET_INDEX_FIRST}', 'FIRST'],
          ['%{BKY_LISTS_GET_INDEX_LAST}', 'LAST'],
        ],
      },
      { type: 'input_value', name: 'AT', check: 'Number' },
    ],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
  {
    type: 'robLists_setIndex',
    message0: '%{BKY_LISTS_SET_INDEX_INPUT_IN_LIST} %1 %2 %3 %4 %{BKY_LISTS_SET_INDEX_INPUT_TO} %5',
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
          ['%{BKY_LISTS_GET_INDEX_FIRST}', 'FIRST'],
          ['%{BKY_LISTS_GET_INDEX_LAST}', 'LAST'],
        ],
      },
      { type: 'input_value', name: 'AT', check: 'Number' },
      { type: 'input_value', name: 'TO' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.LISTS,
  },
];
