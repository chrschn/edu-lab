import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';
import { componentPortArg } from './component_port_arg.js';

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/**
 * The notes from C3 to B5, with their frequency as the value, e.g. `261.626` for C4: the keys
 * of the legacy lab's piano, so that its programs keep their notes.
 */
const NOTE_OPTIONS: Array<[string, string]> = Array.from({ length: 36 }, (_, i) => {
  // The 28th key of a piano is C3, the 49th A4 at 440 Hz.
  const frequency = Math.round(440000 * 2 ** ((i + 28 - 49) / 12)) / 1000;
  const name = `${NOTE_NAMES[i % 12]}${3 + Math.floor(i / 12)}`;
  return [name, String(frequency)];
});

/** The message types of the radio blocks. */
const RADIO_DATA_TYPES: Array<[string, string]> = [
  ['%{BKY_VARIABLES_TYPE_NUMBER}', 'Number'],
  ['%{BKY_VARIABLES_TYPE_BOOLEAN}', 'Boolean'],
  ['%{BKY_VARIABLES_TYPE_STRING}', 'String'],
];

/** Blockly JSON definitions of the blocks for robot actions: driving, motors, display, lights, sound and pins. */
export const ACTION_BLOCKS: NepoBlockJson[] = [
  // ACTION > DRIVE blocks
  {
    type: 'robActions_motorDiff_on_for',
    message0: '%{BKY_MOTOR_DRIVE} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_DISTANCE} %3',
    args0: [
      {
        type: 'field_dropdown',
        name: 'DIRECTION',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
        ],
      },
      { type: 'input_value', name: 'POWER', check: 'Number' },
      { type: 'input_value', name: 'DISTANCE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motorDiff_on',
    message0: '%{BKY_MOTOR_DRIVE} %1 %{BKY_MOTOR_SPEED} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'DIRECTION',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
        ],
      },
      { type: 'input_value', name: 'POWER', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motorDiff_stop',
    message0: '%{BKY_MOTOR_STOP}',
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motorDiff_turn_for',
    message0: '%{BKY_MOTOR_TURN} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_DEGREE} %3',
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
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motorDiff_turn',
    message0: '%{BKY_MOTOR_TURN} %1 %{BKY_MOTOR_SPEED} %2',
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
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motorDiff_curve_for',
    message0:
      '%{BKY_MOTOR_STEER} %1 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_LEFT} %2 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_RIGHT} %3 %{BKY_MOTOR_DISTANCE} %4',
    args0: [
      {
        type: 'field_dropdown',
        name: 'DIRECTION',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
        ],
      },
      { type: 'input_value', name: 'POWER_LEFT', check: 'Number' },
      { type: 'input_value', name: 'POWER_RIGHT', check: 'Number' },
      { type: 'input_value', name: 'DISTANCE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motorDiff_curve',
    message0:
      '%{BKY_MOTOR_STEER} %1 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_LEFT} %2 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_RIGHT} %3',
    args0: [
      {
        type: 'field_dropdown',
        name: 'DIRECTION',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
        ],
      },
      { type: 'input_value', name: 'POWER_LEFT', check: 'Number' },
      { type: 'input_value', name: 'POWER_RIGHT', check: 'Number' },
    ],
    inputsInline: false,
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  // ACTION > MOVE blocks
  {
    type: 'robActions_motor_on',
    message0: '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2',
    args0: [
      componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER', 'SERVO']),
      { type: 'input_value', name: 'POWER', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motor_on_for',
    message0: '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2 %{BKY_FOR} %3 %4',
    args0: [
      componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER', 'SERVO', 'STEPMOTOR']),
      { type: 'input_value', name: 'POWER', check: 'Number' },
      {
        type: 'field_dropdown',
        name: 'MOTORROTATION',
        options: [
          ['%{BKY_MOTOR_ROTATION}', 'ROTATIONS'],
          ['%{BKY_MOTOR_DEGREE}', 'DEGREE'],
        ],
      },
      { type: 'input_value', name: 'VALUE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_motor_getPower',
    message0: '%{BKY_SENSOR_GET} %{BKY_ACTION_MOTOR} %1 %{BKY_MOTOR_SPEED}',
    args0: [componentPortArg('MOTORPORT', ['MOTOR'])],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTOR_GETPOWER_TOOLTIP}',
  },
  {
    type: 'robActions_motor_setPower',
    message0: '%{BKY_SET} %{BKY_ACTION_MOTOR} %1 %{BKY_MOTOR_SPEED} %2',
    args0: [
      componentPortArg('MOTORPORT', ['MOTOR']),
      { type: 'input_value', name: 'POWER', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTOR_SETPOWER_TOOLTIP}',
  },
  {
    type: 'robActions_motor_stop',
    message0: '%{BKY_MOTOR_STOP} %{BKY_ACTION_MOTOR} %1',
    args0: [componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER'])],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTOR_STOP_TOOLTIP}',
    extensions: ['edu_motor_stop_mode'],
  },
  {
    type: 'mbedActions_motors_on',
    message0:
      '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2 %3 %{BKY_ON} %{BKY_MOTOR_SPEED} %4',
    args0: [
      componentPortArg('A', ['MOTOR']),
      { type: 'input_value', name: 'POWER_A', check: 'Number' },
      componentPortArg('B', ['MOTOR']),
      { type: 'input_value', name: 'POWER_B', check: 'Number' },
    ],
    inputsInline: false,
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTOR_PAIR_ON_TOOLTIP}',
    extensions: ['edu_motor_pair'],
  },
  {
    type: 'mbedActions_motors_stop',
    message0: '%{BKY_MOTOR_STOP} %{BKY_MOTOR_PAIR_ALL}',
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTOR_PAIR_STOP_TOOLTIP}',
  },
  {
    type: 'robActions_servo_on_for_ardu',
    message0: '%{BKY_SET} %{BKY_ACTION_SERVO} %1 %{BKY_TO} ° %2',
    args0: [
      componentPortArg('MOTORPORT', ['SERVO']),
      { type: 'input_value', name: 'POWER', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  // A relay module, which switches on at LOW, as the common ones do.
  {
    type: 'robActions_set_relay',
    message0: '%{BKY_SET_RELAY} %1 %2',
    args0: [
      componentPortArg('ACTORPORT', ['RELAY']),
      {
        type: 'field_dropdown',
        name: 'RELAYSTATE',
        options: [
          ['%{BKY_ON}', 'ON'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  // ACTION > DISPLAY blocks
  {
    type: 'robActions_display_text',
    message0: '%{BKY_DISPLAY_SHOW} %1 %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'TYPE',
        options: [
          ['%{BKY_DISPLAY_TEXT}', 'TEXT'],
          ['%{BKY_DISPLAY_CHARACTER}', 'CHARACTER'],
        ],
      },
      { type: 'input_value', name: 'OUT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_display_picture_new',
    message0: '%{BKY_DISPLAY_SHOW} %{BKY_DISPLAY_IMAGE} %1',
    args0: [{ type: 'input_value', name: 'VALUE' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_display_picture',
    message0: '%{BKY_DISPLAY_SHOW} %{BKY_DISPLAY_PICTURE} %1 x %2 y %3',
    args0: [
      {
        type: 'field_dropdown',
        name: 'PICTURE',
        options: [
          ['%{BKY_DISPLAY_PICTURE_GLASSES}', 'OLDGLASSES'],
          ['%{BKY_DISPLAY_PICTURE_EYES_OPEN}', 'EYESOPEN'],
          ['%{BKY_DISPLAY_PICTURE_EYES_CLOSED}', 'EYESCLOSED'],
          ['%{BKY_DISPLAY_PICTURE_FLOWERS}', 'FLOWERS'],
          ['%{BKY_DISPLAY_PICTURE_TACHO}', 'TACHO'],
        ],
      },
      { type: 'input_value', name: 'X', check: 'Number', align: 'RIGHT' },
      { type: 'input_value', name: 'Y', check: 'Number', align: 'RIGHT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_DISPLAY_PICTURE_TOOLTIP}',
  },
  {
    type: 'robActions_display_clear',
    message0: '%{BKY_DISPLAY_CLEAR}',
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  // LEDs of a matrix display: brightness 0 to 9, x and y from 0
  {
    type: 'mbedActions_display_setBrightness',
    message0: '%{BKY_SET} %{BKY_DISPLAY_BRIGHTNESS} %1',
    args0: [{ type: 'input_value', name: 'BRIGHTNESS', check: 'Number' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_DISPLAY_SET_BRIGHTNESS_TOOLTIP}',
  },
  {
    type: 'mbedActions_display_getBrightness',
    message0: '%{BKY_SENSOR_GET} %{BKY_DISPLAY_BRIGHTNESS}',
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_DISPLAY_GET_BRIGHTNESS_TOOLTIP}',
  },
  {
    type: 'mbedActions_display_setPixel',
    message0: '%{BKY_SET} %{BKY_DISPLAY_LED} x %1 y %2 %{BKY_DISPLAY_BRIGHTNESS} %3',
    args0: [
      { type: 'input_value', name: 'X', check: 'Number' },
      { type: 'input_value', name: 'Y', check: 'Number' },
      { type: 'input_value', name: 'BRIGHTNESS', check: 'Number' },
    ],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_DISPLAY_SET_PIXEL_TOOLTIP}',
  },
  {
    type: 'mbedActions_display_getPixel',
    message0: '%{BKY_SENSOR_GET} %{BKY_DISPLAY_LED} %{BKY_DISPLAY_BRIGHTNESS} x %1 y %2',
    args0: [
      { type: 'input_value', name: 'X', check: 'Number' },
      { type: 'input_value', name: 'Y', check: 'Number' },
    ],
    inputsInline: true,
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_DISPLAY_GET_PIXEL_TOOLTIP}',
  },
  {
    type: 'robActions_serial_print',
    message0: '%{BKY_ACTION_SERIAL_PRINT} %1',
    args0: [{ type: 'input_value', name: 'OUT' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_ACTION_SERIAL_PRINT_TOOLTIP}',
  },
  // ACTION > LIGHTS blocks
  {
    type: 'robActions_led_on',
    message0: '%{BKY_LED_ON} %1 %{BKY_BRICKLIGHT_COLOR} %2',
    args0: [
      { type: 'field_component_port', name: 'ACTORPORT', sensorType: 'LED' },
      { type: 'input_value', name: 'COLOR' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_led_off',
    message0: '%{BKY_LED_OFF} %1',
    args0: [{ type: 'field_component_port', name: 'ACTORPORT', sensorType: 'LED' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  // A one-colour LED, which only turns on and off.
  {
    type: 'robActions_led_switch',
    message0: '%{BKY_SET_LED} %1 %2',
    args0: [
      componentPortArg('ACTORPORT', ['LED']),
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_ON}', 'ON'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_LED_SWITCH_TOOLTIP}',
  },
  {
    type: 'robActions_brickLight_on',
    message0: '%{BKY_TURN_BRICKLIGHT} %{BKY_BRICKLIGHT_COLOR} %1 %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'COLOUR',
        options: [
          ['%{BKY_BRICKLIGHT_GREEN}', 'GREEN'],
          ['%{BKY_BRICKLIGHT_ORANGE}', 'ORANGE'],
          ['%{BKY_BRICKLIGHT_RED}', 'RED'],
        ],
      },
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_BRICKLIGHT_ON}', 'ON'],
          ['%{BKY_BRICKLIGHT_FLASH}', 'FLASH'],
          ['%{BKY_BRICKLIGHT_DOUBLE_FLASH}', 'DOUBLE_FLASH'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_BRICKLIGHT_ON_TOOLTIP}',
  },
  {
    type: 'robActions_brickLight_off',
    message0: '%{BKY_TURN_BRICKLIGHT} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_OFF}', 'OFF'],
          ['%{BKY_RESET}', 'RESET'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_BRICKLIGHT_OFF_TOOLTIP}',
  },
  // ACTION > SOUND blocks
  {
    type: 'robActions_play_tone',
    message0: '%{BKY_PLAY} %{BKY_PLAY_FREQUENZ} %1 %{BKY_PLAY_DURATION} %2',
    args0: [
      { type: 'input_value', name: 'FREQUENCE', check: 'Number' },
      { type: 'input_value', name: 'DURATION', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    inputsInline: true,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_play_note',
    message0: '%{BKY_PLAY} %1 %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'DURATION',
        options: [
          ['%{BKY_PLAY_WHOLE}', '2000'],
          ['%{BKY_PLAY_HALF}', '1000'],
          ['%{BKY_PLAY_QUARTER}', '500'],
          ['%{BKY_PLAY_EIGHTH}', '250'],
          ['%{BKY_PLAY_SIXTEENTH}', '125'],
        ],
      },
      { type: 'field_dropdown', name: 'FREQUENCE', options: NOTE_OPTIONS },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  {
    type: 'robActions_play_setVolume',
    message0: '%{BKY_SET} %{BKY_PLAY_VOLUME} %{BKY_SENSOR_UNIT_PERCENT} %1',
    args0: [{ type: 'input_value', name: 'VOLUME', check: 'Number' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_PLAY_SETVOLUME_TOOLTIP}',
  },
  {
    type: 'robActions_sound_toggle',
    message0: '%{BKY_SPEAKER} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_ON}', 'ON'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_SOUND_TOGGLE_TOOLTIP}',
  },
  {
    type: 'robActions_play_getVolume',
    message0: '%{BKY_SENSOR_GET} %{BKY_PLAY_VOLUME} %{BKY_SENSOR_UNIT_PERCENT}',
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_PLAY_GETVOLUME_TOOLTIP}',
  },
  {
    type: 'robActions_setLanguage',
    message0: '%{BKY_SET} %{BKY_LANGUAGE} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'LANGUAGE',
        options: [
          ['%{BKY_LANGUAGE_GERMAN}', 'GERMAN'],
          ['%{BKY_LANGUAGE_ENGLISH}', 'ENGLISH'],
          ['%{BKY_LANGUAGE_FRENCH}', 'FRENCH'],
          ['%{BKY_LANGUAGE_SPANISH}', 'SPANISH'],
          ['%{BKY_LANGUAGE_ITALIAN}', 'ITALIAN'],
          ['%{BKY_LANGUAGE_DUTCH}', 'DUTCH'],
          ['%{BKY_LANGUAGE_FINNISH}', 'FINNISH'],
          ['%{BKY_LANGUAGE_POLISH}', 'POLISH'],
          ['%{BKY_LANGUAGE_RUSSIAN}', 'RUSSIAN'],
          ['%{BKY_LANGUAGE_TURKISH}', 'TURKISH'],
          ['%{BKY_LANGUAGE_CZECH}', 'CZECH'],
          ['%{BKY_LANGUAGE_PORTUGUESE}', 'PORTUGUESE'],
          ['%{BKY_LANGUAGE_DANISH}', 'DANISH'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_SETLANGUAGE_TOOLTIP}',
  },
  {
    type: 'robActions_sayText',
    message0: '%{BKY_SAY} %1',
    args0: [{ type: 'input_value', name: 'OUT' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_SAY_TOOLTIP}',
  },
  {
    type: 'robActions_sayText_parameters',
    message0: '%{BKY_SAY} %1 %{BKY_VOICE_SPEED} %2 %{BKY_VOICE_PITCH} %3',
    args0: [
      { type: 'input_value', name: 'OUT' },
      { type: 'input_value', name: 'VOICESPEED', check: 'Number', align: 'RIGHT' },
      { type: 'input_value', name: 'VOICEPITCH', check: 'Number', align: 'RIGHT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_SAY_PARAMETERS_TOOLTIP}',
  },
  // MESSAGES blocks: Bluetooth connections, which send texts
  {
    type: 'robCommunication_startConnection',
    message0: '%{BKY_CONNECTION_CONNECT} %1',
    args0: [{ type: 'input_value', name: 'ADDRESS', check: 'String' }],
    output: 'Connection',
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_START_TOOLTIP}',
  },
  {
    type: 'robCommunication_waitForConnection',
    message0: '%{BKY_CONNECTION_WAIT_FOR_CONNECTION}',
    output: 'Connection',
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_WAIT_TOOLTIP}',
  },
  {
    type: 'robCommunication_sendBlock',
    message0: '%{BKY_CONNECTION_SEND_DATA} %1 %2 %{BKY_CONNECTION_TO_CONNECTION} %3',
    args0: [
      {
        type: 'field_dropdown',
        name: 'TYPE',
        options: [['%{BKY_VARIABLES_TYPE_STRING}', 'String']],
      },
      { type: 'input_value', name: 'sendData' },
      { type: 'input_value', name: 'CONNECTION', check: 'Connection', align: 'RIGHT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_SEND_TOOLTIP}',
  },
  {
    type: 'robCommunication_receiveBlock',
    message0: '%{BKY_CONNECTION_RECEIVED_DATA} %1 %{BKY_CONNECTION_FROM_CONNECTION} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'TYPE',
        options: [['%{BKY_VARIABLES_TYPE_STRING}', 'String']],
      },
      { type: 'input_value', name: 'CONNECTION', check: 'Connection' },
    ],
    output: 'String',
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_RECEIVE_TOOLTIP}',
  },
  // Texts sent by infrared light to a robot facing this one, e.g. between mBots.
  {
    type: 'robCommunication_ir_sendBlock',
    message0: '%{BKY_CONNECTION_SEND_DATA} %1',
    args0: [{ type: 'input_value', name: 'sendData', check: 'String', align: 'RIGHT' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_IR_SEND_TOOLTIP}',
  },
  {
    type: 'robCommunication_ir_receiveBlock',
    message0: '%{BKY_CONNECTION_RECEIVED_DATA}',
    output: 'String',
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_IR_RECEIVE_TOOLTIP}',
  },
  // Codes from 0 to 255 sent by infrared light between BOB3s and ROB3RTAs.
  {
    type: 'bob3Communication_sendBlock',
    message0: '%{BKY_CONNECTION_SEND_DATA} %1',
    args0: [{ type: 'input_value', name: 'sendData', check: 'Number', align: 'RIGHT' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_IR_CODE_SEND_TOOLTIP}',
  },
  {
    type: 'bob3Communication_receiveBlock',
    message0: '%{BKY_CONNECTION_RECEIVED_DATA}',
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_IR_CODE_RECEIVE_TOOLTIP}',
  },
  // A number that the robot keeps when it is switched off.
  {
    type: 'bob3Actions_remember',
    message0: '%{BKY_BOB3_REMEMBER_NUMBER} %1',
    args0: [{ type: 'input_value', name: 'VALUE', check: 'Number' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_BOB3_REMEMBER_NUMBER_TOOLTIP}',
  },
  {
    type: 'bob3Actions_recall',
    message0: '%{BKY_BOB3_RECALL_NUMBER}',
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_BOB3_RECALL_NUMBER_TOOLTIP}',
  },
  {
    type: 'robCommunication_checkConnection',
    message0: '%{BKY_CONNECTION_CHECK}',
    args0: [{ type: 'input_value', name: 'CONNECTION', check: 'Connection' }],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_CHECK_TOOLTIP}',
  },
  // MESSAGES blocks: radio messages between boards; the type checks follow the TYPE dropdowns.
  {
    type: 'mbedCommunication_sendBlock',
    message0: '%{BKY_CONNECTION_SEND_DATA} %1 %2 %{BKY_CONNECTION_POWER} %3 %4',
    args0: [
      { type: 'field_dropdown', name: 'TYPE', options: RADIO_DATA_TYPES },
      { type: 'input_value', name: 'sendData', align: 'RIGHT' },
      {
        type: 'field_dropdown',
        name: 'POWER',
        options: Array.from({ length: 8 }, (_, i): [string, string] => [String(i), String(i)]),
      },
      { type: 'input_dummy', align: 'RIGHT' },
    ],
    inputsInline: false,
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_MBED_SEND_TOOLTIP}',
  },
  {
    type: 'mbedCommunication_receiveBlock',
    message0: '%{BKY_CONNECTION_RECEIVED_DATA} %1',
    args0: [{ type: 'field_dropdown', name: 'TYPE', options: RADIO_DATA_TYPES }],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_MBED_RECEIVE_TOOLTIP}',
  },
  {
    type: 'mbedCommunication_setChannel',
    message0: '%{BKY_CONNECTION_SET_CHANNEL}',
    args0: [{ type: 'input_value', name: 'CONNECTION', check: 'Number' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.MESSAGES,
    tooltip: '%{BKY_CONNECTION_SET_CHANNEL_TOOLTIP}',
  },
  // ACTION > PIN blocks
  {
    type: 'robActions_write_pin',
    message0: '%{BKY_PIN_WRITE} %1 %{BKY_SENSOR_PIN} %2 %3',
    args0: [
      {
        type: 'field_dropdown',
        name: 'VALUETYPE',
        options: [
          ['%{BKY_MODE_DIGITAL}', 'DIGITAL'],
          ['%{BKY_MODE_ANALOG}', 'ANALOG'],
        ],
      },
      componentPortArg('PIN', ['DIGITALIN', 'ANALOGIN']),
      { type: 'input_value', name: 'VALUE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
  },
  // The Calliope's add-on modules
  {
    type: 'mbedActions_ledBar_set',
    message0: '%{BKY_SET} %{BKY_LEDBAR} %1 LED %2 %{BKY_DISPLAY_BRIGHTNESS} %3',
    args0: [
      componentPortArg('ACTORPORT', ['LEDBAR']),
      { type: 'input_value', name: 'X', check: 'Number' },
      { type: 'input_value', name: 'BRIGHTNESS', check: 'Number', align: 'RIGHT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_LEDBAR_SET_TOOLTIP}',
  },
  {
    type: 'mbedActions_fourDigitDisplay_show',
    message0:
      '%{BKY_DISPLAY_SHOW} %{BKY_FOURDIGITDISPLAY} %1 %{BKY_VARIABLES_TYPE_NUMBER} %2 %{BKY_FOURDIGITDISPLAY_FROM_POSITION} %3 %{BKY_FOURDIGITDISPLAY_COLON} %4',
    args0: [
      componentPortArg('ACTORPORT', ['FOURDIGITDISPLAY']),
      { type: 'input_value', name: 'VALUE', check: 'Number' },
      { type: 'input_value', name: 'POSITION', check: 'Number', align: 'RIGHT' },
      { type: 'input_value', name: 'COLON', check: 'Boolean', align: 'RIGHT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_FOURDIGITDISPLAY_SHOW_TOOLTIP}',
  },
  {
    type: 'mbedActions_fourDigitDisplay_clear',
    message0: '%{BKY_DISPLAY_CLEAR_MODULE} %{BKY_FOURDIGITDISPLAY} %1',
    args0: [componentPortArg('ACTORPORT', ['FOURDIGITDISPLAY'])],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_FOURDIGITDISPLAY_CLEAR_TOOLTIP}',
  },
  // The Motion Kit's right motor is on C16, its left one on C17.
  {
    type: 'mbedActions_motionkit_single_set',
    message0: '%{BKY_MOTIONKIT} %1 %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MOTORPORT',
        options: [
          ['%{BKY_LEFT}', 'C17'],
          ['%{BKY_RIGHT}', 'C16'],
          ['%{BKY_MOTIONKIT_BOTH}', 'BOTH'],
        ],
      },
      {
        type: 'field_dropdown',
        name: 'DIRECTION',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTIONKIT_SINGLE_TOOLTIP}',
  },
  {
    type: 'mbedActions_motionkit_dual_set',
    message0: '%{BKY_MOTIONKIT} %{BKY_LEFT} %1 %2 %{BKY_RIGHT} %3 %4',
    args0: [
      {
        type: 'field_dropdown',
        name: 'DIRECTION_LEFT',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
      { type: 'input_dummy' },
      {
        type: 'field_dropdown',
        name: 'DIRECTION_RIGHT',
        options: [
          ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
          ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
      { type: 'input_dummy', align: 'RIGHT' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_MOTIONKIT_DUAL_TOOLTIP}',
  },
  {
    type: 'mbedActions_switch_led_matrix',
    message0: '%{BKY_LED_MATRIX_SWITCH} %{BKY_LED_MATRIX} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'STATE',
        options: [
          ['%{BKY_ON}', 'ON'],
          ['%{BKY_OFF}', 'OFF'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_LED_MATRIX_SWITCH_TOOLTIP}',
  },
];
