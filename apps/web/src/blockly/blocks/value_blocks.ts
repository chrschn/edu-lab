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

/** The colour of `options` nearest to `target`, all as `#rrggbb`. */
export function closestColour(target: string, options: readonly string[]): string {
  const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [r, g, b] = rgb(target);
  const distance = (hex: string) => {
    const [r2, g2, b2] = rgb(hex);
    return (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
  };
  return options.reduce((best, option) => (distance(option) < distance(best) ? option : best));
}
