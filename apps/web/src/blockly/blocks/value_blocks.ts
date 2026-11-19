import { STANDARD_CATEGORY_COLORS } from '../category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** Blockly JSON definitions of the blocks for text and colour values. */
export const VALUE_BLOCKS: NepoBlockJson[] = [
  // TEXT blocks
  {
    type: 'robText_join',
    // The item inputs `ADD<i>` are added by the `edu_list_items` mutator.
    message0: '%{BKY_TEXT_JOIN_TITLE_CREATEWITH}',
    output: 'String',
    colour: STANDARD_CATEGORY_COLORS.TEXT,
    mutator: 'edu_list_items',
  },
  // COLOUR blocks
  {
    type: 'robColour_picker',
    message0: '%1',
    args0: [{ type: 'field_colour', name: 'COLOUR', colour: '#ff0000' }],
    output: 'Colour',
    colour: STANDARD_CATEGORY_COLORS.COLOUR,
  },
  {
    type: 'robColour_rgb',
    message0:
      '%{BKY_COLOUR_RGB_TITLE} %{BKY_COLOUR_RGB_RED} %1 %{BKY_COLOUR_RGB_GREEN} %2 %{BKY_COLOUR_RGB_BLUE} %3',
    args0: [
      { type: 'input_value', name: 'RED', check: 'Number' },
      { type: 'input_value', name: 'GREEN', check: 'Number' },
      { type: 'input_value', name: 'BLUE', check: 'Number' },
    ],
    output: 'Colour',
    colour: STANDARD_CATEGORY_COLORS.COLOUR,
  },
];
