import type { MessageKey } from '@edulab/i18n';
import type { BlockAvailabilityRule, BlockPlacement, DataType } from '@edulab/protocol';
import { PREDEFINED_IMAGE_SIZE } from './predefined_images.js';
import type { PredefinedImageName } from './predefined_images.js';

// Shadow blocks for `BlockPlacement.defaultInputs`.
const num = (value: number) => ({ shadow: { type: 'math_number', fields: { NUM: value } } });
// A Blockly message reference, which the toolbox replaces with the text in the UI language.
const text = (key: MessageKey) => ({
  shadow: { type: 'text', fields: { TEXT: `%{BKY_${key}}` } },
});
const SOUND_OUTPUT: BlockAvailabilityRule = {
  kind: 'requiresComponent',
  componentTypes: ['BUZZER', 'SPEAKER'],
  minCount: 1,
};
const colour = (hex: string) => ({ shadow: { type: 'robColour_picker', fields: { COLOUR: hex } } });

/**
 * Names of palette colours: the robot's own names where it has them, plain descriptive ones for
 * palettes of free RGB colours. NONE is the "no colour" a colour sensor reads.
 */
export type ColourName =
  | 'NONE'
  | 'OFF'
  | 'BLACK'
  | 'WHITE'
  | 'GREY'
  | 'BROWN'
  | 'RED'
  | 'CORAL'
  | 'ORANGE'
  | 'YELLOW'
  | 'LIGHT_GREEN'
  | 'GREEN'
  | 'FOREST_GREEN'
  | 'SEA_GREEN'
  | 'AQUAMARINE'
  | 'CYAN'
  | 'AZURE'
  | 'STEEL_BLUE'
  | 'CORNFLOWER_BLUE'
  | 'ROYAL_BLUE'
  | 'BLUE'
  | 'VIOLET'
  | 'PURPLE'
  | 'MAGENTA'
  | 'FUCHSIA'
  | 'PINK';

/** The colours the EV3 colour sensor tells apart, in toolbox order, by hex value. */
export const EV3_COLOUR_NAMES = {
  '#585858': 'NONE',
  '#000000': 'BLACK',
  '#0057a6': 'BLUE',
  '#00642e': 'GREEN',
  '#f7d117': 'YELLOW',
  '#b30006': 'RED',
  '#ffffff': 'WHITE',
  '#532115': 'BROWN',
} as const satisfies Record<string, ColourName>;

/** The colours of the SPIKE hub light and colour sensor, in toolbox order, by hex value. */
export const SPIKE_COLOUR_NAMES = {
  '#ebc300': 'NONE',
  '#e701a7': 'MAGENTA',
  '#571cc1': 'VIOLET',
  '#3590f5': 'BLUE',
  '#77e7ff': 'AZURE',
  '#0fcb54': 'CYAN',
  '#0ba845': 'GREEN',
  '#f7f700': 'YELLOW',
  '#faac01': 'ORANGE',
  '#fa010c': 'RED',
  '#000000': 'BLACK',
  '#ffffff': 'WHITE',
} as const satisfies Record<string, ColourName>;
export type SpikeColourName = (typeof SPIKE_COLOUR_NAMES)[keyof typeof SPIKE_COLOUR_NAMES];

/** The colours that the BOOST Color & Distance sensor detects, in the SPIKE palette's shades. */
export const MOVE_COLOUR_NAMES = {
  '#ebc300': 'NONE',
  '#3590f5': 'BLUE',
  '#0ba845': 'GREEN',
  '#f7f700': 'YELLOW',
  '#fa010c': 'RED',
  '#000000': 'BLACK',
  '#ffffff': 'WHITE',
} as const satisfies Record<string, ColourName>;

/** Colour names of each robot family's palette, in toolbox order, by hex value. */
export const COLOUR_NAMES = {
  // Colours of LEDs given as RGB, named by their look.
  standard: {
    '#999999': 'GREY',
    '#cc0000': 'RED',
    '#ff6600': 'ORANGE',
    '#ffcc33': 'YELLOW',
    '#33cc00': 'GREEN',
    '#00cccc': 'CYAN',
    '#3366ff': 'BLUE',
    '#cc33cc': 'MAGENTA',
  },
  bright: {
    '#cc0000': 'RED',
    '#ff6600': 'ORANGE',
    '#ffff00': 'YELLOW',
    '#33cc00': 'GREEN',
    '#33ffff': 'CYAN',
    '#3366ff': 'BLUE',
    '#cc33cc': 'MAGENTA',
    '#ffffff': 'WHITE',
    '#000000': 'BLACK',
  },
  ev3: EV3_COLOUR_NAMES,
  // The legacy lab's names of the Bob3 colours, in which black switches the LEDs off.
  bob3: {
    '#ff0000': 'RED',
    '#0000ff': 'BLUE',
    '#00ff00': 'GREEN',
    '#ffff00': 'YELLOW',
    '#ffffff': 'WHITE',
    '#6633aa': 'VIOLET',
    '#ff0088': 'PURPLE',
    '#00ffff': 'CYAN',
    '#ff8800': 'ORANGE',
    '#ff00ff': 'FUCHSIA',
    '#77ffdd': 'AQUAMARINE',
    '#ff7755': 'CORAL',
    '#6699ee': 'CORNFLOWER_BLUE',
    '#4488aa': 'STEEL_BLUE',
    '#4466ee': 'ROYAL_BLUE',
    '#228822': 'FOREST_GREEN',
    '#55ff99': 'SEA_GREEN',
    '#000000': 'OFF',
  },
  spike: SPIKE_COLOUR_NAMES,
  move: MOVE_COLOUR_NAMES,
  // The colours of the RoboCupJunior simulator's floor, as in the legacy lab.
  rcj: {
    '#ebc300': 'NONE',
    '#33b8ca': 'CYAN',
    '#1e5aa8': 'BLUE',
    '#00852a': 'GREEN',
    '#f7f700': 'YELLOW',
    '#fa010c': 'RED',
    '#000000': 'BLACK',
    '#ffffff': 'WHITE',
  },
  // The legacy lab's names of the WeDo hub light colours.
  wedo: {
    '#ff1493': 'PINK',
    '#800080': 'PURPLE',
    '#4876ff': 'BLUE',
    '#00ffff': 'CYAN',
    '#90ee90': 'LIGHT_GREEN',
    '#008000': 'GREEN',
    '#ffff00': 'YELLOW',
    '#ffa500': 'ORANGE',
    '#ff0000': 'RED',
    '#fffffe': 'WHITE',
  },
} as const satisfies Record<string, Readonly<Record<string, ColourName>>>;

/** Preset colours of the COLOUR toolbox category per robot family. */
export const COLOUR_PALETTES = {
  standard: Object.keys(COLOUR_NAMES.standard),
  bright: Object.keys(COLOUR_NAMES.bright),
  ev3: Object.keys(COLOUR_NAMES.ev3),
  bob3: Object.keys(COLOUR_NAMES.bob3),
  spike: Object.keys(COLOUR_NAMES.spike),
  move: Object.keys(COLOUR_NAMES.move),
  rcj: Object.keys(COLOUR_NAMES.rcj),
  wedo: Object.keys(COLOUR_NAMES.wedo),
} satisfies Record<keyof typeof COLOUR_NAMES, string[]>;

/** The names of the colours of `palette` by hex value, or `undefined` if it is no robot's. */
export function paletteColourNames(
  palette: readonly string[],
): Readonly<Record<string, ColourName>> | undefined {
  return Object.values(COLOUR_NAMES).find((names: Readonly<Record<string, ColourName>>) => {
    const hexes = Object.keys(names);
    return hexes.length === palette.length && palette.every((hex) => hex.toLowerCase() in names);
  });
}

/** Data types of variables, parameters, and return values per robot family. */
export const DATA_TYPES = {
  standard: [
    'Number',
    'Boolean',
    'String',
    'Colour',
    'Array_Number',
    'Array_Boolean',
    'Array_String',
    'Array_Colour',
  ],
  /** Robots with a colour and an image type (Calliope, Joy-Car, mBot, Spike). */
  withImage: [
    'Number',
    'Boolean',
    'String',
    'Colour',
    'Image',
    'Array_Number',
    'Array_Boolean',
    'Array_String',
    'Array_Colour',
    'Array_Image',
  ],
  microbit: [
    'Number',
    'Boolean',
    'String',
    'Image',
    'Array_Number',
    'Array_Boolean',
    'Array_String',
    'Array_Image',
  ],
  /** The EV3 with ev3dev, which connects to other robots over Bluetooth. */
  ev3dev: [
    'Number',
    'Boolean',
    'String',
    'Colour',
    'Connection',
    'Array_Number',
    'Array_Boolean',
    'Array_String',
    'Array_Colour',
    'Array_Connection',
  ],
  bob3: ['Number', 'Boolean', 'Colour'],
  wedo: ['Number', 'Boolean', 'String', 'Colour'],
  edison: ['Number', 'Boolean', 'Array_Number'],
} satisfies Record<string, DataType[]>;

/** The colour of `options` nearest to `target` in RGB, all as `#rrggbb`. */
export function closestColour(target: string, options: readonly string[]): string {
  const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [r, g, b] = rgb(target);
  const distance = (hex: string) => {
    const [r2, g2, b2] = rgb(hex);
    return (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
  };
  return options.reduce((best, option) => (distance(option) < distance(best) ? option : best));
}

/** `value` with the colour of every colour picker shadow in it moved to the closest of `palette`. */
function paletteShadows(value: unknown, palette: readonly string[]): unknown {
  if (Array.isArray(value)) return value.map((item) => paletteShadows(item, palette));
  if (typeof value !== 'object' || value === null) return value;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) result[key] = paletteShadows(item, palette);
  const fields = result['fields'];
  if (result['type'] === 'robColour_picker' && typeof fields === 'object' && fields !== null) {
    const colour: unknown = Reflect.get(fields, 'COLOUR');
    if (typeof colour === 'string') {
      result['fields'] = { ...fields, COLOUR: closestColour(colour, palette) };
    }
  }
  return result;
}

/** `blocks` with the block types at the beginner tier, where the robot offers few others. */
export function atBeginnerTier(
  blocks: BlockPlacement[],
  blockTypes: readonly string[],
): BlockPlacement[] {
  return blocks.map((p) => (blockTypes.includes(p.blockType) ? { ...p, tier: 'beginner' } : p));
}

/** The inputs of the motion blocks that ask for a time with the `timed-motors` feature. */
const TIMED_INPUTS: Readonly<Record<string, string>> = {
  robActions_motorDiff_on_for: 'DISTANCE',
  robActions_motorDiff_turn_for: 'DEGREE',
  robActions_motorDiff_curve_for: 'DISTANCE',
  robActions_motor_on_for: 'VALUE',
};

/** `blocks` with a default time of 500 ms in the motion blocks of robots with `timed-motors`. */
export function withTimedMotors(blocks: BlockPlacement[]): BlockPlacement[] {
  return blocks.map((p) => {
    const input = TIMED_INPUTS[p.blockType];
    return input ? { ...p, defaultInputs: { ...p.defaultInputs, [input]: num(500) } } : p;
  });
}

/** Blocks whose every option is a decimal: trigonometry, constants such as π, random fractions. */
const DECIMAL_BLOCKS: ReadonlySet<string> = new Set([
  'math_trig',
  'math_constant',
  'math_random_float',
]);

/**
 * `blocks` without those that only calculate decimals, for robots with whole numbers only. Blocks
 * with some decimal options stay; validation reports those options.
 */
export function withoutDecimalBlocks(blocks: BlockPlacement[]): BlockPlacement[] {
  return blocks.filter((p) => !DECIMAL_BLOCKS.has(p.blockType));
}

/** Blocks outside the TEXT and LISTS categories that print or take lists. */
const SERIAL_AND_LIST_BLOCKS: ReadonlySet<string> = new Set([
  'robActions_serial_print',
  'robControls_forEach',
  'math_on_list',
]);

/** `blocks` without texts, lists and serial output, for robots with none of them (the NIBOs). */
export function withoutTextAndListBlocks(blocks: BlockPlacement[]): BlockPlacement[] {
  return blocks.filter(
    (p) =>
      p.category !== 'TEXT' && p.category !== 'LISTS' && !SERIAL_AND_LIST_BLOCKS.has(p.blockType),
  );
}

/**
 * Replaces the colour picker placement with one picker per palette colour, and moves the default
 * colours of other blocks to the closest palette colour, so they are colours the robot knows.
 */
export function withColourPalette(
  blocks: BlockPlacement[],
  palette: readonly string[],
): BlockPlacement[] {
  const result = blocks.map((p): BlockPlacement => {
    if (!p.defaultInputs) return p;
    const defaultInputs: Record<string, unknown> = {};
    for (const [key, input] of Object.entries(p.defaultInputs)) {
      defaultInputs[key] = paletteShadows(input, palette);
    }
    return { ...p, defaultInputs };
  });
  const pickerIndex = result.findIndex((p) => p.blockType === 'robColour_picker');
  if (pickerIndex < 0) return result;
  const picker = result[pickerIndex];
  // Pickers of a palette applied before are replaced as well.
  const others = result.filter((p) => p.blockType !== 'robColour_picker');
  others.splice(
    pickerIndex,
    0,
    ...palette.map((hex): BlockPlacement => ({ ...picker, defaultFields: { COLOUR: hex } })),
  );
  return others;
}

/** The predefined images the toolbox offers as blocks of their own. */
const TOOLBOX_IMAGES: readonly PredefinedImageName[] = [
  'HEART',
  'HAPPY',
  'STICKFIGURE',
  'GIRAFFE',
  'UMBRELLA',
];

/** Programming blocks shared by all robots (Control, Logic, Math, Text, Lists, and others). */
const COMMON_PROGRAMMING_BLOCKS: BlockPlacement[] = [
  // CONTROL (Beginner + Expert with subcategories)
  {
    blockType: 'robControls_if',
    tier: 'beginner',
    category: 'CONTROL',
    subcategory: 'DECISIONS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robControls_ifElse',
    tier: 'beginner',
    category: 'CONTROL',
    subcategory: 'DECISIONS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robControls_loopForever',
    tier: 'beginner',
    category: 'CONTROL',
    subcategory: 'LOOPS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'controls_repeat_ext',
    tier: 'beginner',
    category: 'CONTROL',
    subcategory: 'LOOPS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { TIMES: num(10) },
  },
  {
    blockType: 'controls_whileUntil',
    tier: 'expert',
    category: 'CONTROL',
    subcategory: 'LOOPS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robControls_for',
    tier: 'expert',
    category: 'CONTROL',
    subcategory: 'LOOPS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { FROM: num(1), TO: num(10), BY: num(1) },
  },
  {
    blockType: 'robControls_forEach',
    tier: 'expert',
    category: 'CONTROL',
    subcategory: 'LOOPS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'controls_flow_statements',
    tier: 'expert',
    category: 'CONTROL',
    subcategory: 'LOOPS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robControls_wait_time',
    tier: 'beginner',
    category: 'CONTROL',
    subcategory: 'WAIT',
    availabilityRule: { kind: 'always' },
    defaultInputs: { WAIT: num(500) },
  },
  {
    blockType: 'robControls_wait',
    tier: 'expert',
    category: 'CONTROL',
    subcategory: 'WAIT',
    availabilityRule: { kind: 'always' },
  },
  {
    // The toolbox adds a condition on one of the configured sensors.
    blockType: 'robControls_wait_for',
    tier: 'beginner',
    category: 'CONTROL',
    subcategory: 'WAIT',
    availabilityRule: { kind: 'always' },
  },

  // LOGIC
  {
    blockType: 'logic_compare',
    tier: 'beginner',
    category: 'LOGIC',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'logic_operation',
    tier: 'beginner',
    category: 'LOGIC',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'logic_negate',
    tier: 'expert',
    category: 'LOGIC',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'logic_boolean',
    tier: 'beginner',
    category: 'LOGIC',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'logic_null',
    tier: 'expert',
    category: 'LOGIC',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'logic_ternary',
    tier: 'expert',
    category: 'LOGIC',
    availabilityRule: { kind: 'always' },
  },

  // MATH
  {
    blockType: 'math_number',
    tier: 'beginner',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'math_arithmetic',
    tier: 'beginner',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { A: num(1), B: num(1) },
  },
  {
    blockType: 'math_single',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { NUM: num(9) },
  },
  {
    blockType: 'math_trig',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { NUM: num(45) },
  },
  {
    blockType: 'math_constant',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'math_number_property',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { NUMBER_TO_CHECK: num(0) },
  },
  {
    blockType: 'math_change',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { DELTA: num(1) },
  },
  {
    blockType: 'math_round',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'math_on_list',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'math_modulo',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { DIVIDEND: num(64), DIVISOR: num(10) },
  },
  {
    blockType: 'math_constrain',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { LOW: num(1), HIGH: num(100) },
  },
  {
    blockType: 'math_random_int',
    tier: 'beginner',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    defaultInputs: { FROM: num(1), TO: num(100) },
  },
  {
    blockType: 'math_random_float',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'math_cast_toString',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'type-casts',
  },
  {
    blockType: 'math_cast_toChar',
    tier: 'expert',
    category: 'MATH',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'type-casts',
  },

  // TEXT
  {
    blockType: 'text',
    tier: 'beginner',
    category: 'TEXT',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robText_join',
    tier: 'expert',
    category: 'TEXT',
    availabilityRule: { kind: 'always' },
    defaultInputs: { ADD0: text('DEFAULT_TEXT_HELLO'), ADD1: text('DEFAULT_TEXT_WORLD') },
  },
  {
    blockType: 'robText_append',
    tier: 'expert',
    category: 'TEXT',
    availabilityRule: { kind: 'always' },
    defaultInputs: { TEXT: text('DEFAULT_TEXT_WORLD') },
  },
  {
    blockType: 'text_cast_string_toNumber',
    tier: 'expert',
    category: 'TEXT',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'type-casts',
  },
  {
    blockType: 'text_cast_char_toNumber',
    tier: 'expert',
    category: 'TEXT',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'type-casts',
  },

  // IMAGE: an image drawn pixel by pixel, images made from others, then some predefined ones
  {
    blockType: 'mbedImage_image',
    tier: 'beginner',
    category: 'IMAGE',
    availabilityRule: { kind: 'requiresLedMatrix' },
  },
  {
    blockType: 'mbedImage_invert',
    tier: 'expert',
    category: 'IMAGE',
    availabilityRule: { kind: 'requiresLedMatrix' },
  },
  {
    blockType: 'mbedImage_shift',
    tier: 'expert',
    category: 'IMAGE',
    availabilityRule: { kind: 'requiresLedMatrix' },
    defaultInputs: { B: num(1) },
  },
  ...TOOLBOX_IMAGES.map(
    (image): BlockPlacement => ({
      blockType: 'mbedImage_get_image',
      tier: 'beginner',
      category: 'IMAGE',
      availabilityRule: { kind: 'requiresLedMatrix', size: PREDEFINED_IMAGE_SIZE },
      defaultFields: { IMAGE: image },
    }),
  ),

  // LISTS
  {
    blockType: 'robLists_create_with',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { ADD0: num(0), ADD1: num(0) },
  },
  {
    blockType: 'robLists_repeat',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { NUM: num(5) },
  },
  {
    blockType: 'robLists_length',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robLists_isEmpty',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robLists_indexOf',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robLists_getIndex',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { AT: num(0) },
  },
  {
    blockType: 'robLists_setIndex',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { AT: num(0) },
  },
  {
    blockType: 'robLists_getSublist',
    tier: 'expert',
    category: 'LISTS',
    availabilityRule: { kind: 'always' },
    defaultInputs: { AT1: num(0), AT2: num(0) },
  },

  // COLOUR
  {
    blockType: 'robColour_picker',
    tier: 'beginner',
    category: 'COLOUR',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robColour_rgb',
    tier: 'expert',
    category: 'COLOUR',
    availabilityRule: { kind: 'always' },
    defaultInputs: { RED: num(20), GREEN: num(150), BLUE: num(255) },
  },

  // VARIABLES & FUNCTIONS
  {
    blockType: 'variables_get',
    tier: 'beginner',
    category: 'VARIABLES',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'variables_set',
    tier: 'beginner',
    category: 'VARIABLES',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robProcedures_defnoreturn',
    tier: 'expert',
    category: 'FUNCTIONS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robProcedures_defreturn',
    tier: 'expert',
    category: 'FUNCTIONS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robProcedures_ifreturn',
    tier: 'expert',
    category: 'FUNCTIONS',
    availabilityRule: { kind: 'always' },
  },

  // NEURAL NETWORK (shown when 'nn' extension is active or on xNN)
  {
    blockType: 'robActions_nnstep',
    tier: 'beginner',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
  },
  {
    blockType: 'robActions_set_inputneuron_val',
    tier: 'beginner',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
    defaultInputs: { VALUE: num(0) },
  },
  {
    blockType: 'robSensors_get_outputneuron_val',
    tier: 'beginner',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
  },
  {
    blockType: 'robActions_set_weight',
    tier: 'expert',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
    defaultInputs: { VALUE: num(0) },
  },
  {
    blockType: 'robActions_set_bias',
    tier: 'expert',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
    defaultInputs: { VALUE: num(0) },
  },
  {
    blockType: 'robSensors_get_weight',
    tier: 'expert',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
  },
  {
    blockType: 'robSensors_get_bias',
    tier: 'expert',
    category: 'NN',
    availabilityRule: { kind: 'requiresExtension', extensionId: 'nn' },
  },
];

/** Hardware blocks shared by robots: drive, motors, display, LEDs, sound, and sensors. */
const STANDARD_HARDWARE_BLOCKS: BlockPlacement[] = [
  // ACTION -> DRIVE (requires Differential Drive or 2 drive motors)
  {
    blockType: 'robActions_motorDiff_on_for',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
    defaultInputs: { POWER: num(30), DISTANCE: num(20) },
  },
  {
    blockType: 'robActions_motorDiff_on',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
    defaultInputs: { POWER: num(30) },
  },
  {
    blockType: 'robActions_motorDiff_stop',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
  },
  {
    blockType: 'robActions_motorDiff_turn_for',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
    defaultInputs: { POWER: num(30), DEGREE: num(20) },
  },
  {
    blockType: 'robActions_motorDiff_turn',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
    defaultInputs: { POWER: num(30) },
  },
  {
    blockType: 'robActions_motorDiff_curve_for',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
    defaultInputs: { POWER_LEFT: num(10), POWER_RIGHT: num(30), DISTANCE: num(20) },
  },
  {
    blockType: 'robActions_motorDiff_curve',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DRIVE',
    availabilityRule: { kind: 'requiresDifferentialDrive' },
    defaultInputs: { POWER_LEFT: num(10), POWER_RIGHT: num(30) },
  },

  // ACTION -> MOVE (requires at least 1 MOTOR or SERVO in config)
  {
    blockType: 'robActions_motor_on',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['MOTOR', 'ENCODER', 'SERVO'],
      minCount: 1,
    },
    defaultInputs: { POWER: num(30) },
    unlessCodegenFeatures: ['wired-parts'],
  },
  {
    blockType: 'robActions_motor_on_for',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['MOTOR', 'ENCODER', 'SERVO'],
      minCount: 1,
    },
    defaultInputs: { POWER: num(30), VALUE: num(1) },
    unlessCodegenFeatures: ['wired-parts'],
  },
  // A stepper wired to an Arduino board turns at a speed in rpm.
  {
    blockType: 'robActions_motor_on_for',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['STEPMOTOR'], minCount: 1 },
    codegenFeature: 'wired-parts',
    defaultInputs: { POWER: num(10), VALUE: num(1) },
  },
  {
    blockType: 'robActions_set_relay',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['RELAY'], minCount: 1 },
    codegenFeature: 'wired-parts',
  },
  {
    blockType: 'robActions_motor_getPower',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOTOR'], minCount: 1 },
    codegenFeature: 'motor-power',
  },
  {
    blockType: 'robActions_motor_setPower',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOTOR'], minCount: 1 },
    codegenFeature: 'motor-power',
    defaultInputs: { POWER: num(30) },
  },
  {
    blockType: 'robActions_motor_stop',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['MOTOR', 'ENCODER'],
      minCount: 1,
    },
  },
  // Two motors at once, e.g. the Calli:bot's, which start together.
  {
    blockType: 'mbedActions_motors_on',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOTOR'], minCount: 2 },
    codegenFeature: 'motor-pair',
    defaultInputs: { POWER_A: num(30), POWER_B: num(10) },
  },
  {
    blockType: 'mbedActions_motors_stop',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOTOR'], minCount: 2 },
    codegenFeature: 'motor-pair',
  },
  {
    blockType: 'robActions_servo_on_for_ardu',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['SERVO'],
      minCount: 1,
    },
    defaultInputs: { POWER: num(90) },
  },
  // The Motion Kit's two servo motors, on the pins C16 (right) and C17 (left).
  {
    blockType: 'mbedActions_motionkit_single_set',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'calliope-addons',
  },
  {
    blockType: 'mbedActions_motionkit_dual_set',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'MOVE',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'calliope-addons',
  },

  // ACTION -> DISPLAY
  {
    blockType: 'robActions_display_text',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DISPLAY', 'LEDMATRIX', 'LCD'],
      minCount: 1,
    },
    defaultInputs: { OUT: text('DEFAULT_TEXT_HELLO') },
    unlessCodegenFeatures: ['text-position', 'wired-parts'],
  },
  {
    blockType: 'robActions_display_text',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['LCD', 'LCDI2C', 'OLEDSSD1306I2C'],
      minCount: 1,
    },
    defaultInputs: { OUT: text('DEFAULT_TEXT_HELLO'), COL: num(0), ROW: num(0) },
    codegenFeature: 'wired-parts',
  },
  {
    blockType: 'robActions_display_text',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DISPLAY', 'LEDMATRIX', 'LCD'],
      minCount: 1,
    },
    defaultInputs: { OUT: text('DEFAULT_TEXT_HELLO'), COL: num(0), ROW: num(0) },
    codegenFeature: 'text-position',
  },
  {
    blockType: 'robActions_display_picture_new',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DISPLAY', 'LEDMATRIX'],
      minCount: 1,
    },
    unlessCodegenFeatures: ['ev3-pictures'],
    unlessLedMatrix: true,
  },
  // An LED matrix shows an image drawn pixel by pixel or a predefined one.
  {
    blockType: 'robActions_display_picture_new',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresLedMatrix' },
    defaultInputs: { VALUE: { block: { type: 'mbedImage_image' } } },
  },
  {
    blockType: 'robActions_display_picture_new',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresLedMatrix', size: PREDEFINED_IMAGE_SIZE },
    defaultInputs: { VALUE: { block: { type: 'mbedImage_get_image' } } },
  },
  {
    blockType: 'robActions_display_picture',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['DISPLAY'], minCount: 1 },
    codegenFeature: 'ev3-pictures',
    defaultInputs: { X: num(0), Y: num(0) },
  },
  {
    blockType: 'robActions_display_clear',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DISPLAY', 'LEDMATRIX', 'LCD'],
      minCount: 1,
    },
    unlessCodegenFeatures: ['wired-parts'],
  },
  {
    blockType: 'robActions_display_clear',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['LCD', 'LCDI2C', 'OLEDSSD1306I2C'],
      minCount: 1,
    },
    codegenFeature: 'wired-parts',
  },
  // Pixels of the LED matrix, brightness 0 to 9; only the Calliope's and the mBot's C++ dim the
  // whole display.
  {
    blockType: 'mbedActions_display_setBrightness',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresLedMatrix' },
    codegenFeature: 'display-brightness',
    defaultInputs: { BRIGHTNESS: num(9) },
  },
  {
    blockType: 'mbedActions_display_getBrightness',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresLedMatrix' },
    codegenFeature: 'display-brightness',
  },
  {
    blockType: 'mbedActions_display_setPixel',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresLedMatrix' },
    defaultInputs: { X: num(0), Y: num(0), BRIGHTNESS: num(9) },
  },
  {
    blockType: 'mbedActions_display_getPixel',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'requiresLedMatrix' },
    defaultInputs: { X: num(0), Y: num(0) },
  },
  {
    blockType: 'mbedActions_fourDigitDisplay_show',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['FOURDIGITDISPLAY'],
      minCount: 1,
    },
    defaultInputs: {
      VALUE: num(1234),
      POSITION: num(0),
      COLON: { shadow: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } } },
    },
  },
  {
    blockType: 'mbedActions_fourDigitDisplay_clear',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['FOURDIGITDISPLAY'],
      minCount: 1,
    },
  },

  // ACTION -> LIGHTS
  {
    blockType: 'robActions_led_on',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'LIGHTS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['LED', 'RGBLED', 'LIGHT'],
      minCount: 1,
    },
    defaultInputs: { COLOR: colour('#cc0000') },
  },
  {
    blockType: 'robActions_led_off',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'LIGHTS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['LED', 'RGBLED', 'LIGHT'],
      minCount: 1,
    },
  },
  {
    blockType: 'robActions_led_switch',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'LIGHTS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['LED'], minCount: 1 },
    codegenFeature: 'white-leds',
  },
  {
    blockType: 'robActions_brickLight_on',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'LIGHTS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['BRICKLIGHT'], minCount: 1 },
  },
  {
    blockType: 'robActions_brickLight_off',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'LIGHTS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['BRICKLIGHT'], minCount: 1 },
  },
  {
    blockType: 'mbedActions_ledBar_set',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'LIGHTS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['LEDBAR'], minCount: 1 },
    defaultInputs: { X: num(0), BRIGHTNESS: num(5) },
  },

  // ACTION -> SOUND
  {
    blockType: 'robActions_play_tone',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    defaultInputs: { FREQUENCE: num(300), DURATION: num(100) },
  },
  {
    blockType: 'robActions_play_note',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    // A quarter C4, as in the legacy lab.
    defaultFields: { DURATION: '500', FREQUENCE: '261.626' },
  },

  {
    blockType: 'robActions_play_file',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    codegenFeature: 'sound-files',
  },
  {
    blockType: 'robActions_play_file',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'controller-sounds',
  },
  {
    blockType: 'robActions_play_expression',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    codegenFeature: 'sound-expressions',
  },
  {
    blockType: 'robActions_play_setVolume',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    codegenFeature: 'volume',
    defaultInputs: { VOLUME: num(50) },
  },
  {
    blockType: 'robActions_play_getVolume',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    codegenFeature: 'volume-reading',
  },
  {
    blockType: 'robActions_sound_toggle',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: SOUND_OUTPUT,
    codegenFeature: 'speaker-switch',
  },
  {
    blockType: 'robActions_setLanguage',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['SPEAKER'], minCount: 1 },
    codegenFeature: 'speech',
  },
  {
    blockType: 'robActions_sayText',
    tier: 'beginner',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['SPEAKER'], minCount: 1 },
    codegenFeature: 'speech',
    defaultInputs: { OUT: text('DEFAULT_TEXT_HELLO') },
  },
  {
    blockType: 'robActions_sayText_parameters',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'SOUND',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['SPEAKER'], minCount: 1 },
    codegenFeature: 'speech',
    defaultInputs: { OUT: text('DEFAULT_TEXT_HELLO'), VOICESPEED: num(30), VOICEPITCH: num(50) },
  },

  // MESSAGES
  ...[
    'robCommunication_startConnection',
    'robCommunication_sendBlock',
    'robCommunication_receiveBlock',
    'robCommunication_waitForConnection',
    'robCommunication_checkConnection',
  ].map(
    (blockType): BlockPlacement => ({
      blockType,
      tier: 'expert',
      category: 'MESSAGES',
      availabilityRule: { kind: 'always' },
      codegenFeature: 'bluetooth',
    }),
  ),
  ...['robCommunication_ir_sendBlock', 'robCommunication_ir_receiveBlock'].map(
    (blockType): BlockPlacement => ({
      blockType,
      tier: 'expert',
      category: 'MESSAGES',
      availabilityRule: {
        kind: 'requiresComponent',
        componentTypes: ['IR_TRANSCEIVER'],
        minCount: 1,
      },
      ...(blockType === 'robCommunication_ir_sendBlock'
        ? { defaultInputs: { sendData: text('DEFAULT_TEXT_HELLO') } }
        : {}),
    }),
  ),
  {
    blockType: 'bob3Communication_sendBlock',
    tier: 'expert',
    category: 'MESSAGES',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'infrared-codes',
    defaultInputs: { sendData: num(1) },
  },
  {
    blockType: 'bob3Communication_receiveBlock',
    tier: 'expert',
    category: 'MESSAGES',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'infrared-codes',
  },
  {
    blockType: 'bob3Actions_remember',
    tier: 'expert',
    category: 'ACTION',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'number-memory',
    defaultInputs: { VALUE: num(1) },
  },
  {
    blockType: 'bob3Actions_recall',
    tier: 'expert',
    category: 'ACTION',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'number-memory',
  },
  {
    blockType: 'robSensors_code_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'code-pad',
  },
  {
    blockType: 'mbedCommunication_sendBlock',
    tier: 'expert',
    category: 'MESSAGES',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'radio',
    defaultFields: { POWER: '7' },
    defaultInputs: { sendData: num(1) },
  },
  {
    blockType: 'mbedCommunication_receiveBlock',
    tier: 'expert',
    category: 'MESSAGES',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'radio',
  },
  {
    blockType: 'mbedCommunication_setChannel',
    tier: 'expert',
    category: 'MESSAGES',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'radio',
    defaultInputs: { CONNECTION: num(0) },
  },

  // ACTION -> PIN
  {
    blockType: 'robActions_write_pin',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'PIN',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DIGITALIN', 'ANALOGIN'],
      minCount: 1,
    },
    defaultInputs: { VALUE: num(1) },
  },
  {
    blockType: 'mbedActions_switch_led_matrix',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'PIN',
    availabilityRule: { kind: 'requiresLedMatrix' },
    codegenFeature: 'display-switch',
  },
  {
    blockType: 'robActions_serial_print',
    tier: 'expert',
    category: 'ACTION',
    subcategory: 'DISPLAY',
    availabilityRule: { kind: 'always' },
    defaultInputs: { OUT: text('DEFAULT_TEXT_HELLO') },
  },

  // SENSORS (Configuration-driven!)
  {
    blockType: 'robSensors_ultrasonic_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['ULTRASONIC'],
      minCount: 1,
    },
  },
  {
    blockType: 'robSensors_colour_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['COLOR', 'OPTICAL'],
      minCount: 1,
    },
  },
  {
    blockType: 'robSensors_touch_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['TOUCH'],
      minCount: 1,
    },
    unlessCodegenFeatures: ['board-sensors'],
  },
  {
    blockType: 'robSensors_infrared_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['INFRARED'],
      minCount: 1,
    },
  },
  {
    blockType: 'robSensors_irremote_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['INFRARED'],
      minCount: 1,
    },
    codegenFeature: 'infrared-remote',
  },
  {
    blockType: 'robSensors_light_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['LIGHT', 'COLOR'],
      minCount: 1,
    },
  },
  {
    blockType: 'robSensors_key_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['KEYS'],
      minCount: 1,
    },
  },
  {
    blockType: 'robSensors_keyc_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['CALLIBOT'], minCount: 1 },
  },
  {
    blockType: 'robSensors_gyro_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['GYRO', 'ACCELEROMETER'],
      minCount: 1,
    },
  },
  {
    blockType: 'robSensors_gesture_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['GYRO'], minCount: 1 },
    codegenFeature: 'imu-gestures',
  },
  {
    blockType: 'robSensors_gesture_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['ACCELEROMETER'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
  },
  // The gestures of a hub without a gyro, as those of the SPIKE hub.
  {
    blockType: 'robSensors_gesture_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['ACCELEROMETER'],
      minCount: 1,
    },
    codegenFeature: 'hub-tilt',
  },
  {
    blockType: 'robSensors_compass_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['COMPASS'],
      minCount: 1,
    },
    unlessCodegenFeatures: ['board-sensors'],
  },
  {
    blockType: 'robSensors_compass_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['COMPASS'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_htcolour_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['HT_COLOR'], minCount: 1 },
  },
  {
    blockType: 'robSensors_irseeker_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['IRSEEKER'], minCount: 1 },
  },
  {
    blockType: 'robSensors_temperature_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['TEMPERATURE'],
      minCount: 1,
    },
    unlessCodegenFeatures: ['board-sensors'],
  },
  {
    blockType: 'robSensors_temperature_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['TEMPERATURE'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_sound_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['SOUND'],
      minCount: 1,
    },
    unlessCodegenFeatures: ['board-sensors'],
  },
  {
    blockType: 'robSensors_sound_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['SOUND'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_encoder_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['ENCODER', 'MOTOR'],
      minCount: 1,
    },
    // The Calliope's motors and the Calli:bot's have no encoders.
    unlessCodegenFeatures: ['board-sensors'],
  },
  {
    blockType: 'robSensors_rssi_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'radio',
  },
  {
    blockType: 'robSensors_accelerometer_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['ACCELEROMETER'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_humidity_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['HUMIDITY'], minCount: 1 },
    codegenFeature: 'calliope-addons',
  },
  {
    blockType: 'robSensors_moisture_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOISTURE'], minCount: 1 },
    codegenFeature: 'calliope-addons',
  },
  {
    blockType: 'robSensors_humidity_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['HUMIDITY'], minCount: 1 },
    codegenFeature: 'wired-parts',
  },
  {
    blockType: 'robSensors_moisture_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOISTURE'], minCount: 1 },
    codegenFeature: 'wired-parts',
  },
  ...(['DROP', 'PULSE', 'POTENTIOMETER', 'RFID'] as const).map(
    (sensor): BlockPlacement => ({
      blockType: `robSensors_${sensor.toLowerCase()}_getSample`,
      tier: 'expert',
      category: 'SENSORS',
      availabilityRule: { kind: 'requiresComponent', componentTypes: [sensor], minCount: 1 },
      codegenFeature: 'wired-parts',
    }),
  ),
  {
    blockType: 'robSensors_motion_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOTION'], minCount: 1 },
    codegenFeature: 'wired-parts',
  },
  {
    blockType: 'robSensors_colourtcs3472_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['TCS3472'], minCount: 1 },
    codegenFeature: 'calliope-addons',
  },
  {
    blockType: 'robSensors_timer_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
  },
  {
    blockType: 'robSensors_timer_reset',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
    unlessCodegenFeatures: ['board-sensors'],
  },
  {
    blockType: 'robSensors_timer_reset',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'board-sensors',
  },
  // The pins of a microcontroller board: touched by a finger, or read by a pin sensor.
  {
    blockType: 'robSensors_pintouch_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_logotouch_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['TOUCH'], minCount: 1 },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_pin_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DIGITALOUT', 'ANALOGOUT'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
  },
  {
    blockType: 'robSensors_pin_getSample',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DIGITALOUT', 'ANALOGOUT'],
      minCount: 1,
    },
    codegenFeature: 'board-sensors',
    defaultFields: { MODE: 'DIGITAL' },
  },
  // The pins of an Arduino board that its program reads.
  {
    blockType: 'robSensors_pin_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: {
      kind: 'requiresComponent',
      componentTypes: ['DIGITALOUT', 'ANALOGOUT'],
      minCount: 1,
    },
    codegenFeature: 'wired-parts',
  },
  {
    blockType: 'robSensors_encoder_reset',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['MOTOR'], minCount: 1 },
    codegenFeature: 'sensor-resets',
  },
  {
    blockType: 'robSensors_gyro_reset',
    tier: 'expert',
    category: 'SENSORS',
    availabilityRule: { kind: 'requiresComponent', componentTypes: ['GYRO'], minCount: 1 },
    codegenFeature: 'sensor-resets',
  },
  {
    blockType: 'robSensors_getSample',
    tier: 'beginner',
    category: 'SENSORS',
    availabilityRule: { kind: 'always' },
    // These robots' sensors all have a block of their own.
    unlessCodegenFeatures: ['board-sensors'],
  },
];

export const ALL_STANDARD_BLOCKS: BlockPlacement[] = withColourPalette(
  [...STANDARD_HARDWARE_BLOCKS, ...COMMON_PROGRAMMING_BLOCKS],
  COLOUR_PALETTES.standard,
);
