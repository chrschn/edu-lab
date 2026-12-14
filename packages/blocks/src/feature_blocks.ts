import { pixelFieldName } from '@edulab/platforms';
import type { CodegenFeature, RobotViewMatrix } from '@edulab/protocol';
import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import { componentPortArg } from './component_port_arg.js';
import type { ImageActionKey } from './image_actions.js';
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

/** The displays that can be wired to an Arduino board. */
const WIRED_DISPLAYS = ['LCD', 'LCDI2C', 'OLEDSSD1306I2C'] as const;

/** The LED matrix modules of the configuration, by port. */
const LED_MATRIX_PORT = componentPortArg('ACTORPORT', ['LEDMATRIX']);

const statement: Pick<NepoBlockJson, 'previousStatement' | 'nextStatement'> = {
  previousStatement: null,
  nextStatement: null,
};

/** The LEDs of a multi-LED component, as the Calliope mini V3 names its three. */
const LED_SLOT = {
  type: 'field_dropdown',
  name: 'SLOT',
  options: [
    ['%{BKY_LEFT}', '0'],
    ['%{BKY_CENTER}', '1'],
    ['%{BKY_RIGHT}', '2'],
    ['%{BKY_NAO_LED_ALL}', 'ALL'],
  ],
};

/** Variants of the standard blocks for what some robots do beyond them, e.g. the SPIKE hub. */
export const FEATURE_VARIANTS: FeatureVariant[] = [
  {
    // The positions and gestures of the mbed blocks; lying on its back is face up.
    feature: 'board-sensors',
    block: {
      type: 'robSensors_gesture_getSample',
      message0: '%{BKY_SENSOR_GESTURE} %1 %{BKY_SENSOR_GESTURE_ACTIVE}',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_SENSOR_GESTURE_UP}', 'UP'],
            ['%{BKY_SENSOR_GESTURE_DOWN}', 'DOWN'],
            ['%{BKY_SENSOR_GESTURE_FACE_DOWN}', 'FACE_DOWN'],
            ['%{BKY_SENSOR_GESTURE_FACE_UP}', 'FACE_UP'],
            ['%{BKY_SENSOR_GESTURE_SHAKE}', 'SHAKE'],
            ['%{BKY_SENSOR_GESTURE_FREEFALL}', 'FREEFALL'],
          ],
        },
      ],
      output: 'Boolean',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
      tooltip: '%{BKY_SENSOR_GESTURE_GETSAMPLE_TOOLTIP}',
    },
  },
  // The board's own sensors, which have no port to choose.
  {
    feature: 'board-sensors',
    block: {
      type: 'robSensors_light_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} % %{BKY_SENSOR_LIGHT}',
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'board-sensors',
    block: {
      type: 'robSensors_temperature_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} °C %{BKY_SENSOR_TEMPERATURE}',
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'board-sensors',
    block: {
      type: 'robSensors_sound_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_SOUND_CALLIOPE} % %{BKY_SENSOR_SOUND_CALLIOPE}',
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
      tooltip: '%{BKY_MICROPHONE_GETSAMPLE_TOOLTIP}',
    },
  },
  {
    feature: 'board-sensors',
    block: {
      type: 'robSensors_compass_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_ANGLE} ° %{BKY_SENSOR_COMPASS}',
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    // The tilt of the board about its x axis (pitch) and y axis (roll).
    feature: 'board-sensors',
    block: {
      type: 'robSensors_gyro_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_ANGLE} ° %{BKY_SENSOR_GYRO} %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SLOT',
          options: [
            ['x', 'X'],
            ['y', 'Y'],
          ],
        },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    // The tilt of a hub without a gyro, from its accelerometer: about x (pitch) and y (roll).
    feature: 'hub-tilt',
    block: {
      type: 'robSensors_gyro_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_ANGLE} ° %{BKY_SENSOR_GYRO} %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SLOT',
          options: [
            ['x', 'X'],
            ['y', 'Y'],
          ],
        },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    // Buttons A and B; the Calli:bot's bumpers have a block of their own.
    feature: 'board-sensors',
    block: {
      type: 'robSensors_key_getSample',
      message0: '%{BKY_SENSOR_KEY} %1 %{BKY_SENSOR_IS_PRESSED}',
      args0: [
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'KEYS', requires: 'key' },
      ],
      output: 'Boolean',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'white-leds',
    block: {
      type: 'robActions_led_on',
      message0: '%{BKY_LED_ON} %1 %{BKY_BRICKLIGHT_COLOR} %2',
      args0: [componentPortArg('ACTORPORT', ['RGBLED']), { type: 'input_value', name: 'COLOR' }],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'white-leds',
    block: {
      type: 'robActions_led_off',
      message0: '%{BKY_LED_OFF} %1',
      args0: [componentPortArg('ACTORPORT', ['RGBLED'])],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'led-slots',
    block: {
      type: 'robActions_led_on',
      message0: '%{BKY_LED_ON} %1 %2 %{BKY_BRICKLIGHT_COLOR} %3',
      args0: [
        { type: 'field_component_port', name: 'ACTORPORT', sensorType: 'LED' },
        LED_SLOT,
        { type: 'input_value', name: 'COLOR' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'led-slots',
    block: {
      type: 'robActions_led_off',
      message0: '%{BKY_LED_OFF} %1 %2',
      args0: [{ type: 'field_component_port', name: 'ACTORPORT', sensorType: 'LED' }, LED_SLOT],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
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
      inputsInline: false,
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
  // Before `colour-channels`, whose modes it adds to, so robots with both get this one.
  {
    feature: 'colour-distance',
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
            ['%{BKY_MODE_DISTANCE} %', 'DISTANCE'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'COLOR' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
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
    feature: 'text-position',
    block: {
      type: 'robActions_display_text',
      message0:
        '%{BKY_DISPLAY_SHOW} %{BKY_DISPLAY_TEXT} %1 %{BKY_DISPLAY_COL} %2 %{BKY_DISPLAY_ROW} %3',
      args0: [
        { type: 'input_value', name: 'OUT', align: 'RIGHT' },
        { type: 'input_value', name: 'COL', check: 'Number', align: 'RIGHT' },
        { type: 'input_value', name: 'ROW', check: 'Number', align: 'RIGHT' },
      ],
      inputsInline: false,
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'colour-rgb',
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
            ['%{BKY_MODE_RGB}', 'RGB'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'COLOR' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  // The infrared sensor of BOB3 and ROB3RTA, which is built in, so it has no port.
  {
    feature: 'infrared-reflection',
    block: {
      type: 'robSensors_infrared_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_INFRARED}',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_AMBIENTLIGHT}', 'AMBIENTLIGHT'],
            ['%{BKY_MODE_REFLEXION}', 'REFLEXION'],
          ],
        },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
      tooltip: '%{BKY_SENSOR_INFRARED_REFLECTION_TOOLTIP}',
    },
  },
  {
    feature: 'infrared-beacon',
    block: {
      type: 'robSensors_infrared_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_INFRARED} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_DISTANCE} %', 'DISTANCE'],
            ['%{BKY_MODE_SEEK}', 'PRESENCE'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'INFRARED' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
      tooltip: '%{BKY_SENSOR_INFRARED_GETSAMPLE_TOOLTIP}',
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
  // Robots without wheel encoders, e.g. the mBot, run their motors for a time instead.
  {
    feature: 'timed-motors',
    block: {
      type: 'robActions_motorDiff_on_for',
      message0: '%{BKY_MOTOR_DRIVE} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_TIME} %3',
      args0: [
        FOREWARD_BACKWARD,
        { type: 'input_value', name: 'POWER', check: 'Number' },
        { type: 'input_value', name: 'DISTANCE', check: 'Number' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'timed-motors',
    block: {
      type: 'robActions_motorDiff_turn_for',
      message0: '%{BKY_MOTOR_TURN} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_TIME} %3',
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
        { type: 'input_value', name: 'DEGREE', check: 'Number' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'timed-motors',
    block: {
      type: 'robActions_motorDiff_curve_for',
      message0:
        '%{BKY_MOTOR_STEER} %1 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_LEFT} %2 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_RIGHT} %3 %{BKY_MOTOR_TIME} %4',
      args0: [
        FOREWARD_BACKWARD,
        { type: 'input_value', name: 'POWER_LEFT', check: 'Number' },
        { type: 'input_value', name: 'POWER_RIGHT', check: 'Number' },
        { type: 'input_value', name: 'DISTANCE', check: 'Number' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'timed-motors',
    block: {
      type: 'robActions_motor_on_for',
      message0: '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_TIME} %3',
      args0: [
        componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER', 'SERVO']),
        { type: 'input_value', name: 'POWER', check: 'Number' },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    // A line follower with a left and a right sensor, e.g. the mBot's, read one side at a time.
    feature: 'line-sides',
    block: {
      type: 'robSensors_infrared_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_INFRARED} %2 %3',
      args0: [
        { type: 'field_dropdown', name: 'MODE', options: [['%{BKY_MODE_LINE}', 'LINE']] },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'INFRARED' },
        {
          type: 'field_dropdown',
          name: 'SLOT',
          options: [
            ['%{BKY_LEFT}', '1'],
            ['%{BKY_RIGHT}', '2'],
          ],
        },
      ],
      output: 'Boolean',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  // The mBot's display blocks name the LED matrix module by its port; before `matrix-images`.
  {
    feature: 'matrix-ports',
    block: {
      type: 'robActions_display_text',
      message0: '%{BKY_DISPLAY_SHOW} %1 %{BKY_LED_MATRIX} %2 %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: [
            ['%{BKY_DISPLAY_TEXT}', 'TEXT'],
            ['%{BKY_DISPLAY_CHARACTER}', 'CHARACTER'],
          ],
        },
        LED_MATRIX_PORT,
        { type: 'input_value', name: 'OUT' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'matrix-ports',
    block: {
      type: 'robActions_display_picture_new',
      message0: '%{BKY_DISPLAY_SHOW} %1 %{BKY_LED_MATRIX} %2 %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: [
            ['%{BKY_DISPLAY_IMAGE}', 'IMAGE'],
            ['%{BKY_DISPLAY_ANIMATION}', 'ANIMATION'],
          ],
        },
        LED_MATRIX_PORT,
        { type: 'input_value', name: 'VALUE' },
      ],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'matrix-ports',
    block: {
      type: 'robActions_display_clear',
      message0: '%{BKY_DISPLAY_CLEAR} %{BKY_LED_MATRIX} %1',
      args0: [LED_MATRIX_PORT],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'matrix-ports',
    block: {
      type: 'mbedActions_display_setBrightness',
      message0: '%{BKY_SET} %{BKY_DISPLAY_BRIGHTNESS} %{BKY_LED_MATRIX} %1 %2',
      args0: [LED_MATRIX_PORT, { type: 'input_value', name: 'BRIGHTNESS', check: 'Number' }],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
      tooltip: '%{BKY_DISPLAY_SET_BRIGHTNESS_TOOLTIP}',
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
  }, // The displays of an Arduino board, which the program names, with the column and row of a text.
  {
    feature: 'wired-parts',
    block: {
      type: 'robActions_display_text',
      message0:
        '%{BKY_DISPLAY_SHOW} %{BKY_DISPLAY_TEXT} %1 %2 %{BKY_DISPLAY_COL} %3 %{BKY_DISPLAY_ROW} %4',
      args0: [
        componentPortArg('ACTORPORT', WIRED_DISPLAYS),
        { type: 'input_value', name: 'OUT', align: 'RIGHT' },
        { type: 'input_value', name: 'COL', check: 'Number', align: 'RIGHT' },
        { type: 'input_value', name: 'ROW', check: 'Number', align: 'RIGHT' },
      ],
      inputsInline: false,
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  {
    feature: 'wired-parts',
    block: {
      type: 'robActions_display_clear',
      message0: '%{BKY_DISPLAY_CLEAR} %1',
      args0: [componentPortArg('ACTORPORT', WIRED_DISPLAYS)],
      ...statement,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
  },
  // An IR receiver reads the code of a remote's button, or whether it got one.
  {
    feature: 'wired-parts',
    block: {
      type: 'robSensors_infrared_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_INFRARED} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_MODE_VALUE}', 'VALUE'],
            ['%{BKY_MODE_PRESENCE}', 'PRESENCE'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'INFRARED' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
  {
    feature: 'wired-parts',
    block: {
      type: 'robSensors_ultrasonic_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_DISTANCE} cm %{BKY_SENSOR_ULTRASONIC} %1',
      args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'ULTRASONIC' }],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
    },
  },
];

/** The matrix of a matrix image on robots whose robot view has none: 5 × 5 LEDs, on or off. */
export const DEFAULT_IMAGE_MATRIX: Pick<RobotViewMatrix, 'rows' | 'columns' | 'dimmable'> = {
  rows: 5,
  columns: 5,
  dimmable: false,
};

/** Where a slot of the image block's toolbar sits, which decides the rounded ends of the bar. */
export type ImageToolbarPosition = 'first' | 'middle' | 'last' | 'only';

/** The actions with a button in the image block's toolbar, below the brush; one per pixel row. */
export const IMAGE_TOOLBAR_ACTIONS: readonly ImageActionKey[] = [
  'IMAGE_CLEAR',
  'IMAGE_INVERT',
  'IMAGE_MIRROR',
  'IMAGE_FLIP',
];

/** The matrix image block: the pixels `P<column><row>` in hex, then a toolbar slot, in each row. */
export function matrixImageBlock({
  rows,
  columns,
  dimmable,
}: Pick<RobotViewMatrix, 'rows' | 'columns' | 'dimmable'>): NepoBlockJson {
  // The toolbar has the brush if the matrix is dimmable, then the buttons, then empty slots.
  const tools: object[] = [
    ...(dimmable ? [{ type: 'field_image_brush', name: 'BRUSH' }] : []),
    ...IMAGE_TOOLBAR_ACTIONS.map((action) => ({ type: 'field_image_action', action })),
  ];
  const args: unknown[] = [];
  for (let row = 0; row < rows; row++) {
    const position: ImageToolbarPosition =
      rows === 1 ? 'only' : row === 0 ? 'first' : row === rows - 1 ? 'last' : 'middle';
    for (let column = 0; column < columns; column++) {
      args.push({ type: 'field_pixel', name: pixelFieldName(column, row), value: '' });
    }
    args.push({ ...(tools[row] ?? { type: 'field_image_toolbar_gap' }), position });
    args.push({ type: 'input_dummy' });
  }
  return {
    type: 'mbedImage_image',
    message0: args.map((_, i) => `%${i + 1}`).join(' '),
    args0: args,
    output: 'Image',
    colour: STANDARD_CATEGORY_COLORS.IMAGE,
    tooltip: '%{BKY_IMAGE_TOOLTIP}',
    extensions: ['edu_image_editing'],
  };
}

/** Blocks that only robots with one of the features offer; `matrixImageBlock` adds the matrix image. */
export const FEATURE_BLOCKS: NepoBlockJson[] = [
  {
    // A button of the IR remote, on the channel set by the remote's switch.
    type: 'robSensors_irremote_getSample',
    message0: '%{BKY_SENSOR_IRREMOTE} %1 %2 %{BKY_SENSOR_INFRARED} %3 %{BKY_SENSOR_IS_PRESSED}',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_IRREMOTE_LEFT_UP}', 'LEFT_UP'],
          ['%{BKY_IRREMOTE_LEFT_DOWN}', 'LEFT_DOWN'],
          ['%{BKY_IRREMOTE_RIGHT_UP}', 'RIGHT_UP'],
          ['%{BKY_IRREMOTE_RIGHT_DOWN}', 'RIGHT_DOWN'],
          ['%{BKY_IRREMOTE_BEACON}', 'BEACON'],
        ],
      },
      {
        type: 'field_dropdown',
        name: 'SLOT',
        options: [
          ['%{BKY_SENSOR_IRREMOTE_CHANNEL} 1', '1'],
          ['%{BKY_SENSOR_IRREMOTE_CHANNEL} 2', '2'],
          ['%{BKY_SENSOR_IRREMOTE_CHANNEL} 3', '3'],
          ['%{BKY_SENSOR_IRREMOTE_CHANNEL} 4', '4'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'INFRARED' },
    ],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_IRREMOTE_GETSAMPLE_TOOLTIP}',
  },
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
    type: 'robSensors_pintouch_getSample',
    message0: '%{BKY_SENSOR_PINTOUCH} %1 %{BKY_SENSOR_IS_PRESSED}',
    args0: [
      {
        type: 'field_dropdown',
        name: 'SENSORPORT',
        options: [
          ['0', '0'],
          ['1', '1'],
          ['2', '2'],
          ['3', '3'],
        ],
      },
    ],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  // The logo of the Calliope mini V3 and the micro:bit V2, which programs name `LOGO`.
  {
    type: 'robSensors_logotouch_getSample',
    message0: '%{BKY_SENSOR_LOGOTOUCH} %{BKY_SENSOR_IS_PRESSED}',
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_LOGOTOUCH_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'robSensors_keyc_getSample',
    message0: '%{BKY_SENSOR_KEYC} %1 %{BKY_SENSOR_IS_PRESSED}',
    args0: [
      {
        type: 'field_component_port',
        name: 'SENSORPORT',
        componentTypes: ['KEYS'],
        requires: 'callibot-key',
      },
    ],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_pin_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_PIN} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_ANALOG}', 'ANALOG'],
          ['%{BKY_MODE_DIGITAL}', 'DIGITAL'],
          ['%{BKY_MODE_PULSEHIGH}', 'PULSEHIGH'],
          ['%{BKY_MODE_PULSELOW}', 'PULSELOW'],
        ],
      },
      componentPortArg('SENSORPORT', ['DIGITALOUT', 'ANALOGOUT']),
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'mbedImage_invert',
    message0: '%{BKY_IMAGE_INVERTED} %1',
    args0: [{ type: 'input_value', name: 'VAR', check: 'Image' }],
    output: 'Image',
    colour: STANDARD_CATEGORY_COLORS.IMAGE,
    tooltip: '%{BKY_IMAGE_INVERTED_TOOLTIP}',
  },
  {
    type: 'mbedImage_shift',
    message0: '%{BKY_IMAGE_SHIFTED} %1 %2 %3',
    args0: [
      { type: 'input_value', name: 'A', check: 'Image' },
      {
        type: 'field_dropdown',
        name: 'OP',
        options: [
          ['↑', 'UP'],
          ['↓', 'DOWN'],
          ['→', 'RIGHT'],
          ['←', 'LEFT'],
        ],
      },
      { type: 'input_value', name: 'B', check: 'Number' },
    ],
    inputsInline: true,
    output: 'Image',
    colour: STANDARD_CATEGORY_COLORS.IMAGE,
    tooltip: '%{BKY_IMAGE_SHIFTED_TOOLTIP}',
  },
  {
    type: 'mbedImage_get_image',
    message0: '%1',
    args0: [{ type: 'field_predefined_image', name: 'IMAGE' }],
    output: 'Image',
    colour: STANDARD_CATEGORY_COLORS.IMAGE,
    tooltip: '%{BKY_IMAGE_GET_TOOLTIP}',
    extensions: ['edu_predefined_image_editing'],
  },
];

/** A pixel as the image stores it: empty (off), a brightness from 1 to 8, or `#` (brightest). */
export type Pixel = '' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '#';

const DIMMED_PIXELS: readonly Pixel[] = ['1', '2', '3', '4', '5', '6', '7', '8'];

/** The pixel a text stands for: `0` is off and `9` the brightest; anything else is refused. */
export function normalizePixel(text: string): Pixel | null {
  const pixel = text.trim().slice(0, 1);
  if (pixel === '' || pixel === '0') return '';
  if (pixel === '#' || pixel === '9') return '#';
  return DIMMED_PIXELS.find((p) => p === pixel) ?? null;
}

/** The pixel of a brightness from 0 to 9. */
export function pixelOfBrightness(brightness: number): Pixel {
  return normalizePixel(String(Math.max(0, Math.min(9, Math.round(brightness))))) ?? '';
}
