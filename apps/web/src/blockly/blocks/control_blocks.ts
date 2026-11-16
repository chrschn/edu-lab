import { STANDARD_CATEGORY_COLORS } from '../category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** Blockly JSON definitions of the blocks for control flow: decisions, loops and waiting. */
export const CONTROL_BLOCKS: NepoBlockJson[] = [
  // CONTROL > DECISIONS blocks
  {
    type: 'robControls_if',
    message0: '%{BKY_CONTROLS_IF_MSG_IF} %1 %{BKY_CONTROLS_IF_MSG_THEN} %2',
    args0: [
      { type: 'input_value', name: 'IF0', check: 'Boolean' },
      { type: 'input_statement', name: 'DO0' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  {
    type: 'robControls_ifElse',
    message0:
      '%{BKY_CONTROLS_IF_MSG_IF} %1 %{BKY_CONTROLS_IF_MSG_THEN} %2 %{BKY_CONTROLS_IF_MSG_ELSE} %3',
    args0: [
      { type: 'input_value', name: 'IF0', check: 'Boolean' },
      { type: 'input_statement', name: 'DO0' },
      { type: 'input_statement', name: 'ELSE' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  // CONTROL > LOOPS blocks
  {
    type: 'robControls_loopForever',
    message0: '%{BKY_LOOP_FOREVER} %1 %2',
    args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  {
    type: 'robControls_for',
    message0: '%{BKY_CONTROLS_FOR_TITLE} %{BKY_CONTROLS_REPEAT_INPUT_DO} %5',
    args0: [
      { type: 'field_input', name: 'VAR', text: 'i' },
      { type: 'input_value', name: 'FROM', check: 'Number' },
      { type: 'input_value', name: 'TO', check: 'Number' },
      { type: 'input_value', name: 'BY', check: 'Number' },
      { type: 'input_statement', name: 'DO' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  {
    type: 'robControls_forEach',
    message0: '%{BKY_CONTROLS_FOREACH_TYPED_TITLE} %{BKY_CONTROLS_REPEAT_INPUT_DO} %4',
    args0: [
      {
        type: 'field_dropdown',
        name: 'TYPE',
        options: [
          ['%{BKY_VARIABLES_TYPE_NUMBER}', 'NUMBER'],
          ['%{BKY_VARIABLES_TYPE_STRING}', 'STRING'],
          ['%{BKY_VARIABLES_TYPE_BOOLEAN}', 'BOOLEAN'],
        ],
      },
      { type: 'field_input', name: 'VAR', text: 'item' },
      { type: 'input_value', name: 'LIST' },
      { type: 'input_statement', name: 'DO' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  // CONTROL > WAIT blocks
  {
    type: 'robControls_wait_time',
    message0: '%{BKY_WAIT} %1',
    args0: [{ type: 'input_value', name: 'WAIT', check: 'Number' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  {
    type: 'robControls_wait',
    message0: '%{BKY_WAIT_UNTIL} %1 %{BKY_CONTROLS_REPEAT_INPUT_DO} %2',
    args0: [
      { type: 'input_value', name: 'WAIT0', check: 'Boolean' },
      { type: 'input_statement', name: 'DO0' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
  {
    type: 'robControls_wait_for',
    message0: '%{BKY_WAIT_UNTIL} %1',
    args0: [{ type: 'input_value', name: 'WAIT0', check: 'Boolean' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.CONTROL,
  },
];
