import { closestColour } from '@edulab/platforms';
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
  {
    type: 'text_cast_string_toNumber',
    message0: '%{BKY_TEXT_CAST_STRING_TONUMBER}',
    args0: [{ type: 'input_value', name: 'VALUE', check: 'String' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.TEXT,
    tooltip: '%{BKY_TEXT_CAST_STRING_TONUMBER_TOOLTIP}',
  },
  {
    type: 'text_cast_char_toNumber',
    message0: '%{BKY_TEXT_CAST_CHAR_TONUMBER}',
    args0: [
      { type: 'input_value', name: 'VALUE', check: 'String' },
      { type: 'input_value', name: 'AT', check: 'Number' },
    ],
    output: 'Number',
    inputsInline: true,
    colour: STANDARD_CATEGORY_COLORS.TEXT,
    tooltip: '%{BKY_TEXT_CAST_CHAR_TONUMBER_TOOLTIP}',
  },
  // MATH casts
  {
    type: 'math_cast_toString',
    message0: '%{BKY_MATH_CAST_TOSTRING}',
    args0: [{ type: 'input_value', name: 'VALUE', check: 'Number' }],
    output: 'String',
    colour: STANDARD_CATEGORY_COLORS.MATH,
    tooltip: '%{BKY_MATH_CAST_TOSTRING_TOOLTIP}',
  },
  {
    type: 'math_cast_toChar',
    message0: '%{BKY_MATH_CAST_TOCHAR}',
    args0: [{ type: 'input_value', name: 'VALUE', check: 'Number' }],
    output: 'String',
    colour: STANDARD_CATEGORY_COLORS.MATH,
    tooltip: '%{BKY_MATH_CAST_TOCHAR_TOOLTIP}',
  },
  // COLOUR blocks; `colourPickerBlock` adds the colour picker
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
    inputsInline: true,
    colour: STANDARD_CATEGORY_COLORS.COLOUR,
  },
];

/** The colour a new colour block shows, if the robot can use it. */
const DEFAULT_COLOUR = '#ff0000';

/** The colour block, whose picker offers only `colours` (hex) if given, and any colour otherwise. */
export function colourPickerBlock(colours?: readonly string[]): NepoBlockJson {
  const options = colours?.map((colour) => colour.toLowerCase());
  return {
    type: 'robColour_picker',
    message0: '%1',
    args0: [
      {
        type: 'field_colour',
        name: 'COLOUR',
        colour: options ? closestColour(DEFAULT_COLOUR, options) : DEFAULT_COLOUR,
        ...(options && { colourOptions: options, columns: Math.min(options.length, 4) }),
      },
    ],
    output: 'Colour',
    colour: STANDARD_CATEGORY_COLORS.COLOUR,
  };
}
