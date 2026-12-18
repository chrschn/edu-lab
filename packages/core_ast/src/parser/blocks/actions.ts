import { isEv3Picture } from '@edulab/platforms';
import type { MotionKitDirection, NepoExpr, NepoStmt, RadioDataType } from '../../ast/nodes.js';
import { isSpeechLanguage } from '../../ast/speech_language.js';
import type { BlockParser, BlocklyBlockState } from '../block_state.js';
import {
  defaultBoolConst,
  defaultNumConst,
  defaultStringConst,
  getEnumField,
  getFieldString,
  getInputBlock,
  normalizeDataType,
  optionalInput,
} from '../block_state.js';

/** Name of the EV3's built-in brick light in its configuration. */
const EV3_BRICK_LIGHT_PORT = '_L';

/** The block's `REGULATION` checkbox; unset on blocks without one. */
function regulation(block: BlocklyBlockState): boolean | undefined {
  const value = getFieldString(block, 'REGULATION');
  return value ? value.toUpperCase() === 'TRUE' : undefined;
}

/** The message type of a radio block's `TYPE` dropdown; unknown types are numbers. */
function radioDataType(block: BlocklyBlockState): RadioDataType {
  const type = normalizeDataType(getFieldString(block, 'TYPE', 'Number'));
  return type === 'BOOLEAN' || type === 'STRING' ? type : 'NUMBER';
}

/** The direction of a Motion Kit dropdown; unknown ones stop the motor. */
function motionKitDirection(block: BlocklyBlockState, field: string): MotionKitDirection {
  const direction = getFieldString(block, field, 'FOREWARD');
  return direction === 'FOREWARD' || direction === 'BACKWARD' ? direction : 'OFF';
}

/** The value of an empty connection input. */
const NO_CONNECTION: NepoExpr = {
  kind: 'NullConst',
  meta: { blockId: 'synthetic-null', blockType: 'logic_null' },
};

/** Parsers of the robot actions and the neural network blocks that are statements. */
export const ACTIONS_STATEMENTS: ReadonlyArray<BlockParser<NepoStmt>> = [
  // Differential Drive Actions
  {
    types: ['robActions_motorDiff_on', 'robActions_motorDiff_on_for'],
    parse: (block, meta, parse) => {
      const direction =
        getFieldString(block, 'DIRECTION', 'FOREWARD').toUpperCase() === 'BACKWARD'
          ? 'BACKWARD'
          : 'FOREWARD';
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'DriveActionStmt',
        meta,
        direction,
        speed: parse.expr(getInputBlock(block, 'POWER') ?? defaultNumConst(50)),
        distance: optionalInput(block, 'DISTANCE', block.type.endsWith('_for'), parse),
        actorPort: actorPort || undefined,
        regulated: regulation(block),
      };
    },
  },
  {
    types: ['robActions_motorDiff_curve', 'robActions_motorDiff_curve_for'],
    parse: (block, meta, parse) => {
      const direction =
        getFieldString(block, 'DIRECTION', 'FOREWARD').toUpperCase() === 'BACKWARD'
          ? 'BACKWARD'
          : 'FOREWARD';
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'CurveActionStmt',
        meta,
        direction,
        speedLeft: parse.expr(getInputBlock(block, 'POWER_LEFT') ?? defaultNumConst(30)),
        speedRight: parse.expr(getInputBlock(block, 'POWER_RIGHT') ?? defaultNumConst(60)),
        distance: optionalInput(block, 'DISTANCE', block.type.endsWith('_for'), parse),
        actorPort: actorPort || undefined,
        regulated: regulation(block),
      };
    },
  },
  {
    types: ['robActions_motorDiff_turn', 'robActions_motorDiff_turn_for'],
    parse: (block, meta, parse) => {
      const direction =
        getFieldString(block, 'DIRECTION', 'RIGHT').toUpperCase() === 'LEFT' ? 'LEFT' : 'RIGHT';
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'TurnActionStmt',
        meta,
        direction,
        speed: parse.expr(getInputBlock(block, 'POWER') ?? defaultNumConst(50)),
        angle: optionalInput(block, 'DEGREE', block.type.endsWith('_for'), parse),
        actorPort: actorPort || undefined,
        regulated: regulation(block),
      };
    },
  },
  {
    types: ['robActions_motorDiff_stop'],
    parse: (block, meta) => {
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      const mode = getFieldString(block, 'MODE');
      return {
        kind: 'StopDriveStmt',
        meta,
        actorPort: actorPort || undefined,
        mode: mode === 'FLOAT' || mode === 'NONFLOAT' ? mode : undefined,
      };
    },
  },
  // Single Motor & Servo Actions
  {
    types: [
      'robActions_motor_on',
      'robActions_motor_on_for',
      'robActions_motor_on_for_ardu',
      'robActions_servo_on_for_ardu',
      'mbedActions_motor_on',
    ],
    parse: (block, meta, parse) => {
      const port = getFieldString(block, 'MOTORPORT', 'A');
      const isServo = block.type.includes('servo') || block.type === 'robActions_motor_on_for_ardu';
      const durationMode = getEnumField(
        block,
        'MOTORROTATION',
        ['DEGREE', 'ROTATIONS', 'DISTANCE', 'MILLISECONDS'] as const,
        'ROTATIONS',
        true,
      );
      const durationValue = optionalInput(
        block,
        'VALUE',
        block.type === 'robActions_motor_on_for',
        parse,
      );
      return {
        kind: 'MotorOnActionStmt',
        meta,
        port,
        speed: parse.expr(getInputBlock(block, 'POWER') ?? defaultNumConst(50)),
        durationMode: durationValue ? durationMode : undefined,
        durationValue,
        isServo,
        regulated: regulation(block),
      };
    },
  },
  {
    types: ['robCommunication_sendBlock'],
    parse: (block, meta, parse) => {
      return {
        kind: 'BluetoothSendStmt',
        meta,
        message: parse.expr(getInputBlock(block, 'sendData') ?? defaultStringConst('')),
        connection: parse.expr(getInputBlock(block, 'CONNECTION') ?? NO_CONNECTION),
      };
    },
  },
  {
    types: ['mbedCommunication_sendBlock'],
    parse: (block, meta, parse) => {
      const power = Number(getFieldString(block, 'POWER', '7'));
      return {
        kind: 'RadioSendStmt',
        meta,
        dataType: radioDataType(block),
        power: Number.isInteger(power) ? Math.min(Math.max(power, 0), 7) : 7,
        message: parse.expr(getInputBlock(block, 'sendData') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['robCommunication_ir_sendBlock'],
    parse: (block, meta, parse) => {
      return {
        kind: 'IrSendStmt',
        meta,
        dataType: 'STRING',
        message: parse.expr(getInputBlock(block, 'sendData') ?? defaultStringConst('')),
      };
    },
  },
  // The codes from 0 to 255 that BOB3 and ROB3RTA send each other.
  {
    types: ['bob3Communication_sendBlock'],
    parse: (block, meta, parse) => {
      return {
        kind: 'IrSendStmt',
        meta,
        dataType: 'NUMBER',
        message: parse.expr(getInputBlock(block, 'sendData') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['bob3Actions_remember'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RememberStmt',
        meta,
        value: parse.expr(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['mbedCommunication_setChannel'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RadioSetChannelStmt',
        meta,
        channel: parse.expr(getInputBlock(block, 'CONNECTION') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['robActions_motor_setPower'],
    parse: (block, meta, parse) => {
      return {
        kind: 'MotorSetPowerActionStmt',
        meta,
        port: getFieldString(block, 'MOTORPORT', 'B'),
        power: parse.expr(getInputBlock(block, 'POWER') ?? defaultNumConst(30)),
      };
    },
  },
  {
    types: ['robActions_motor_stop', 'mbedActions_motor_stop'],
    parse: (block, meta) => {
      return {
        kind: 'MotorStopActionStmt',
        meta,
        port: getFieldString(block, 'MOTORPORT', 'A'),
        mode: getEnumField(block, 'MODE', ['FLOAT', 'NONFLOAT'] as const, 'FLOAT'),
      };
    },
  },
  {
    types: ['mbedActions_motors_on'],
    parse: (block, meta, parse) => ({
      kind: 'MotorPairOnActionStmt',
      meta,
      portA: getFieldString(block, 'A', 'A'),
      portB: getFieldString(block, 'B', 'B'),
      speedA: parse.expr(getInputBlock(block, 'POWER_A') ?? defaultNumConst(30)),
      speedB: parse.expr(getInputBlock(block, 'POWER_B') ?? defaultNumConst(30)),
    }),
  },
  {
    types: ['mbedActions_motors_stop'],
    parse: (_block, meta) => ({ kind: 'MotorPairStopActionStmt', meta }),
  },
  // The Motion Kit's right motor is on C16, its left one on C17.
  {
    types: ['mbedActions_motionkit_single_set'],
    parse: (block, meta) => {
      const motor = getFieldString(block, 'MOTORPORT', 'BOTH');
      const direction = motionKitDirection(block, 'DIRECTION');
      return {
        kind: 'MotionKitActionStmt',
        meta,
        right: motor === 'C17' ? undefined : direction,
        left: motor === 'C16' ? undefined : direction,
      };
    },
  },
  {
    types: ['mbedActions_motionkit_dual_set'],
    parse: (block, meta) => ({
      kind: 'MotionKitActionStmt',
      meta,
      right: motionKitDirection(block, 'DIRECTION_RIGHT'),
      left: motionKitDirection(block, 'DIRECTION_LEFT'),
    }),
  },
  // Display Actions
  {
    types: ['robActions_display_text', 'mbedActions_display_text'],
    parse: (block, meta, parse) => {
      return {
        kind: 'DisplayTextActionStmt',
        meta,
        mode:
          getFieldString(block, 'TYPE', 'TEXT').toUpperCase() === 'CHARACTER'
            ? 'CHARACTER'
            : 'TEXT',
        text: parse.expr(getInputBlock(block, 'OUT') ?? defaultStringConst('Hallo')),
        col: getInputBlock(block, 'COL') ? parse.expr(getInputBlock(block, 'COL')) : undefined,
        row: getInputBlock(block, 'ROW') ? parse.expr(getInputBlock(block, 'ROW')) : undefined,
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: [
      'robActions_display_picture',
      'robActions_display_picture_new',
      'mbedActions_display_image',
    ],
    parse: (block, meta, parse) => {
      // The EV3 blocks choose a predefined picture, the others take an image.
      const picture = getFieldString(block, 'PICTURE');
      if (picture || block.type === 'robActions_display_picture') {
        return {
          kind: 'ShowPictureActionStmt',
          meta,
          // An unknown picture, e.g. from edited XML, shows the first one.
          picture: isEv3Picture(picture) ? picture : 'OLDGLASSES',
          x: parse.expr(getInputBlock(block, 'X') ?? defaultNumConst(0)),
          y: parse.expr(getInputBlock(block, 'Y') ?? defaultNumConst(0)),
        };
      }
      return {
        kind: 'DisplayImageActionStmt',
        meta,
        mode:
          getFieldString(block, 'TYPE', 'IMAGE').toUpperCase() === 'ANIMATION'
            ? 'ANIMATION'
            : 'IMAGE',
        image: parse.expr(getInputBlock(block, 'VALUE')),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: ['robActions_display_clear', 'mbedActions_display_clear'],
    parse: (block, meta) => {
      return {
        kind: 'ClearDisplayActionStmt',
        meta,
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  // Matrix display of the Calliope and micro:bit: brightness 0 to 9, x and y from 0 at the top left
  {
    types: ['mbedActions_display_setBrightness'],
    parse: (block, meta, parse) => {
      return {
        kind: 'DisplaySetBrightnessActionStmt',
        meta,
        brightness: parse.expr(getInputBlock(block, 'BRIGHTNESS') ?? defaultNumConst(9)),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: ['mbedActions_switch_led_matrix'],
    parse: (block, meta) => ({
      kind: 'SwitchLedMatrixActionStmt',
      meta,
      on: getFieldString(block, 'STATE', 'ON') !== 'OFF',
    }),
  },
  // Legacy blocks have no port; the Grove socket takes one module of each kind.
  {
    types: ['mbedActions_fourDigitDisplay_show'],
    parse: (block, meta, parse) => ({
      kind: 'FourDigitDisplayShowActionStmt',
      meta,
      port: getFieldString(block, 'ACTORPORT', ''),
      value: parse.expr(getInputBlock(block, 'VALUE') ?? defaultNumConst(1234)),
      position: parse.expr(getInputBlock(block, 'POSITION') ?? defaultNumConst(0)),
      colon: parse.expr(getInputBlock(block, 'COLON') ?? defaultBoolConst(true)),
    }),
  },
  {
    types: ['mbedActions_fourDigitDisplay_clear'],
    parse: (block, meta) => ({
      kind: 'FourDigitDisplayClearActionStmt',
      meta,
      port: getFieldString(block, 'ACTORPORT', ''),
    }),
  },
  {
    types: ['mbedActions_ledBar_set'],
    parse: (block, meta, parse) => ({
      kind: 'LedBarSetActionStmt',
      meta,
      port: getFieldString(block, 'ACTORPORT', ''),
      led: parse.expr(getInputBlock(block, 'X') ?? defaultNumConst(0)),
      brightness: parse.expr(getInputBlock(block, 'BRIGHTNESS') ?? defaultNumConst(5)),
    }),
  },
  {
    types: ['mbedActions_display_setPixel'],
    parse: (block, meta, parse) => {
      return {
        kind: 'DisplaySetPixelActionStmt',
        meta,
        x: parse.expr(getInputBlock(block, 'X') ?? defaultNumConst(0)),
        y: parse.expr(getInputBlock(block, 'Y') ?? defaultNumConst(0)),
        brightness: parse.expr(getInputBlock(block, 'BRIGHTNESS') ?? defaultNumConst(9)),
      };
    },
  },
  // LED & Light Actions
  {
    types: [
      'robActions_led_on',
      'mbedActions_leds_on',
      'actions_rgbLed_on',
      'robActions_rgbLed_on',
    ],
    parse: (block, meta, parse) => {
      // Legacy blocks name the colour input `COLOUR`; only some of them have one.
      const color = optionalInput(
        block,
        getInputBlock(block, 'COLOUR') ? 'COLOUR' : 'COLOR',
        block.type === 'robActions_led_on',
        parse,
      );
      const slot = getFieldString(block, 'SLOT', '');
      return {
        kind: 'LedOnActionStmt',
        meta,
        port: getFieldString(block, 'ACTORPORT', 'R'),
        color,
        brightness: getInputBlock(block, 'BRIGHTNESS')
          ? parse.expr(getInputBlock(block, 'BRIGHTNESS'))
          : undefined,
        ledIndex: getInputBlock(block, 'LED') ? parse.expr(getInputBlock(block, 'LED')) : undefined,
        ...(slot ? { slot } : {}),
      };
    },
  },
  {
    types: [
      'robActions_led_off',
      'mbedActions_leds_off',
      'actions_rgbLed_off',
      'robActions_rgbLed_off',
    ],
    parse: (block, meta, parse) => {
      const slot = getFieldString(block, 'SLOT', '');
      return {
        kind: 'LedOffActionStmt',
        meta,
        port: getFieldString(block, 'ACTORPORT', 'R'),
        ledIndex: getInputBlock(block, 'LED') ? parse.expr(getInputBlock(block, 'LED')) : undefined,
        ...(slot ? { slot } : {}),
      };
    },
  },
  {
    types: ['robActions_led_switch'],
    parse: (block, meta) => {
      const port = getFieldString(block, 'ACTORPORT', 'LED_3');
      return getFieldString(block, 'MODE', 'ON') === 'OFF'
        ? { kind: 'LedOffActionStmt', meta, port }
        : { kind: 'LedOnActionStmt', meta, port };
    },
  },
  // The EV3 brick light
  {
    types: ['robActions_brickLight_on'],
    parse: (block, meta) => {
      return {
        kind: 'StatusLightActionStmt',
        meta,
        port: EV3_BRICK_LIGHT_PORT,
        mode: getEnumField(
          block,
          'MODE',
          ['ON', 'OFF', 'FLASH', 'DOUBLE_FLASH', 'RESET'] as const,
          'ON',
        ),
        color: getEnumField(
          block,
          'COLOUR',
          ['GREEN', 'ORANGE', 'RED', 'YELLOW'] as const,
          'GREEN',
        ),
      };
    },
  },
  {
    types: ['robActions_brickLight_off'],
    parse: (block, meta) => {
      return {
        kind: 'StatusLightActionStmt',
        meta,
        port: EV3_BRICK_LIGHT_PORT,
        mode: getFieldString(block, 'MODE', 'OFF') === 'RESET' ? 'RESET' : 'OFF',
      };
      // Sound Actions
    },
  },
  {
    types: ['robActions_play_tone', 'mbedActions_play_tone'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ToneActionStmt',
        meta,
        frequency: parse.expr(getInputBlock(block, 'FREQUENCE') ?? defaultNumConst(300)),
        duration: parse.expr(getInputBlock(block, 'DURATION') ?? defaultNumConst(100)),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: ['robActions_play_note', 'mbedActions_play_note'],
    parse: (block, meta) => {
      return {
        kind: 'PlayNoteActionStmt',
        meta,
        frequency: Number(getFieldString(block, 'FREQUENCE', '261.626')),
        duration: Number(getFieldString(block, 'DURATION', '500')),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: ['robActions_play_file'],
    parse: (block, meta) => {
      return {
        kind: 'PlayFileActionStmt',
        meta,
        fileName: getFieldString(block, 'FILE', '1'),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: ['robActions_play_expression'],
    parse: (block, meta) => ({
      kind: 'PlayFileActionStmt',
      meta,
      fileName: getFieldString(block, 'FILE', 'GIGGLE'),
    }),
  },
  {
    types: ['robActions_sound_toggle'],
    parse: (block, meta) => ({
      kind: 'SpeakerSwitchActionStmt',
      meta,
      on: getFieldString(block, 'MODE', 'ON') !== 'OFF',
    }),
  },
  {
    types: ['robActions_play_setVolume'],
    parse: (block, meta, parse) => {
      return {
        kind: 'SetVolumeActionStmt',
        meta,
        volume: parse.expr(getInputBlock(block, 'VOLUME') ?? defaultNumConst(50)),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  {
    types: ['robActions_setLanguage'],
    parse: (block, meta) => {
      const language = getFieldString(block, 'LANGUAGE', 'ENGLISH').toUpperCase();
      return {
        kind: 'SetLanguageActionStmt',
        meta,
        // Languages of other robots, e.g. of the NAO, fall back to English.
        language: isSpeechLanguage(language) ? language : 'ENGLISH',
      };
    },
  },
  {
    types: ['robActions_sayText', 'robActions_sayText_parameters'],
    parse: (block, meta, parse) => {
      const withParameters = block.type === 'robActions_sayText_parameters';
      return {
        kind: 'SayTextActionStmt',
        meta,
        text: parse.expr(getInputBlock(block, 'OUT') ?? defaultStringConst('Hello')),
        speed: optionalInput(block, 'VOICESPEED', withParameters, parse),
        pitch: optionalInput(block, 'VOICEPITCH', withParameters, parse),
      };
    },
  },
  {
    types: ['robActions_set_relay'],
    parse: (block, meta) => ({
      kind: 'RelayActionStmt',
      meta,
      port: getFieldString(block, 'ACTORPORT', ''),
      on: getFieldString(block, 'RELAYSTATE', 'ON').toUpperCase() !== 'OFF',
    }),
  },
  // Pin & Serial Actions
  {
    types: ['robActions_write_pin', 'mbedActions_write_to_pin'],
    parse: (block, meta, parse) => {
      return {
        kind: 'PinWriteActionStmt',
        meta,
        pin: getFieldString(block, 'PIN', '0'),
        mode:
          getFieldString(block, 'VALUETYPE', 'DIGITAL').toUpperCase() === 'ANALOG'
            ? 'ANALOG'
            : 'DIGITAL',
        value: parse.expr(getInputBlock(block, 'VALUE') ?? defaultNumConst(1)),
      };
    },
  },
  {
    types: ['robActions_serial_print'],
    parse: (block, meta, parse) => {
      return {
        kind: 'SerialWriteActionStmt',
        meta,
        value: parse.expr(getInputBlock(block, 'OUT') ?? defaultStringConst('')),
      };
    },
  },
  // Neural Network (`xNN`) Statements
  {
    types: ['robActions_nnstep'],
    parse: (_block, meta) => {
      return { kind: 'NnStepStmt', meta };
    },
  },
  {
    types: ['robActions_set_inputneuron_val'],
    parse: (block, meta, parse) => {
      return {
        kind: 'NnSetInputNeuronStmt',
        meta,
        neuronName: getFieldString(block, 'NAME', 'i1'),
        value: parse.expr(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['robActions_set_weight'],
    parse: (block, meta, parse) => {
      return {
        kind: 'NnSetWeightStmt',
        meta,
        fromNeuron: getFieldString(block, 'FROM', 'i1'),
        toNeuron: getFieldString(block, 'TO', 'o1'),
        value: parse.expr(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['robActions_set_bias'],
    parse: (block, meta, parse) => {
      return {
        kind: 'NnSetBiasStmt',
        meta,
        neuronName: getFieldString(block, 'NAME', 'o1'),
        value: parse.expr(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    },
  },
];

/** Parsers of the robot actions that are values. */
export const ACTIONS_EXPRESSIONS: ReadonlyArray<BlockParser<NepoExpr>> = [
  {
    types: ['robActions_motor_getPower'],
    parse: (block, meta) => {
      return { kind: 'MotorGetPowerExpr', meta, port: getFieldString(block, 'MOTORPORT', 'B') };
    },
  },
  {
    types: ['mbedActions_display_getBrightness'],
    parse: (_block, meta) => {
      return { kind: 'DisplayGetBrightnessExpr', meta };
    },
  },
  {
    types: ['mbedActions_display_getPixel'],
    parse: (block, meta, parse) => {
      return {
        kind: 'DisplayGetPixelExpr',
        meta,
        x: parse.expr(getInputBlock(block, 'X') ?? defaultNumConst(0)),
        y: parse.expr(getInputBlock(block, 'Y') ?? defaultNumConst(0)),
      };
    },
  },
  {
    types: ['robActions_play_getVolume'],
    parse: (block, meta) => {
      return {
        kind: 'GetVolumeExpr',
        meta,
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    },
  },
  // Bluetooth connections of the EV3; messages are texts.
  {
    types: ['robCommunication_startConnection'],
    parse: (block, meta, parse) => {
      return {
        kind: 'BluetoothConnectExpr',
        meta,
        address: parse.expr(getInputBlock(block, 'ADDRESS') ?? defaultStringConst('')),
      };
    },
  },
  {
    types: ['robCommunication_waitForConnection'],
    parse: (_block, meta) => {
      return { kind: 'BluetoothWaitForConnectionExpr', meta };
    },
  },
  {
    types: ['robCommunication_receiveBlock'],
    parse: (block, meta, parse) => {
      return {
        kind: 'BluetoothReceiveExpr',
        meta,
        connection: parse.expr(getInputBlock(block, 'CONNECTION') ?? NO_CONNECTION),
      };
    },
  },
  {
    types: ['robCommunication_ir_receiveBlock'],
    parse: (_block, meta) => {
      return { kind: 'IrReceiveExpr', meta, dataType: 'STRING' };
    },
  },
  {
    types: ['bob3Communication_receiveBlock'],
    parse: (_block, meta) => {
      return { kind: 'IrReceiveExpr', meta, dataType: 'NUMBER' };
    },
  },
  {
    types: ['bob3Actions_recall'],
    parse: (_block, meta) => {
      return { kind: 'RecallExpr', meta };
    },
  },
  {
    types: ['mbedCommunication_receiveBlock'],
    parse: (block, meta) => {
      return { kind: 'RadioReceiveExpr', meta, dataType: radioDataType(block) };
    },
  },
  {
    types: ['robCommunication_checkConnection'],
    parse: (block, meta, parse) => {
      return {
        kind: 'BluetoothCheckConnectExpr',
        meta,
        connection: parse.expr(getInputBlock(block, 'CONNECTION') ?? NO_CONNECTION),
      };
    },
  },
];
