import { PREDEFINED_IMAGE_NAMES } from '@edulab/platforms';
import type { CodegenFeature } from '@edulab/protocol';
import { STANDARD_CATEGORY_COLORS } from '../category_colours.js';
import { componentPortArg } from '../sensor_ports.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** A block definition that replaces the standard one for robots with the feature. */
export interface FeatureVariant {
  feature: CodegenFeature;
  block: NepoBlockJson;
}

const REGULATION = { type: 'field_checkbox', name: 'REGULATION', checked: true };

const FOREWARD_BACKWARD = {
  type: 'field_dropdown',
  name: 'DIRECTION',
  options: [
    ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
    ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
  ],
};

const statement: Pick<NepoBlockJson, 'previousStatement' | 'nextStatement'> = {
  previousStatement: null,
  nextStatement: null,
};

/** Variants of the standard blocks for what some robots do beyond them, e.g. the SPIKE hub. */
export const FEATURE_VARIANTS: FeatureVariant[] = [
  {
    feature: 'motor-regulation',
    block: {
      type: 'robActions_motor_on',
      message0: '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_REGULATION} %3',
      args0: [
        componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER', 'SERVO']),
        { type: 'input_value', name: 'POWER', check: 'Number' },
        REGULATION,
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'motor-regulation',
    block: {
      type: 'robActions_motorDiff_on',
      message0: '%{BKY_MOTOR_DRIVE} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_REGULATION} %3',
      args0: [
        FOREWARD_BACKWARD,
        { type: 'input_value', name: 'POWER', check: 'Number' },
        REGULATION,
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'motor-regulation',
    block: {
      type: 'robActions_motorDiff_turn',
      message0: '%{BKY_MOTOR_TURN} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_REGULATION} %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_RIGHT}', 'RIGHT'],
            ['%{BKY_MOTOR_LEFT}', 'LEFT'],
          ],
        },
        { type: 'input_value', name: 'POWER', check: 'Number' },
        REGULATION,
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'motor-regulation',
    block: {
      type: 'robActions_motorDiff_curve',
      message0:
        '%{BKY_MOTOR_STEER} %1 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_LEFT} %2 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_RIGHT} %3 %{BKY_MOTOR_REGULATION} %4',
      args0: [
        FOREWARD_BACKWARD,
        { type: 'input_value', name: 'POWER_LEFT', check: 'Number' },
        { type: 'input_value', name: 'POWER_RIGHT', check: 'Number' },
        REGULATION,
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'drive-stop-mode',
    block: {
      type: 'robActions_motorDiff_stop',
      message0: '%{BKY_MOTOR_STOP} %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MOTOR_FLOAT}', 'FLOAT'],
            ['%{BKY_MOTOR_BRAKE}', 'NONFLOAT'],
          ],
        },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'colour-channels',
    block: {
      type: 'robSensors_colour_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_COLOUR} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_COLOUR}', 'COLOUR'],
            ['%{BKY_MODE_LIGHT} %', 'LIGHT'],
            ['%{BKY_MODE_AMBIENTLIGHT} %', 'AMBIENTLIGHT'],
            ['%{BKY_BRICKLIGHT_RED} %', 'REDCHANNEL'],
            ['%{BKY_BRICKLIGHT_GREEN} %', 'GREENCHANNEL'],
            ['%{BKY_BRICKLIGHT_BLUE} %', 'BLUECHANNEL'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'COLOR' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'touch-force',
    block: {
      type: 'robSensors_touch_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_TOUCH} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_PRESSED}', 'PRESSED'],
            ['%{BKY_MODE_FORCE} %', 'FORCE'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'TOUCH' },
      ],
      // Pressed or not, or the force: the type checks follow the mode.
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'encoder-distance',
    block: {
      type: 'robSensors_encoder_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_ENCODER} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_DEGREE}', 'DEGREE'],
            ['%{BKY_MODE_ROTATION}', 'ROTATIONS'],
            ['%{BKY_MODE_DISTANCE} cm', 'DISTANCE'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'ENCODER' },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'imu-gestures',
    block: {
      type: 'robSensors_gyro_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %2 %{BKY_SENSOR_GYRO} %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_ANGLE} °', 'ANGLE'],
            ['%{BKY_MODE_RATE} °/s', 'RATE'],
          ],
        },
        {
          type: 'field_dropdown',
          name: 'SLOT',
          options: [
            ['x', 'X'],
            ['y', 'Y'],
            ['z', 'Z'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'GYRO' },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'matrix-images',
    block: {
      type: 'robActions_display_picture_new',
      message0: '%{BKY_DISPLAY_SHOW} %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: [
            ['%{BKY_DISPLAY_IMAGE}', 'IMAGE'],
            ['%{BKY_DISPLAY_ANIMATION}', 'ANIMATION'],
          ],
        },
        { type: 'input_value', name: 'VALUE' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
];

/** The pixel fields of a 5×5 image, `P<column><row>`, in rows separated by line breaks. */
function pixelArgs(): unknown[] {
  const args: unknown[] = [];
  for (let row = 0; row < 5; row++) {
    for (let column = 0; column < 5; column++) {
      args.push({ type: 'field_input', name: `P${column}${row}`, text: '', spellcheck: false });
    }
    args.push({ type: 'input_dummy' });
  }
  return args;
}

/** Blocks that only robots with one of the features offer. */
export const FEATURE_BLOCKS: NepoBlockJson[] = [
  {
    type: 'robSensors_gesture_getSample',
    message0: '%{BKY_SENSOR_GESTURE} %1 %{BKY_SENSOR_GESTURE_ACTIVE}',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_SENSOR_GESTURE_FACE_DOWN}', 'FRONT'],
          ['%{BKY_SENSOR_GESTURE_FACE_UP}', 'BACK'],
          ['%{BKY_SENSOR_GESTURE_UP}', 'UP'],
          ['%{BKY_SENSOR_GESTURE_DOWN}', 'DOWN'],
          ['%{BKY_MOTOR_LEFT}', 'LEFT'],
          ['%{BKY_MOTOR_RIGHT}', 'RIGHT'],
          ['%{BKY_MODE_TAPPED}', 'TAPPED'],
          ['%{BKY_SENSOR_GESTURE_SHAKE}', 'SHAKE'],
          ['%{BKY_SENSOR_GESTURE_FREEFALL}', 'FREEFALL'],
        ],
      },
    ],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_GESTURE_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'mbedImage_image',
    message0: Array.from({ length: 5 }, (_, row) =>
      Array.from({ length: 6 }, (_, i) => `%${row * 6 + i + 1}`).join(' '),
    ).join(' '),
    args0: pixelArgs(),
    output: 'Image',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_IMAGE_TOOLTIP}',
    extensions: ['edu_image_pixels'],
  },
  {
    type: 'mbedImage_get_image',
    message0: '%1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'IMAGE',
        options: PREDEFINED_IMAGE_NAMES.map((name) => [`%{BKY_IMAGE_${name}}`, name]),
      },
    ],
    output: 'Image',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_IMAGE_GET_TOOLTIP}',
  },
];

/** A pixel as the image stores it: empty (off), a brightness from 1 to 8, or `#` (brightest). */
export function normalizePixel(text: string): string | null {
  const pixel = text.trim().slice(0, 1);
  if (pixel === '' || pixel === '0') return '';
  if (pixel === '#' || pixel === '9') return '#';
  return /^[1-8]$/.test(pixel) ? pixel : null;
}
