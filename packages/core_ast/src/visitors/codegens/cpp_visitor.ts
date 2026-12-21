import type {
  CodegenProfile,
  CodegenRuntime,
  ConfigurationModel,
  NnActivation,
} from '@edulab/protocol';
import { fittedImage } from '@edulab/platforms';
import { ARDUINO_SERIAL_BAUD_RATE, C, isOfType } from '@edulab/protocol';
import type {
  ImageShiftDirection,
  NepoDataType,
  NepoExpr,
  NepoMethodDecl,
  NepoNodeKind,
  NepoProgram,
  NepoStmt,
} from '../../ast/nodes.js';
import { forEachNode } from '../../ast/children.js';
import type { MethodSignature } from '../type_checker.js';
import { expressionType } from '../type_checker.js';
import type { CallibotConnector } from './callibot.js';
import { callibotMotors, callibotPart, componentConnector, usesCallibot } from './callibot.js';
import {
  arduinoDisplay,
  arduinoPinRead,
  arduinoPrefix,
  arduinoSensor,
  arduinoSetup,
  isArduinoRgbLed,
} from './arduino_cpp.js';
import { ADDON_SENSOR_TYPES, tcs3472Settings, usedCalliopeAddons } from './calliope_addons.js';
import { fillTemplate } from './extension_templates.js';
import {
  cppString,
  safeExtensionSymbol,
  safeIdentifier,
  safePinToken,
  safeTimerPort,
} from './safe_codegen.js';
import type { CodegenOptions } from './codegen_options.js';
import { isImageShiftCount, NO_MATRIX, sizedMatrixCode } from './images.js';
import {
  isMbotRightMotor,
  MBOT_BRIGHTNESS,
  MBOT_BRIGHTNESS_HELPER,
  MBOT_CLEAR_HELPER,
  MBOT_GET_PIXEL_HELPER,
  MBOT_MOTOR_POWER_HELPER,
  MBOT_MOVE_HELPER,
  MBOT_RUN_MOTOR_HELPER,
  MBOT_SCREEN,
  MBOT_SET_PIXEL_HELPER,
  MBOT_SHIFT_HELPER,
  MBOT_SHOW_ANIMATION_HELPER,
  MBOT_SHOW_IMAGE_HELPER,
  mbotImageBytes,
  mbotLedIndex,
  mbotMatrix,
  mbotMatrixPort,
  mbotDriveHelper,
  mbotMotor,
  mbotPrefix,
  mbotStopDrive,
  usesMbotPixels,
} from './mbot_cpp.js';
import { neuralNetworkSum, neuralNetworkUnits, runnableNeuralNetwork } from './neural_network.js';
import { niboLedOn, niboPrefix, niboSensor } from './nibo_cpp.js';
import { CPP_BINARY_OPS } from './operators.js';
import { usesRadio } from './radio.js';
import type { UnsupportedNode } from './unsupported.js';
import { UNKNOWN_KINDS } from './unsupported.js';

/** Node kinds the C++ generator does not support; see {@link cppSupports} for per-robot ones. */
export const CPP_UNSUPPORTED_KINDS = [
  ...UNKNOWN_KINDS,
  'OmniDriveActionStmt',
  'StatusLightActionStmt',
  'PlayFileActionStmt',
  'SetVolumeActionStmt',
  'SpeakerSwitchActionStmt',
  'SayTextActionStmt',
  'SetLanguageActionStmt',
  'ShowPictureActionStmt',
  'BluetoothConnectExpr',
  'BluetoothWaitForConnectionExpr',
  'BluetoothReceiveExpr',
  'BluetoothCheckConnectExpr',
  'BluetoothSendStmt',
  'MotorSetPowerActionStmt',
  'MotorGetPowerExpr',
  'GetVolumeExpr',
] as const satisfies readonly NepoNodeKind[];

/** How the C++ code of a robot reads its built-in buttons, by configured name and pin. */
interface CppButtons {
  read: (name: string, pin: string) => string;
  /** Platform call for any button; otherwise all buttons are or-ed. */
  any?: string;
}

/** How the Calliope's C++ runtime numbers the Calli:bot's parts, by their connectors. */
const CALLIBOT_IDS: Record<CallibotConnector, string> = {
  MOTOR_L: '0',
  MOTOR_R: '2',
  U: '2',
  IR_L: '2',
  IR_R: '1',
  RGBLED_LF: '1',
  RGBLED_RF: '4',
  RGBLED_LR: '2',
  RGBLED_RR: '3',
  LED_L: '1',
  LED_R: '2',
  KEY_FL: '1',
  KEY_FR: '2',
  SERVO_S1: '0x14',
  SERVO_S2: '0x15',
};

/** The board's buttons A and B, and the Calli:bot's bumpers. */
const CALLIOPE_BUTTONS: CppButtons = {
  read: (_name, pin) =>
    pin === 'KEY_FL' || pin === 'KEY_FR'
      ? `_cbGetSampleBumperKey(_buf, &_i2c, ${CALLIBOT_IDS[pin]})`
      : `_uBit.button${safePinToken(pin, 'A')}.isPressed()`,
};

const BOTNROLL_BUTTON: Readonly<Record<string, number>> = { LEFT: 1, ENTER: 2, RIGHT: 3 };

/** The runtimes whose C++ code reads the built-in buttons. */
const CPP_BUTTONS: Partial<Record<CodegenRuntime, CppButtons>> = {
  'calliope-mbed': CALLIOPE_BUTTONS,
  botnroll: {
    read: (name) =>
      `bnr.buttonIsPressed(${Object.hasOwn(BOTNROLL_BUTTON, name) ? BOTNROLL_BUTTON[name] : 0})`,
    any: 'bnr.buttonIsPressed(123)',
  },
  mbot: { read: () => '(analogRead(A7) < 512)' },
  arduino: { read: (name) => `digitalRead(_taster_${safeIdentifier(name)})` },
};

/** Code that is true while the button `port` (or any for `ANY`) is pressed. */
function cppButtonPressed(
  runtime: CodegenRuntime,
  port: string,
  config: ConfigurationModel,
): string | undefined {
  const buttons = CPP_BUTTONS[runtime];
  if (!buttons) return undefined;
  const keys = Object.values(config.components).filter((c) => isOfType(c, ['KEYS']));
  const read = (name: string) =>
    buttons.read(name, keys.find((c) => c.name === name)?.connections.PORT ?? name);
  if (port !== C.ANY) return read(port);
  return buttons.any ?? `(${keys.map((c) => read(c.name)).join(' || ')})`;
}

/** The sensors that can be wired to an Arduino board's pins, besides the common ones. */
const WIRED_SENSOR_TYPES: readonly string[] = [
  'HUMIDITY',
  'MOISTURE',
  'DROP',
  'MOTION',
  'PULSE',
  'POTENTIOMETER',
  'RFID',
];

/** The runtimes of robots that play tones. */
const TONE_RUNTIMES: readonly CodegenRuntime[] = ['calliope-mbed', 'arduino', 'mbot', 'botnroll'];

/** Whether the C++ generator can translate the node for the robot. */
export function cppSupports(
  node: NepoExpr | NepoStmt,
  { runtime, features }: CodegenProfile,
): boolean {
  switch (node.kind) {
    case 'DriveActionStmt':
    case 'CurveActionStmt':
    case 'TurnActionStmt':
    case 'StopDriveStmt':
      return runtime === 'mbot' || runtime === 'botnroll';
    case 'ToneActionStmt':
    case 'PlayNoteActionStmt':
      return TONE_RUNTIMES.includes(runtime);
    case 'SensorResetStmt':
      return node.sensorType === 'TIMER';
    case 'SensorExpr':
      // No colour sensor of a C++ robot measures a distance.
      if (node.sensorType === 'COLOR' && node.mode === 'DISTANCE') return false;
      // Humidity and moisture sensors can also be wired to an Arduino board.
      if (WIRED_SENSOR_TYPES.includes(node.sensorType) && features?.includes('wired-parts')) {
        return true;
      }
      if (ADDON_SENSOR_TYPES.includes(node.sensorType)) {
        return runtime === 'calliope-mbed' && (features?.includes('calliope-addons') ?? false);
      }
      return node.sensorType !== 'KEYS' || runtime in CPP_BUTTONS;
    case 'DisplaySetBrightnessActionStmt':
    case 'DisplayGetBrightnessExpr':
    case 'DisplaySetPixelActionStmt':
    case 'DisplayGetPixelExpr':
    case 'ImageInvertExpr':
    case 'ImageShiftExpr':
      return runtime === 'calliope-mbed' || runtime === 'mbot';
    case 'IrSendStmt':
    case 'IrReceiveExpr':
      return runtime === 'mbot' || runtime === 'nibo';
    case 'RememberStmt':
    case 'RecallExpr':
      return runtime === 'nibo';
    case 'RadioSendStmt':
    case 'RadioReceiveExpr':
    case 'RadioRssiExpr':
    case 'RadioSetChannelStmt':
      return runtime === 'calliope-mbed' && (features?.includes('radio') ?? false);
    case 'MotorPairOnActionStmt':
    case 'MotorPairStopActionStmt':
      return runtime === 'calliope-mbed' && (features?.includes('motor-pair') ?? false);
    case 'MotionKitActionStmt':
    case 'FourDigitDisplayShowActionStmt':
    case 'FourDigitDisplayClearActionStmt':
    case 'LedBarSetActionStmt':
      return runtime === 'calliope-mbed' && (features?.includes('calliope-addons') ?? false);
    case 'SwitchLedMatrixActionStmt':
      return runtime === 'calliope-mbed' && (features?.includes('display-switch') ?? false);
    case 'RelayActionStmt':
      return features?.includes('wired-parts') ?? false;
    // The NIBO robots have no serial link to the computer, no texts and no lists.
    case 'SerialWriteActionStmt':
    case 'StringConst':
    case 'TextJoinExpr':
    case 'TextAppendStmt':
    case 'ListCreateExpr':
    case 'ListRepeatExpr':
    case 'ListLengthExpr':
    case 'ListIsEmptyExpr':
    case 'ListIndexOfExpr':
    case 'ListGetIndexExpr':
    case 'ListGetSublistExpr':
    case 'ListSetIndexStmt':
    case 'MathOnListExpr':
      return runtime !== 'nibo';
    case 'RepeatStmt':
      return node.mode !== 'FOR_EACH' || runtime !== 'nibo';
    default:
      return true;
  }
}

/** `_isPrime` helper. */
const IS_PRIME_HELPER = `inline bool _isPrime(double d) {
    if (!(d == floor(d))) {
        return false;
    }
    int n = (int)d;
    if (n < 2) {
        return false;
    }
    if (n == 2) {
        return true;
    }
    if (n % 2 == 0) {
        return false;
    }
    for (int i = 3, s = (int)(sqrt(d) + 1); i <= s; i += 2) {
        if (n % i == 0) {
            return false;
        }
    }
    return true;
}`;

/** The Calliope's edge connector pins as the runtime names them, by the lab's pin IDs. */
const CALLIOPE_PINS: Readonly<Record<string, string>> = {
  '0': 'P12',
  '1': 'P0',
  '2': 'P1',
  '3': 'P16',
  '4': 'P19',
  '5': 'P2',
  C04: 'P3',
  C05: 'P4',
  C06: 'P10',
  C07: 'P13',
  C08: 'P14',
  C09: 'P15',
  C10: 'P9',
  C11: 'P7',
  C12: 'P6',
  C16: 'P2',
  C17: 'P8',
  C18: 'P20',
  C19: 'P19',
};

/** How the Calliope reads a pin in each mode of the pin block. */
const CALLIOPE_PIN_READS: Readonly<Record<string, string>> = {
  ANALOG: 'getAnalogValue',
  DIGITAL: 'getDigitalValue',
  PULSEHIGH: 'readPulseHigh',
  PULSELOW: 'readPulseLow',
};

/** Shaking, which the accelerometer also senses as strong acceleration. */
const IS_GESTURE_SHAKE_HELPER = `bool _isGestureShake() {
    return ((_uBit.accelerometer.getGesture() == MICROBIT_ACCELEROMETER_EVT_SHAKE)
        || (_uBit.accelerometer.getX() > 1800)
        || (_uBit.accelerometer.getY() > 1800)
        || (_uBit.accelerometer.getZ() > 1800));
}`;

/** Calliope matrix display helpers: blocks use brightness 0 to 9, the display 0 to 255. */
const BRIGHTNESS_HELPER = `inline int _brightness(double brightness) {
    if (brightness < 0) brightness = 0;
    if (brightness > 9) brightness = 9;
    return (int)round(brightness) * 255 / 9;
}`;

/** LEDs outside the display are ignored, as in the simulation; sized by `sizedMatrixCode`. */
const SET_PIXEL_HELPER = `inline void _setPixel(double x, double y, double brightness) {
    if (x >= 0 && x < {columns} && y >= 0 && y < {rows}) {
        _uBit.display.image.setPixelValue((int)x, (int)y, _brightness(brightness));
    }
}`;

/** LEDs outside the display read as off, as in the simulation; sized by `sizedMatrixCode`. */
const GET_PIXEL_HELPER = `inline double _getPixel(double x, double y) {
    if (x >= 0 && x < {columns} && y >= 0 && y < {rows}) {
        return round(_uBit.display.image.getPixelValue((int)x, (int)y) * 9 / 255.0);
    }
    return 0;
}`;

/** The runtime's method that shifts an image in each direction. */
const SHIFT_METHODS: Readonly<Record<ImageShiftDirection, string>> = {
  UP: 'shiftImageUp',
  DOWN: 'shiftImageDown',
  LEFT: 'shiftImageLeft',
  RIGHT: 'shiftImageRight',
};

const OPPOSITE_DIRECTIONS: Readonly<Record<ImageShiftDirection, ImageShiftDirection>> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

/** A helper that shifts an image by any number; the runtime ignores negative ones. */
function shiftImageHelper(direction: ImageShiftDirection): string {
  const method = SHIFT_METHODS[direction];
  const opposite = SHIFT_METHODS[OPPOSITE_DIRECTIONS[direction]];
  return `inline MicroBitImage _${method}(MicroBitImage image, double count) {
    if (count < -5) count = -5;
    if (count > 5) count = 5;
    int n = (int)floor(count + 0.5);
    return n < 0 ? image.${opposite}(-n) : image.${method}(n);
}`;
}

const LIST_FUNCTIONS: Record<string, string> = {
  SUM: '_getListSum',
  MIN: '_getListMin',
  MAX: '_getListMax',
  AVERAGE: '_getListAverage',
  MEDIAN: '_getListMedian',
  STD_DEV: '_getListStandardDeviation',
};

function mapCppType(dt: NepoDataType, runtime: CodegenRuntime): string {
  const isCalliope = runtime === 'calliope-mbed';
  const string = isCalliope ? 'ManagedString' : 'String';
  const colour = isCalliope ? 'MicroBitColor' : 'uint32_t';
  // The mBot's images are bitmaps of its LED matrix, a byte per column.
  const image = runtime === 'mbot' ? 'std::vector<uint8_t>' : 'MicroBitImage';
  switch (dt) {
    case 'NUMBER':
      return 'double';
    case 'BOOLEAN':
      return 'bool';
    case 'STRING':
      return string;
    case 'COLOUR':
      return colour;
    case 'IMAGE':
      return image;
    case 'ARRAY_NUMBER':
      return 'std::list<double>';
    case 'ARRAY_BOOLEAN':
      return 'std::list<bool>';
    case 'ARRAY_STRING':
      return `std::list<${string}>`;
    case 'ARRAY_COLOUR':
      return `std::list<${colour}>`;
    case 'ARRAY_IMAGE':
      return `std::list<${image}>`;
    case 'VOID':
      return 'void';
    default:
      return 'double';
  }
}

/** Sends a line over USB. */
const SERIAL_WRITE_HELPER = `inline void _serialWrite(ManagedString text) {
    text = text + ManagedString("\\r\\n");
    _uBit.serial.setTxBufferSize(text.length());
    _uBit.serial.send(text, MicroBitSerialMode::ASYNC);
    _uBit.sleep(_ITERATION_SLEEP_TIMEOUT);
}`;

const isListType = (type: NepoDataType): boolean => type.startsWith('ARRAY');

/** Lets a list that is no variable be passed to a function that may change it. */
const LVALUE_HELPER = `template<typename T>
inline T& _lvalue(T&& value) {
    return value;
}`;

/** The call of a function of one number; `abs` is the runtime's absolute value of decimals. */
function cppMathFunction(
  func: Extract<NepoExpr, { kind: 'MathSingleExpr' }>['func'],
  arg: string,
  abs: 'abs' | 'fabs',
): string {
  switch (func) {
    case 'ROOT':
      return `sqrt(${arg})`;
    case 'ABS':
      return `${abs}(${arg})`;
    case 'LN':
      return `log(${arg})`;
    case 'LOG10':
      return `log10(${arg})`;
    case 'EXP':
      return `exp(${arg})`;
    case 'POW10':
      return `pow(10.0, ${arg})`;
    case 'SQUARE':
      return `pow(${arg}, 2)`;
    case 'SIN':
      return `sin(M_PI / 180.0 * (${arg}))`;
    case 'COS':
      return `cos(M_PI / 180.0 * (${arg}))`;
    case 'TAN':
      return `tan(M_PI / 180.0 * (${arg}))`;
    case 'ASIN':
      return `(180.0 / M_PI * asin(${arg}))`;
    case 'ACOS':
      return `(180.0 / M_PI * acos(${arg}))`;
    case 'ATAN':
      return `(180.0 / M_PI * atan(${arg}))`;
    case 'ROUND':
      return `round(${arg})`;
    case 'ROUNDUP':
      return `ceil(${arg})`;
    case 'ROUNDDOWN':
      return `floor(${arg})`;
  }
}

/** Whether the program has a node like this. */
function uses(program: NepoProgram, test: (node: NepoExpr | NepoStmt) => boolean): boolean {
  let found = false;
  forEachNode(program, (node) => {
    if (test(node)) found = true;
  });
  return found;
}

/** Whether the program shows images or sets the brightness of single LEDs of the matrix display. */
function usesPixelBrightness(program: NepoProgram): boolean {
  return uses(
    program,
    (node) => node.kind === 'DisplaySetPixelActionStmt' || node.kind === 'ImageConst',
  );
}

/** The sensors that the Calliope reads from its accelerometer. */
const ACCELEROMETER_SENSORS: readonly string[] = ['GESTURE', 'ACCELEROMETER', 'GYRO', 'COMPASS'];

/** The motor ports of the Calliope that motors are configured for. */
function boardMotorPorts(config: ConfigurationModel): string[] {
  const motors = Object.values(config.components).filter((c) => isOfType(c, ['MOTOR']));
  return ['A', 'B'].filter((port) => motors.some((c) => c.connections.PORT === port));
}

/** Whether the runtime runs a `loop()` function represented by the start block's forever loop. */
export function usesArduinoLoop(runtime: CodegenRuntime): boolean {
  return runtime === 'arduino' || runtime === 'nibo';
}

/** Generates C++ source code for the Calliope, Arduino, mBot, BOB3, and similar robots. */
export function generateCppSource(
  program: NepoProgram,
  config: ConfigurationModel,
  codegen: CodegenProfile,
  { matrix = NO_MATRIX }: CodegenOptions = {},
): string {
  const runtime = codegen.runtime;
  const isCalliope = runtime === 'calliope-mbed';
  const isFesto = runtime === 'festo-esp32';
  const isNibo = runtime === 'nibo';
  const isMbot = runtime === 'mbot';
  const isArduino = runtime === 'arduino';
  const neopixel = codegen.neopixel;
  const lines: string[] = [];
  // The Calli:bot is set up at the start and stopped at the end.
  const callibot = isCalliope && usesCallibot(program, config);
  // The add-on modules are set up at the start too.
  const addons = isCalliope ? usedCalliopeAddons(program) : new Set<never>();

  // Both motors of the Calliope run together only with the driver set up for them.
  const motorPair =
    isCalliope &&
    uses(program, (node) => node.kind === 'MotorPairOnActionStmt') &&
    boardMotorPorts(config).length === 2;

  if (isCalliope) {
    lines.push('#define _GNU_SOURCE');
    lines.push('#include "MicroBit.h"');
    lines.push('#include "NEPODefs.h"');
    if (motorPair) lines.push('#include "nrf_gpiote.h"');
    if (addons.has('fourDigitDisplay')) lines.push('#include "FourDigitDisplay.h"');
    if (addons.has('ledBar')) lines.push('#include "Grove_LED_Bar.h"');
    if (addons.has('humidity')) lines.push('#include "Sht31.h"');
    lines.push('#include <list>');
    lines.push('#include <array>');
    lines.push('#include <stdlib.h>');
    lines.push('MicroBit _uBit;');
    // The Grove modules are on the socket A1, whose pins the LED bar takes the other way round.
    if (addons.has('fourDigitDisplay')) {
      lines.push('FourDigitDisplay _fdd(MICROBIT_PIN_P2, MICROBIT_PIN_P8);');
    }
    if (addons.has('ledBar'))
      lines.push('Grove_LED_Bar _ledBar(MICROBIT_PIN_P8, MICROBIT_PIN_P2);');
    if (addons.has('humidity'))
      lines.push('Sht31 _sht31 = Sht31(MICROBIT_PIN_P8, MICROBIT_PIN_P2);');
    // The Calli:bot and the colour sensor share the I2C bus and its buffer.
    if (callibot || addons.has('colour')) {
      lines.push('MicroBitI2C _i2c(MICROBIT_PIN_P20, MICROBIT_PIN_P19);');
      lines.push(
        addons.has('colour')
          ? 'char _buf[8] = { 0, 0, 0, 0, 0, 0, 0, 0 };'
          : 'char _buf[5] = { 0, 0, 0, 0, 0 };',
      );
    }
    if (callibot) lines.push('uint8_t _cbLedState = 0x00;');
    if (addons.has('colour')) {
      lines.push('std::list<double> _TCS3472_rgb;');
      lines.push('MicroBitColor _TCS3472_color;');
      lines.push('char _TCS3472_time = 0xff;');
    }
  } else if (isFesto) {
    lines.push('#define _ARDUINO_STL_NOT_NEEDED');
    lines.push('#include <Arduino.h>');
    lines.push('#include <NEPODefs.h>');
    lines.push('#include <ESP32Servo.h>');
    if (neopixel) {
      lines.push('#include <Adafruit_NeoPixel.h>');
      lines.push(`// ${neopixel.count} on-board WS2812 RGB LEDs on GPIO ${neopixel.pin}`);
      lines.push(
        `Adafruit_NeoPixel _rgbled_R(${neopixel.count}, ${neopixel.pin}, NEO_GRB + NEO_KHZ800);`,
      );
    }
    for (const comp of Object.values(config.components)) {
      if (isOfType(comp, ['SERVO', 'MOTOR'])) {
        lines.push(`Servo _servo_${safeIdentifier(comp.name)};`);
      }
    }
  } else if (isNibo) {
    lines.push(...niboPrefix(codegen.nibo));
  } else if (isMbot) {
    lines.push(...mbotPrefix(program, config));
  } else if (isArduino) {
    lines.push(...arduinoPrefix(config));
  } else {
    lines.push('#include <Arduino.h>');
    lines.push('#include <NEPODefs.h>');
  }
  lines.push('');

  const stringType = isCalliope ? 'ManagedString' : 'String';
  /** Ends each loop iteration, so that other fibers and the hardware get time. */
  const loopSleep = isCalliope ? '_uBit.sleep(_ITERATION_SLEEP_TIMEOUT);' : 'delay(1);';
  /** Declarations the program needs (helpers, timers), placed before the global variables. */
  const declarations = new Set<string>();

  const cppType = (type: NepoDataType): string => mapCppType(type, runtime);

  /** The types of the variables that are visible at the current statement. */
  const globalTypes = program.globalVariables.map((gv) => [gv.name, gv.varType] as const);
  const variables = new Map<string, NepoDataType>(globalTypes);
  const methods = new Map(
    program.methods.map((m): [string, MethodSignature] => [
      m.name,
      { parameters: m.parameters.map((p) => p.paramType), returnType: m.returnType },
    ]),
  );
  const typeOf = (expr: NepoExpr): NepoDataType => expressionType(expr, { variables, methods });

  /** The value as a text. */
  const emitString = (expr: NepoExpr): string => {
    const code = emitExpr(expr);
    if (!isCalliope) return `${stringType}(${code})`;
    if (typeOf(expr) === 'COLOUR') return `_castColorToString(${code})`;
    return expr.kind === 'StringConst' ? code : `ManagedString(${code})`;
  };

  /** A list that functions of the Calliope's runtime can take, which expect a variable. */
  const emitList = (expr: NepoExpr): string => {
    const code = emitExpr(expr);
    if (!isCalliope || expr.kind === 'VarRef') return code;
    switch (expr.kind) {
      case 'ListCreateExpr':
        declarations.add(LVALUE_HELPER);
        return `_lvalue(${cppType(typeOf(expr))}${code})`;
      case 'TernaryExpr':
      case 'MethodCallExpr':
        declarations.add(LVALUE_HELPER);
        return `_lvalue(${cppType(typeOf(expr))}(${code}))`;
      default:
        return code;
    }
  };

  const emitArgs = (args: NepoExpr[]): string =>
    args.map((arg) => (isListType(typeOf(arg)) ? emitList(arg) : emitExpr(arg))).join(', ');

  /** The variable with the time the timer was reset. */
  const calliopeTimer = (port: string): string => {
    const safePort = port === '' ? '' : safeTimerPort(port);
    const name = safePort === '1' || safePort === '' ? '_initTime' : `_initTime${safePort}`;
    declarations.add(`int ${name} = 0;`);
    return name;
  };

  /** Property of a configured component, e.g. `MOTOR_REVERSE`. */
  const componentProperty = (name: string, key: string): string | undefined => {
    const comp =
      (Object.hasOwn(config.components, name) ? config.components[name] : undefined) ??
      Object.values(config.components).find((c) => c.name === name);
    const value = comp?.properties[key];
    return value === undefined ? undefined : String(value);
  };

  /** The port (pin) a configured component is connected to. */
  const componentPort = (name: string): string | undefined => componentConnector(config, name);

  /** The mBot's LED matrix of a display block, or the first one. */
  const mbotScreen = (port?: string): string => mbotMatrix(mbotMatrixPort(config, port) ?? '1');
  // The mBot's LED matrix shows what the program remembers only if it reads or sets pixels.
  const mbotPixels = isMbot && usesMbotPixels(program);
  /** Declares a helper of the mBot's pixel blocks, after what the LED matrix shows. */
  const mbotPixelHelper = (helper: string): void => {
    declarations.add(sizedMatrixCode(MBOT_SCREEN, matrix));
    declarations.add(sizedMatrixCode(helper, matrix));
  };
  /** Declares the helpers of the mBot's motor blocks: the drive's with `drive`, `move` or `run`. */
  const mbotMotorHelpers = (...helpers: Array<'drive' | 'move' | 'run'>): void => {
    declarations.add(MBOT_MOTOR_POWER_HELPER);
    if (helpers.includes('drive') || helpers.includes('move')) {
      declarations.add(mbotDriveHelper(config));
    }
    if (helpers.includes('move')) declarations.add(MBOT_MOVE_HELPER);
    if (helpers.includes('run')) declarations.add(MBOT_RUN_MOTOR_HELPER);
  };
  const mbotBrightnessHelper = (): void => {
    declarations.add(MBOT_BRIGHTNESS);
    declarations.add(MBOT_BRIGHTNESS_HELPER);
  };
  /** The names of the mBot's image constants, by their bitmap. */
  const mbotImages = new Map<string, string>();

  /** Plays a tone and waits until it has ended. */
  const emitTone = (frequency: string, duration: string, port: string | undefined): string => {
    switch (runtime) {
      case 'calliope-mbed':
        return `_uBit.soundmotor.soundOn(${frequency}); _uBit.sleep(${duration}); _uBit.soundmotor.soundOff();`;
      // The buzzer of the mBot is on pin 8; its library waits.
      case 'mbot':
        return `_meBuzzer.tone(8, ${frequency}, ${duration});`;
      case 'botnroll':
        return `tone(9, ${frequency}, ${duration}); delay(${duration});`;
      default: {
        const buzzers = Object.values(config.components).filter((c) => isOfType(c, ['BUZZER']));
        const buzzer = buzzers.find((c) => c.name === port) ?? buzzers[0];
        const name = safeIdentifier(buzzer?.name ?? port ?? 'B');
        // The Arduino's prefix declares all its parts.
        if (buzzer && !isArduino) {
          const pin = safePinToken(buzzer.connections.PORT ?? '', '0');
          declarations.add(`int _buzzer_${name} = ${pin};`);
        }
        return `tone(_buzzer_${name}, ${frequency}, ${duration}); delay(${duration});`;
      }
    }
  };

  /** The Calliope pin of a configured component, e.g. `P1`. */
  const calliopePin = (name: string): string => {
    const pin = componentPort(name) ?? name;
    return (
      (Object.hasOwn(CALLIOPE_PINS, pin) ? CALLIOPE_PINS[pin] : undefined) ??
      safePinToken(pin, 'P0')
    );
  };

  /** The ports of the configured motors that are connected to the Calliope itself. */
  const boardMotors = isCalliope ? boardMotorPorts(config) : [];
  // A single motor gets the whole driver, and only so can it turn backwards.
  const singleMotor = boardMotors.length === 1;

  /** Runs the Calliope's motor `name`, a board or Calli:bot motor, at `speed`. */
  const calliopeMotorOn = (name: string, speed: string): string => {
    const motor = callibotPart(config, name, 'motor');
    return motor
      ? `_cbSetMotor(_buf, &_i2c, ${CALLIBOT_IDS[motor]}, ${speed});`
      : `_uBit.soundmotor.motor${singleMotor ? '' : safePinToken(componentPort(name) ?? name, 'A')}On(${speed});`;
  };

  /** Index argument for a list position. */
  const listIndex = (list: string, position: string, index: NepoExpr | undefined): string => {
    switch (position) {
      case 'FROM_START':
        return index ? emitExpr(index) : '0';
      case 'FROM_END':
        return `${list}.size() - 1 - ${index ? emitExpr(index) : '0'}`;
      case 'LAST':
        return `${list}.size() - 1`;
      default:
        // `FIRST`, and `RANDOM` for backwards compatibility
        return '0';
    }
  };

  /** Bot'n Roll drive call: `moveTime` with a duration, `PID` if both motors are regulated. */
  const botnrollMove = (
    left: string,
    right: string,
    duration: NepoExpr | undefined,
    regulated: boolean,
  ) =>
    `${duration ? 'bnr.moveTime' : 'one.move'}${regulated ? 'PID' : ''}(${left}, ${right}${duration ? `, ${emitExpr(duration)}` : ''});`;
  const isRegulated = (motor: string) => componentProperty(motor, 'MOTOR_REGULATION') === 'TRUE';
  const isReverse = (motor: string) => componentProperty(motor, 'MOTOR_REVERSE') === 'ON';

  /** The red, green and blue channels of the mBot's LED colour; computed ones are kept first. */
  /** The red, green and blue channel of an LED's colour, red without one. */
  const colourChannels = (color: NepoExpr | undefined, indent: string): string[] => {
    if (!color) return ['0xff', '0x00', '0x00'];
    if (color.kind === 'ColorConst') {
      const hex = /^#?[0-9a-fA-F]{6}$/.test(color.hexValue)
        ? color.hexValue.replace('#', '').toLowerCase()
        : 'ff0000';
      return [0, 2, 4].map((i) => `0x${hex.slice(i, i + 2)}`);
    }
    if (color.kind === 'RgbColorExpr') {
      return [color.r, color.g, color.b].map(emitExpr);
    }
    let value = emitExpr(color);
    if (color.kind !== 'VarRef') {
      lines.push(`${indent}_v_colour_temp = ${value};`);
      value = '_v_colour_temp';
    }
    return [`RCHANNEL(${value})`, `GCHANNEL(${value})`, `BCHANNEL(${value})`];
  };

  function emitExpr(expr: NepoExpr): string {
    switch (expr.kind) {
      case 'NumConst':
        return String(expr.value);
      case 'BoolConst':
        return expr.value ? 'true' : 'false';
      case 'StringConst':
        return isCalliope
          ? `ManagedString(${cppString(expr.value)})`
          : `String(${cppString(expr.value)})`;
      case 'ColorConst': {
        const hex = /^#?[0-9a-fA-F]{6}$/.test(expr.hexValue)
          ? expr.hexValue.replace('#', '')
          : 'ff0000';
        const r = Number.parseInt(hex.slice(0, 2), 16);
        const g = Number.parseInt(hex.slice(2, 4), 16);
        const b = Number.parseInt(hex.slice(4, 6), 16);
        if (isCalliope) {
          return `MicroBitColor(${r}, ${g}, ${b}, 255)`;
        }
        if (neopixel) {
          return `_rgbled_R.Color(${r}, ${g}, ${b})`;
        }
        return `RGB(${r}, ${g}, ${b})`;
      }
      case 'RgbColorExpr':
        if (isCalliope) {
          return `MicroBitColor(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)}, 255)`;
        }
        if (neopixel) {
          return `_rgbled_R.Color(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)})`;
        }
        return `RGB(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)})`;
      case 'ImageConst': {
        if (isMbot) {
          const bytes = mbotImageBytes(expr.grid, matrix);
          const name = mbotImages.get(bytes) ?? `__ledMatrix${mbotImages.size}`;
          if (!mbotImages.has(bytes)) {
            mbotImages.set(bytes, name);
            declarations.add(`std::vector<uint8_t> ${name} = ${bytes};`);
          }
          return name;
        }
        // The runtime takes the size from the rows, each ended by a line break.
        const rows = fittedImage(expr.grid, matrix).map(
          (row) => `${row.map((v) => Math.floor((v * 255) / 9)).join(',')}\\n`,
        );
        return `MicroBitImage("${rows.join('')}")`;
      }
      // Only the Calliope and the mBot have images (see `cppSupports`).
      case 'ImageInvertExpr':
        if (isMbot) return `invertLEDMatrixVec(${emitExpr(expr.image)})`;
        return `${emitExpr(expr.image)}.invert()`;
      case 'ImageShiftExpr': {
        const image = emitExpr(expr.image);
        const count = emitExpr(expr.count);
        if (isMbot) {
          declarations.add(sizedMatrixCode(MBOT_SHIFT_HELPER, matrix));
          const offsets: Record<ImageShiftDirection, string> = {
            UP: `0, ${count}`,
            DOWN: `0, -(${count})`,
            RIGHT: `${count}, 0`,
            LEFT: `-(${count}), 0`,
          };
          return `_shiftImage(${image}, ${offsets[expr.direction]})`;
        }
        if (isImageShiftCount(expr.count, matrix)) {
          return `${image}.${SHIFT_METHODS[expr.direction]}(${count})`;
        }
        declarations.add(shiftImageHelper(expr.direction));
        return `_${SHIFT_METHODS[expr.direction]}(${image}, ${count})`;
      }
      case 'NullConst':
        return '0';
      case 'MathConst': {
        const map: Record<string, string> = {
          PI: 'M_PI',
          E: 'M_E',
          GOLDEN_RATIO: '1.61803398875',
          SQRT2: 'M_SQRT2',
          SQRT1_2: 'M_SQRT1_2',
          INFINITY: 'INFINITY',
        };
        return Object.hasOwn(map, expr.constant) ? map[expr.constant] : 'M_PI';
      }
      case 'VarRef':
        return `___${safeIdentifier(expr.name)}`;
      case 'BinaryExpr': {
        if (expr.op === 'POWER') {
          return `pow(${emitExpr(expr.left)}, ${emitExpr(expr.right)})`;
        }
        if (expr.op === 'MOD') {
          return `fmod(${emitExpr(expr.left)}, ${emitExpr(expr.right)})`;
        }
        const [left, right] = [emitExpr(expr.left), emitExpr(expr.right)];
        // Whole numbers are divided as decimals too, and not all types have an operator !=.
        if (isCalliope && expr.op === 'DIVIDE') return `(${left} / ((double) ${right}))`;
        if (isCalliope && expr.op === 'NEQ') return `(!(${left} == ${right}))`;
        return `(${left} ${CPP_BINARY_OPS[expr.op]} ${right})`;
      }
      case 'UnaryExpr':
        if (expr.op === 'NOT') return `(!${emitExpr(expr.expr)})`;
        return expr.expr.kind === 'NumConst' && expr.expr.value < 0
          ? `(-(${emitExpr(expr.expr)}))`
          : `(-${emitExpr(expr.expr)})`;
      case 'TernaryExpr':
        return `(${emitExpr(expr.condition)} ? ${emitExpr(expr.thenExpr)} : ${emitExpr(expr.elseExpr)})`;
      case 'MathSingleExpr':
        // The Calliope's abs() is the one of integers.
        return cppMathFunction(expr.func, emitExpr(expr.arg), isCalliope ? 'fabs' : 'abs');
      case 'SensorExpr': {
        if (expr.sensorType === 'KEYS')
          return cppButtonPressed(runtime, expr.port, config) ?? 'false';
        if (isCalliope) {
          if (expr.sensorType === 'LIGHT')
            return 'round(_uBit.display.readLightLevel() * _GET_LIGHTLEVEL_MULTIPLIER)';
          if (expr.sensorType === 'TEMPERATURE') return '_uBit.thermometer.getTemperature()';
          if (expr.sensorType === 'COMPASS') return '_uBit.compass.heading()';
          if (expr.sensorType === 'TIMER') {
            return `(_uBit.systemTime() - ${calliopeTimer(expr.port)})`;
          }
          if (expr.sensorType === 'SOUND') return '_uBit.io.P21.getMicrophoneValue()';
          if (expr.sensorType === 'PINTOUCH') {
            const touchPin = Object.hasOwn(CALLIOPE_PINS, expr.port)
              ? CALLIOPE_PINS[expr.port]
              : undefined;
            return `_uBit.io.${touchPin ?? safePinToken(expr.port, 'P0')}.isTouched()`;
          }
          // An ultrasonic sensor that is no Calli:bot's is on a Grove socket, A1 by default.
          if (expr.sensorType === 'ULTRASONIC') {
            return callibotPart(config, expr.port, 'ultrasonic')
              ? '_cbGetSampleUltrasonic(_buf, &_i2c)'
              : `(_uBit.io.${componentPort(expr.port) ? calliopePin(expr.port) : 'P2'}.readPulseHigh() * 0.017)`;
          }
          const lineSensor = callibotPart(config, expr.port, 'infrared');
          if (expr.sensorType === 'INFRARED' && lineSensor) {
            return `_cbGetSampleInfrared(_buf, &_i2c, ${CALLIBOT_IDS[lineSensor]})`;
          }
          // The board's tilt: pitch about the x axis, roll about the y axis.
          if (expr.sensorType === 'GYRO') {
            return `_uBit.accelerometer.get${expr.slot === 'Y' ? 'Roll' : 'Pitch'}()`;
          }
          if (expr.sensorType === 'ACCELEROMETER') {
            const axis =
              expr.slot === 'STRENGTH'
                ? 'Strength'
                : safePinToken((expr.slot ?? 'X').toUpperCase(), 'X');
            return `_uBit.accelerometer.get${axis}()`;
          }
          if (expr.sensorType === 'HUMIDITY') {
            return expr.mode === 'TEMPERATURE'
              ? '_sht31.readTemperature()'
              : '_sht31.readHumidity()';
          }
          // The sensor reads at most about 950 in water.
          if (expr.sensorType === 'MOISTURE') {
            const pin = componentPort(expr.port) ? calliopePin(expr.port) : 'P2';
            return `(((float) _uBit.io.${pin}.getAnalogValue() / 950) * 100)`;
          }
          if (expr.sensorType === 'TCS3472') {
            if (expr.mode === 'LIGHT')
              return '_TCS3472_getLight(_buf, &_i2c, &_uBit, _TCS3472_time)';
            return expr.mode === 'RGB'
              ? '_TCS3472_getRGB(_buf, _TCS3472_rgb, &_i2c, &_uBit, _TCS3472_time)'
              : '_TCS3472_getColor(_buf, _TCS3472_color, &_i2c, &_uBit, _TCS3472_time)';
          }
          if (expr.sensorType === 'GESTURE') {
            if (expr.mode === 'SHAKE') {
              declarations.add(IS_GESTURE_SHAKE_HELPER);
              return '_isGestureShake()';
            }
            // The positions upright and upside down are tilts.
            const tilt = expr.mode === 'UP' || expr.mode === 'DOWN' ? 'TILT_' : '';
            return `(_uBit.accelerometer.getGesture() == MICROBIT_ACCELEROMETER_EVT_${tilt}${safePinToken(expr.mode, 'UP')})`;
          }
        }
        if (isMbot) {
          const port = safePinToken(componentPort(expr.port) ?? expr.port, '1');
          if (expr.sensorType === 'ULTRASONIC') return `_meUltraSensor${port}.distanceCm()`;
          if (expr.sensorType === 'LIGHT') return `_meLight${port}.read() * ANALOG2PERCENT`;
          // A sensor reads LOW over the line; without a side it is the left one.
          if (expr.sensorType === 'INFRARED') {
            return `!__meLineFollower${port}.readSensor${expr.slot === '2' ? 2 : 1}()`;
          }
        }
        if (isArduino) {
          const code = arduinoSensor(expr, (helper) => declarations.add(helper));
          if (code) return code;
        }
        if (isNibo) {
          const code = niboSensor(expr, codegen.nibo);
          if (code) return code;
        }
        if (expr.sensorType === 'TIMER') {
          const timerPort = safeTimerPort(expr.port);
          declarations.add(`unsigned long __time_${timerPort} = millis();`);
          return `(int) (millis() - __time_${timerPort})`;
        }
        return '0';
      }
      case 'PinReadExpr': {
        if (isCalliope) {
          // Programs read a pin by the name of its sensor.
          const pin = componentPort(expr.pin) ?? expr.pin;
          const mappedPin = Object.hasOwn(CALLIOPE_PINS, pin) ? CALLIOPE_PINS[pin] : undefined;
          const readMethod = Object.hasOwn(CALLIOPE_PIN_READS, expr.mode)
            ? CALLIOPE_PIN_READS[expr.mode]
            : 'getDigitalValue';
          return `_uBit.io.${mappedPin ?? safePinToken(pin, 'P0')}.${readMethod}()`;
        }
        if (isArduino) return arduinoPinRead(expr);
        return expr.mode === 'ANALOG'
          ? `analogRead(${safePinToken(expr.pin, '0')})`
          : `digitalRead(${safePinToken(expr.pin, '0')})`;
      }
      case 'MethodCallExpr':
        return `____${safeIdentifier(expr.name)}(${emitArgs(expr.args)})`;
      case 'MathPropExpr': {
        const a = emitExpr(expr.arg1);
        switch (expr.prop) {
          case 'EVEN':
            return `(fmod(${a}, 2) == 0)`;
          case 'ODD':
            return `(fmod(${a}, 2) != 0)`;
          case 'PRIME':
            declarations.add(IS_PRIME_HELPER);
            return `_isPrime(${a})`;
          case 'WHOLE':
            return `(${a} == floor(${a}))`;
          case 'POSITIVE':
            return `(${a} > 0)`;
          case 'NEGATIVE':
            return `(${a} < 0)`;
          case 'DIVISIBLE_BY':
            return `(fmod(${a},${expr.arg2 ? emitExpr(expr.arg2) : '1'}) == 0)`;
        }
        break;
      }
      case 'MathConstrainExpr': {
        const [value, low, high] = [emitExpr(expr.value), emitExpr(expr.low), emitExpr(expr.high)];
        // The Calliope's min() and max() are those of integers.
        if (isCalliope) return `fmin(fmax(${value}, ${low}), ${high})`;
        if (isNibo) return `_CLAMP(${value}, ${low}, ${high})`;
        return `std::min(std::max((double) ${value}, (double) ${low}), (double) ${high})`;
      }
      case 'MathRandomIntExpr': {
        const [from, to] = [emitExpr(expr.from), emitExpr(expr.to)];
        if (isCalliope) return `(_uBit.random((${to}) - (${from}) + 1) + (${from}))`;
        if (isNibo) return `randomNumber(${from}, ${to})`;
        return `_randomIntegerInRange(${from}, ${to})`;
      }
      case 'MathRandomFloatExpr':
        return '((double) rand() / (RAND_MAX))';
      case 'MathOnListExpr': {
        const list = emitList(expr.list);
        // No random element yet: returns the first one.
        return expr.op === 'RANDOM'
          ? `_getListElementByIndex(${list}, 0)`
          : `${LIST_FUNCTIONS[expr.op]}(${list})`;
      }
      case 'TextJoinExpr':
        return expr.items.map(emitString).join(' + ');
      case 'NumberCastExpr': {
        const value = emitExpr(expr.value);
        return expr.to === 'CHAR'
          ? `${stringType}((char) (int) (${value}))`
          : `${stringType}(${value})`;
      }
      case 'TextToNumberExpr': {
        const text = emitExpr(expr.value);
        return isCalliope ? `std::atof((${text}).toCharArray())` : `(${text}).toFloat()`;
      }
      case 'CharCodeExpr':
        return `((int) (${emitExpr(expr.text)}).charAt((int) (${emitExpr(expr.index)})))`;
      case 'ListCreateExpr':
        return `{${expr.items.map(emitExpr).join(', ')}}`;
      case 'ListRepeatExpr': {
        const cast =
          expr.itemType === 'NUMBER'
            ? '(double) '
            : expr.itemType === 'STRING'
              ? `(${stringType}) `
              : '';
        return `_createListRepeat(${emitExpr(expr.count)}, ${cast}${emitExpr(expr.item)})`;
      }
      case 'ListLengthExpr':
        return `((int) ${emitList(expr.list)}.size())`;
      case 'ListIsEmptyExpr':
        return `${emitList(expr.list)}.empty()`;
      case 'ListGetIndexExpr': {
        const list = emitList(expr.list);
        const fn =
          expr.op === 'GET_REMOVE' ? '_getAndRemoveListElementByIndex' : '_getListElementByIndex';
        return `${fn}(${list}, ${listIndex(list, expr.position, expr.index)})`;
      }
      case 'ListGetSublistExpr': {
        const list = emitList(expr.list);
        return `_getSubList(${list}, ${listIndex(list, expr.from, expr.fromIndex)}, ${listIndex(list, expr.to, expr.toIndex)})`;
      }
      case 'ListIndexOfExpr':
        return `${expr.position === 'LAST' ? '_getLastOccuranceOfElement' : '_getFirstOccuranceOfElement'}(${emitList(expr.list)}, ${emitExpr(expr.item)})`;
      case 'NnGetOutputNeuronExpr':
        return `____${safeIdentifier(expr.neuronName)}`;
      case 'NnGetWeightExpr':
        return `____w_${safeIdentifier(expr.fromNeuron)}_${safeIdentifier(expr.toNeuron)}`;
      case 'NnGetBiasExpr':
        return `____b_${safeIdentifier(expr.neuronName)}`;
      case 'CustomExtensionExpr':
        return expr.codeTemplate?.cpp
          ? fillTemplate(expr.codeTemplate.cpp, expr.args, emitExpr, 'cpp')
          : `${safeExtensionSymbol(expr.symbol)}()`;
      // Only the Calliope and the mBot have a matrix display (see `cppSupports`).
      case 'DisplayGetBrightnessExpr':
        if (isMbot) {
          mbotBrightnessHelper();
          return '_matrixBrightness';
        }
        return 'round(_uBit.display.getBrightness() * 9 / 255.0)';
      case 'DisplayGetPixelExpr':
        if (isMbot) mbotPixelHelper(MBOT_GET_PIXEL_HELPER);
        else declarations.add(sizedMatrixCode(GET_PIXEL_HELPER, matrix));
        return `_getPixel(${emitExpr(expr.x)}, ${emitExpr(expr.y)})`;
      // Only the mBot and the NIBO robots have infrared (see `cppSupports`); the NIBO robots
      // wait up to half a second for a code, and get -1 without one.
      case 'IrReceiveExpr':
        return isNibo ? 'rob.receiveIRCode(500)' : '_meIr.getString()';
      // Only the NIBO robots remember numbers (see `cppSupports`).
      case 'RecallExpr':
        return 'recall()';
      // Only the Calliope has a radio (see `cppSupports`); booleans arrive as 0 or 1.
      case 'RadioReceiveExpr':
        return expr.dataType === 'STRING'
          ? 'ManagedString(_uBit.radio.datagram.recv())'
          : 'atoi((char*)_uBit.radio.datagram.recv().getBytes())';
      case 'RadioRssiExpr':
        return '_uBit.radio.getRSSI()';
      default:
        expr satisfies UnsupportedNode<NepoExpr, typeof CPP_UNSUPPORTED_KINDS>;
        return '0';
    }
    return '0';
  }

  function emitStmt(stmt: NepoStmt, indent: string): void {
    switch (stmt.kind) {
      case 'AssignStmt':
        lines.push(`${indent}___${safeIdentifier(stmt.varName)} = ${emitExpr(stmt.expr)};`);
        break;
      case 'VarDeclarationStmt':
        lines.push(
          `${indent}${cppType(stmt.varType)} ___${safeIdentifier(stmt.name)} = ${emitExpr(stmt.value)};`,
        );
        variables.set(stmt.name, stmt.varType);
        break;
      case 'IfStmt': {
        stmt.branches.forEach((b, idx) => {
          const kw = idx === 0 ? 'if' : 'else if';
          lines.push(`${indent}${kw} ( ${emitExpr(b.condition)} ) {`);
          b.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}}`);
        });
        if (stmt.elseStatements.length > 0) {
          lines.push(`${indent}else {`);
          stmt.elseStatements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}}`);
        }
        break;
      }
      case 'RepeatStmt': {
        if (stmt.mode === 'FOREVER') {
          lines.push(`${indent}while ( true ) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}    ${loopSleep}`);
          lines.push(`${indent}}`);
        } else if (stmt.mode === 'TIMES') {
          const tExpr = stmt.times ? emitExpr(stmt.times) : '10';
          lines.push(`${indent}for (int ___k = 0; ___k < ${tExpr}; ___k++) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}    ${loopSleep}`);
          lines.push(`${indent}}`);
        } else if (stmt.mode === 'WHILE' || stmt.mode === 'UNTIL') {
          const cond = stmt.condition ? emitExpr(stmt.condition) : 'true';
          lines.push(`${indent}while ( ${stmt.mode === 'UNTIL' ? `!(${cond})` : cond} ) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}    ${loopSleep}`);
          lines.push(`${indent}}`);
        } else if (stmt.mode === 'FOR') {
          const v = `___${safeIdentifier(stmt.varName || 'i')}`;
          const from = stmt.from ? emitExpr(stmt.from) : '0';
          const to = stmt.to ? emitExpr(stmt.to) : '10';
          const step = stmt.step ? emitExpr(stmt.step) : '1';
          lines.push(`${indent}for (double ${v} = ${from}; ${v} < ${to}; ${v} += ${step}) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}    ${loopSleep}`);
          lines.push(`${indent}}`);
        } else {
          const varName = stmt.varName || 'item';
          const varType = stmt.varType ?? 'NUMBER';
          const list = stmt.listExpr ? emitExpr(stmt.listExpr) : '{}';
          variables.set(varName, varType);
          lines.push(
            `${indent}for (${cppType(varType)} ___${safeIdentifier(varName)} : ${list}) {`,
          );
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}    ${loopSleep}`);
          lines.push(`${indent}}`);
        }
        break;
      }
      case 'WaitTimeStmt':
        if (isCalliope) {
          lines.push(`${indent}_uBit.sleep(${emitExpr(stmt.durationMs)});`);
        } else {
          lines.push(`${indent}delay(${emitExpr(stmt.durationMs)});`);
        }
        break;
      case 'MotorOnActionStmt':
        if (isCalliope && stmt.isServo) {
          const servo = callibotPart(config, stmt.port, 'servo');
          const angle = emitExpr(stmt.speed);
          lines.push(
            servo
              ? `${indent}_cbSetServo(_buf, &_i2c, ${CALLIBOT_IDS[servo]}, ${angle});`
              : `${indent}_uBit.io.${calliopePin(stmt.port)}.setServoValue(${angle});`,
          );
        } else if (isCalliope) {
          lines.push(`${indent}${calliopeMotorOn(stmt.port, emitExpr(stmt.speed))}`);
        } else if (isFesto || (isArduino && stmt.isServo)) {
          lines.push(
            `${indent}_servo_${safeIdentifier(stmt.port)}.write(${emitExpr(stmt.speed)});`,
          );
        } else if (isArduino) {
          // A stepper turns at the speed in rpm for whole turns of its steps per turn.
          const turns = stmt.durationValue ? emitExpr(stmt.durationValue) : '1';
          const steps = stmt.durationMode === 'DEGREE' ? `(${turns})/360` : `(${turns})`;
          const stepper = safeIdentifier(stmt.port);
          lines.push(`${indent}_stepper_${stepper}.setSpeed(${emitExpr(stmt.speed)});`);
          lines.push(`${indent}_stepper_${stepper}.step(_SPU_${stepper}*${steps});`);
        } else if (isMbot) {
          // Only the right motor of the drive turns forwards at positive speeds.
          const motor = mbotMotor(config, stmt.port);
          const speed = emitExpr(stmt.speed);
          const percent = isMbotRightMotor(config, stmt.port) ? speed : `-(${speed})`;
          if (stmt.durationValue) {
            mbotMotorHelpers('run');
            lines.push(
              `${indent}_runMotor(${motor}, ${percent}, ${emitExpr(stmt.durationValue)});`,
            );
          } else {
            mbotMotorHelpers();
            lines.push(`${indent}${motor}.run(_motorPower(${percent}));`);
          }
        }
        break;
      case 'MotorStopActionStmt':
        if (isCalliope) {
          const motor = callibotPart(config, stmt.port, 'motor');
          lines.push(
            motor
              ? `${indent}_cbSetMotor(_buf, &_i2c, ${CALLIBOT_IDS[motor]}, 0);`
              : `${indent}${
                  singleMotor
                    ? `_uBit.soundmotor.motor${stmt.mode === 'NONFLOAT' ? 'Break' : 'Coast'}()`
                    : `_uBit.soundmotor.motor${safePinToken(componentPort(stmt.port) ?? stmt.port, 'A')}Off()`
                };`,
          );
        } else if (isMbot) {
          lines.push(`${indent}${mbotMotor(config, stmt.port)}.stop();`);
        }
        break;
      // Only the Calliope runs a pair of motors (see `cppSupports`).
      case 'MotorPairOnActionStmt': {
        const [motorA, motorB] = [
          callibotPart(config, stmt.portA, 'motor'),
          callibotPart(config, stmt.portB, 'motor'),
        ];
        const [speedA, speedB] = [emitExpr(stmt.speedA), emitExpr(stmt.speedB)];
        // Both Calli:bot motors start together.
        if (motorA && motorB && motorA !== motorB) {
          const [left, right] = motorA === 'MOTOR_L' ? [speedA, speedB] : [speedB, speedA];
          lines.push(`${indent}_cbSetMotors(_buf, &_i2c, ${left}, ${right});`);
        } else {
          lines.push(`${indent}${calliopeMotorOn(stmt.portA, speedA)}`);
          lines.push(`${indent}${calliopeMotorOn(stmt.portB, speedB)}`);
        }
        break;
      }
      // The Motion Kit's motors are servos that turn on: forwards is 0° on the right, 180° on the left.
      case 'MotionKitActionStmt': {
        if (!cppSupports(stmt, codegen)) break;
        const turns = [
          ['C16', stmt.right, 0],
          ['C17', stmt.left, 180],
        ] as const;
        for (const [pin, direction, forwards] of turns) {
          if (!direction) continue;
          const angle = direction === 'FOREWARD' ? forwards : 180 - forwards;
          lines.push(
            `${indent}_uBit.io.${CALLIOPE_PINS[pin]}.${direction === 'OFF' ? 'setAnalogValue(0)' : `setServoValue(${angle})`};`,
          );
        }
        break;
      }
      case 'SwitchLedMatrixActionStmt':
        if (!cppSupports(stmt, codegen)) break;
        lines.push(`${indent}_uBit.display.${stmt.on ? 'enable' : 'disable'}();`);
        break;
      case 'FourDigitDisplayShowActionStmt':
        if (!cppSupports(stmt, codegen)) break;
        lines.push(
          `${indent}_fdd.show(${emitExpr(stmt.value)}, ${emitExpr(stmt.position)}, ${emitExpr(stmt.colon)});`,
        );
        break;
      case 'FourDigitDisplayClearActionStmt':
        if (!cppSupports(stmt, codegen)) break;
        lines.push(`${indent}_fdd.clear();`);
        break;
      case 'LedBarSetActionStmt':
        if (!cppSupports(stmt, codegen)) break;
        lines.push(`${indent}_ledBar.setLed(${emitExpr(stmt.led)}, ${emitExpr(stmt.brightness)});`);
        break;
      case 'MotorPairStopActionStmt': {
        if (singleMotor) lines.push(`${indent}_uBit.soundmotor.motorCoast();`);
        else
          for (const port of boardMotors)
            lines.push(`${indent}_uBit.soundmotor.motor${port}Off();`);
        if (callibotMotors(config).length > 0) {
          lines.push(`${indent}_cbSetMotors(_buf, &_i2c, 0, 0);`);
        }
        break;
      }
      case 'DisplayTextActionStmt':
        if (isCalliope) {
          const fn = stmt.mode === 'CHARACTER' ? 'print' : 'scroll';
          lines.push(`${indent}_uBit.display.${fn}(${emitString(stmt.text)});`);
        } else if (isArduino && arduinoDisplay(config, stmt.port)) {
          const display = `_lcd_${safeIdentifier(stmt.port ?? '')}`;
          const col = stmt.col ? emitExpr(stmt.col) : '0';
          const row = stmt.row ? emitExpr(stmt.row) : '0';
          const oled = arduinoDisplay(config, stmt.port) === 'OLED' ? ', true' : '';
          lines.push(`${indent}${display}.setCursor(${col},${row});`);
          lines.push(`${indent}_printToDisplay(${display}, ${emitExpr(stmt.text)}${oled});`);
        } else if (isMbot && mbotMatrixPort(config, stmt.port) !== undefined) {
          // The text scrolls through once.
          const text =
            typeOf(stmt.text) === 'STRING' ? emitExpr(stmt.text) : `String(${emitExpr(stmt.text)})`;
          lines.push(`${indent}drawStrLEDMatrix(&${mbotScreen(stmt.port)}, ${text}, 100);`);
        } else {
          lines.push(`${indent}Serial.println(${emitExpr(stmt.text)});`);
        }
        break;
      case 'DisplayImageActionStmt':
        if (isMbot) {
          const screen = mbotScreen(stmt.port);
          const image = emitExpr(stmt.image);
          if (mbotPixels) {
            const animation = stmt.mode === 'ANIMATION';
            mbotPixelHelper(animation ? MBOT_SHOW_ANIMATION_HELPER : MBOT_SHOW_IMAGE_HELPER);
            lines.push(
              `${indent}${animation ? '_showAnimation' : '_showImage'}(${screen}, ${image});`,
            );
          } else if (stmt.mode === 'ANIMATION') {
            // The runtime takes a list variable.
            if (stmt.image.kind !== 'VarRef') declarations.add(LVALUE_HELPER);
            const list =
              stmt.image.kind === 'VarRef'
                ? image
                : `_lvalue(${cppType(typeOf(stmt.image))}(${image}))`;
            lines.push(`${indent}drawAnimationLEDMatrix(&${screen}, ${list}, 200);`);
          } else {
            lines.push(`${indent}${screen}.drawBitmap(0, 0, ${matrix.columns}, &${image}[0]);`);
          }
          break;
        }
        if (!isCalliope) break;
        if (stmt.mode === 'ANIMATION') {
          // Passed by its items, each shown for a moment.
          lines.push(`${indent}for (MicroBitImage _image : ${emitExpr(stmt.image)}) {`);
          lines.push(`${indent}    _uBit.display.print(_image, 0, 0, 255, 200);`);
          lines.push(`${indent}}`);
          lines.push(`${indent}_uBit.display.clear();`);
        } else {
          lines.push(`${indent}_uBit.display.print(${emitExpr(stmt.image)});`);
        }
        break;
      case 'ClearDisplayActionStmt':
        if (isArduino) {
          const display = arduinoDisplay(config, stmt.port);
          if (display === 'OLED') {
            const lcd = `_lcd_${safeIdentifier(stmt.port ?? '')}`;
            lines.push(`${indent}${lcd}.clearDisplay();`);
            lines.push(`${indent}${lcd}.display();`);
          } else if (display) {
            lines.push(`${indent}_lcd_${safeIdentifier(stmt.port ?? '')}.clear();`);
          }
        } else if (isCalliope) {
          lines.push(`${indent}_uBit.display.clear();`);
        } else if (mbotPixels) {
          mbotPixelHelper(MBOT_CLEAR_HELPER);
          lines.push(`${indent}_clearImage(${mbotScreen(stmt.port)});`);
        } else if (isMbot) {
          lines.push(`${indent}${mbotScreen(stmt.port)}.clearScreen();`);
        }
        break;
      // The display dims whatever it shows.
      case 'DisplaySetBrightnessActionStmt':
        if (isMbot) {
          mbotBrightnessHelper();
          lines.push(
            `${indent}_setBrightness(${mbotScreen(stmt.port)}, ${emitExpr(stmt.brightness)});`,
          );
          break;
        }
        declarations.add(BRIGHTNESS_HELPER);
        lines.push(
          `${indent}_uBit.display.setBrightness(_brightness(${emitExpr(stmt.brightness)}));`,
        );
        break;
      case 'DisplaySetPixelActionStmt':
        if (isMbot) {
          mbotPixelHelper(MBOT_SET_PIXEL_HELPER);
          lines.push(
            `${indent}_setPixel(${mbotScreen()}, ${emitExpr(stmt.x)}, ${emitExpr(stmt.y)}, ${emitExpr(stmt.brightness)});`,
          );
          break;
        }
        declarations.add(BRIGHTNESS_HELPER);
        declarations.add(sizedMatrixCode(SET_PIXEL_HELPER, matrix));
        lines.push(
          `${indent}_setPixel(${emitExpr(stmt.x)}, ${emitExpr(stmt.y)}, ${emitExpr(stmt.brightness)});`,
        );
        break;
      case 'LedOnActionStmt': {
        const rgbLed = isCalliope ? callibotPart(config, stmt.port, 'rgbled') : undefined;
        const led = isCalliope ? callibotPart(config, stmt.port, 'led') : undefined;
        if (rgbLed) {
          const color = stmt.color ? emitExpr(stmt.color) : 'MicroBitColor(255, 0, 0, 255)';
          lines.push(`${indent}_cbSetRGBLed(_buf, &_i2c, ${CALLIBOT_IDS[rgbLed]}, ${color});`);
        } else if (led) {
          lines.push(`${indent}_cbSetLed(_buf, &_i2c, _cbLedState, ${CALLIBOT_IDS[led]}, 1);`);
        } else if (isCalliope) {
          lines.push(
            `${indent}_uBit.rgb.setColour(${stmt.color ? emitExpr(stmt.color) : 'MicroBitColor(255, 0, 0, 255)'});`,
          );
        } else if (isMbot) {
          lines.push(
            `${indent}_meRgbLed.setColor(${mbotLedIndex(stmt.port)}, ${colourChannels(stmt.color, indent).join(', ')});`,
          );
          lines.push(`${indent}_meRgbLed.show();`);
        } else if (neopixel) {
          const idx = stmt.ledIndex ? emitExpr(stmt.ledIndex) : '0';
          const col = stmt.color ? emitExpr(stmt.color) : '_rgbled_R.Color(255, 0, 0)';
          lines.push(`${indent}_rgbled_R.setPixelColor(${idx}, ${col});`);
          lines.push(`${indent}_rgbled_R.show();`);
        } else if (isNibo) {
          const colour = stmt.color && emitExpr(stmt.color);
          lines.push(`${indent}${niboLedOn(config, stmt.port, colour)}`);
        } else if (isArduino && isArduinoRgbLed(config, stmt.port)) {
          const channels = colourChannels(stmt.color, indent);
          ['red', 'green', 'blue'].forEach((colour, i) => {
            lines.push(
              `${indent}analogWrite(_led_${colour}_${safeIdentifier(stmt.port)}, ${channels[i]});`,
            );
          });
        } else {
          lines.push(`${indent}digitalWrite(_led_${safeIdentifier(stmt.port)}, HIGH);`);
        }
        break;
      }
      case 'RelayActionStmt':
        // Relay modules switch on at LOW.
        lines.push(
          `${indent}digitalWrite(_relay_${safeIdentifier(stmt.port)}, ${stmt.on ? 'LOW' : 'HIGH'});`,
        );
        break;
      case 'LedOffActionStmt': {
        const rgbLed = isCalliope ? callibotPart(config, stmt.port, 'rgbled') : undefined;
        const led = isCalliope ? callibotPart(config, stmt.port, 'led') : undefined;
        if (rgbLed) {
          lines.push(`${indent}_cbSetRGBLed(_buf, &_i2c, ${CALLIBOT_IDS[rgbLed]}, 0);`);
        } else if (led) {
          lines.push(`${indent}_cbSetLed(_buf, &_i2c, _cbLedState, ${CALLIBOT_IDS[led]}, 0);`);
        } else if (isCalliope) {
          lines.push(`${indent}_uBit.rgb.off();`);
        } else if (isMbot) {
          lines.push(`${indent}_meRgbLed.setColor(${mbotLedIndex(stmt.port)}, 0, 0, 0);`);
          lines.push(`${indent}_meRgbLed.show();`);
        } else if (neopixel) {
          const idx = stmt.ledIndex ? emitExpr(stmt.ledIndex) : '0';
          lines.push(`${indent}_rgbled_R.setPixelColor(${idx}, _rgbled_R.Color(0, 0, 0));`);
          lines.push(`${indent}_rgbled_R.show();`);
        } else if (isNibo) {
          lines.push(`${indent}rob.setLed(${safePinToken(stmt.port)}, OFF);`);
        } else if (isArduino && isArduinoRgbLed(config, stmt.port)) {
          for (const colour of ['red', 'green', 'blue']) {
            lines.push(`${indent}analogWrite(_led_${colour}_${safeIdentifier(stmt.port)}, 0);`);
          }
        } else {
          lines.push(`${indent}digitalWrite(_led_${safeIdentifier(stmt.port)}, LOW);`);
        }
        break;
      }
      case 'ToneActionStmt':
        lines.push(indent + emitTone(emitExpr(stmt.frequency), emitExpr(stmt.duration), stmt.port));
        break;
      case 'PlayNoteActionStmt':
        lines.push(indent + emitTone(String(stmt.frequency), String(stmt.duration), stmt.port));
        break;
      case 'PinWriteActionStmt':
        if (isCalliope) {
          const method = stmt.mode === 'ANALOG' ? 'setAnalogValue' : 'setDigitalValue';
          const pin = calliopePin(stmt.pin);
          lines.push(`${indent}_uBit.io.${pin}.${method}(${emitExpr(stmt.value)});`);
          break;
        }
        if (isArduino) {
          const write = stmt.mode === 'ANALOG' ? 'analogWrite' : 'digitalWrite';
          lines.push(
            `${indent}${write}(_output_${safeIdentifier(stmt.pin)}, (int)${emitExpr(stmt.value)});`,
          );
          break;
        }
        lines.push(
          `${indent}${stmt.mode === 'ANALOG' ? 'analogWrite' : 'digitalWrite'}(${safePinToken(stmt.pin)}, ${emitExpr(stmt.value)});`,
        );
        break;
      case 'SerialWriteActionStmt':
        if (isCalliope) {
          // The buffer takes the whole line, so that sending doesn't wait.
          declarations.add(SERIAL_WRITE_HELPER);
          lines.push(`${indent}_serialWrite(${emitString(stmt.value)});`);
          break;
        }
        lines.push(`${indent}Serial.println(${emitExpr(stmt.value)});`);
        break;
      case 'MethodCallVoidStmt':
        lines.push(`${indent}____${safeIdentifier(stmt.name)}(${emitArgs(stmt.args)});`);
        break;
      case 'MethodReturnStmt': {
        const ret = `return${stmt.returnValue ? ` ${emitExpr(stmt.returnValue)}` : ''};`;
        lines.push(
          stmt.condition ? `${indent}if (${emitExpr(stmt.condition)}) ${ret}` : `${indent}${ret}`,
        );
        break;
      }
      case 'WaitStmt':
        lines.push(`${indent}while (true) {`);
        for (const branch of stmt.branches) {
          lines.push(`${indent}    if ( ${emitExpr(branch.condition)} ) {`);
          branch.statements.forEach((s) => emitStmt(s, `${indent}        `));
          lines.push(`${indent}        break;`);
          lines.push(`${indent}    }`);
        }
        lines.push(`${indent}    ${loopSleep}`);
        lines.push(`${indent}}`);
        break;
      case 'FlowControlStmt':
        // Skips the end of the iteration, so other fibers get their time here.
        if (isCalliope && stmt.mode !== 'BREAK') lines.push(`${indent}${loopSleep}`);
        lines.push(`${indent}${stmt.mode === 'BREAK' ? 'break' : 'continue'};`);
        break;
      case 'MathChangeStmt':
        lines.push(`${indent}___${safeIdentifier(stmt.varName)} += ${emitExpr(stmt.delta)};`);
        break;
      case 'TextAppendStmt': {
        const varId = `___${safeIdentifier(stmt.varName)}`;
        lines.push(
          isCalliope
            ? `${indent}${varId} = ${varId} + ${emitString(stmt.text)};`
            : `${indent}${varId} += String(${emitExpr(stmt.text)});`,
        );
        break;
      }
      case 'ListSetIndexStmt': {
        const list = emitList(stmt.list);
        const value = stmt.value ? emitExpr(stmt.value) : '0';
        const ix = listIndex(list, stmt.position, stmt.index);
        if (stmt.op === 'REMOVE') {
          lines.push(`${indent}_removeListElementByIndex(${list}, ${ix});`);
        } else if (stmt.op === 'SET') {
          lines.push(`${indent}_setListElementByIndex(${list}, ${ix}, ${value});`);
        } else if (stmt.position === 'LAST') {
          lines.push(`${indent}${list}.push_back(${value});`);
        } else {
          lines.push(`${indent}_insertListElementBeforeIndex(${list}, ${ix}, ${value});`);
        }
        break;
      }
      case 'DriveActionStmt': {
        if (!cppSupports(stmt, codegen)) break;
        const speed = emitExpr(stmt.speed);
        if (runtime === 'mbot') {
          mbotMotorHelpers('move');
          const sign = stmt.direction === 'FOREWARD' ? '1' : '-1';
          const time = stmt.distance ? `, ${emitExpr(stmt.distance)}` : '';
          lines.push(`${indent}_move(${speed}, ${sign}, ${sign}${time});`);
        } else {
          // Left motor `B`, right motor `A`.
          const reverse = isReverse('B') && isReverse('A');
          const sign = reverse !== (stmt.direction === 'BACKWARD') ? '-' : '';
          const regulated = isRegulated('B') && isRegulated('A');
          lines.push(
            `${indent}${botnrollMove(`${sign}${speed}`, `${sign}${speed}`, stmt.distance, regulated)}`,
          );
        }
        break;
      }
      case 'CurveActionStmt': {
        if (!cppSupports(stmt, codegen)) break;
        const [left, right] = [emitExpr(stmt.speedLeft), emitExpr(stmt.speedRight)];
        if (runtime === 'mbot') {
          mbotMotorHelpers('drive');
          const wheel = (speed: string) => (stmt.direction === 'FOREWARD' ? speed : `-(${speed})`);
          const time = stmt.distance ? `, ${emitExpr(stmt.distance)}` : '';
          lines.push(`${indent}_drive(${wheel(left)}, ${wheel(right)}${time});`);
        } else {
          const reverse = isReverse('B') && isReverse('A');
          const sign = reverse !== (stmt.direction === 'BACKWARD') ? '-' : '';
          const regulated = isRegulated('B') && isRegulated('A');
          lines.push(
            `${indent}${botnrollMove(`${sign}${left}`, `${sign}${right}`, stmt.distance, regulated)}`,
          );
        }
        break;
      }
      case 'TurnActionStmt': {
        if (!cppSupports(stmt, codegen)) break;
        const speed = emitExpr(stmt.speed);
        if (runtime === 'mbot') {
          mbotMotorHelpers('move');
          // On the spot, the wheel on the side of the turn runs backwards.
          const signs = stmt.direction === 'LEFT' ? '-1, 1' : '1, -1';
          const time = stmt.angle ? `, ${emitExpr(stmt.angle)}` : '';
          lines.push(`${indent}_move(${speed}, ${signs}${time});`);
        } else {
          const turnRight = stmt.direction === 'RIGHT';
          const leftSign = !turnRight && !isReverse('B') ? '-' : '';
          const rightSign = turnRight && !isReverse('A') ? '-' : '';
          // Unlike driving, one regulated motor is enough.
          const regulated = isRegulated('B') || isRegulated('A');
          lines.push(
            `${indent}${botnrollMove(`${leftSign}${speed}`, `${rightSign}${speed}`, stmt.angle, regulated)}`,
          );
        }
        break;
      }
      case 'StopDriveStmt':
        if (!cppSupports(stmt, codegen)) break;
        lines.push(`${indent}${runtime === 'mbot' ? mbotStopDrive(config) : 'one.stop();'}`);
        break;
      case 'SensorResetStmt':
        if (!cppSupports(stmt, codegen)) break;
        if (isCalliope) {
          lines.push(`${indent}${calliopeTimer(stmt.port)} = _uBit.systemTime();`);
        } else {
          const timerPort = safeTimerPort(stmt.port);
          declarations.add(`unsigned long __time_${timerPort} = millis();`);
          lines.push(`${indent}__time_${timerPort} = millis();`);
        }
        break;
      case 'NnStepStmt':
        lines.push(`${indent}____nnStep();`);
        break;
      case 'NnSetInputNeuronStmt':
        lines.push(`${indent}____${safeIdentifier(stmt.neuronName)} = ${emitExpr(stmt.value)};`);
        break;
      case 'NnSetWeightStmt':
        lines.push(
          `${indent}____w_${safeIdentifier(stmt.fromNeuron)}_${safeIdentifier(stmt.toNeuron)} = ${emitExpr(stmt.value)};`,
        );
        break;
      case 'NnSetBiasStmt':
        lines.push(`${indent}____b_${safeIdentifier(stmt.neuronName)} = ${emitExpr(stmt.value)};`);
        break;
      case 'RadioSendStmt': {
        // Numbers are sent as integers and booleans as 0 or 1.
        const message = emitExpr(stmt.message);
        lines.push(`${indent}_uBit.radio.setTransmitPower(${stmt.power});`);
        lines.push(
          `${indent}_uBit.radio.datagram.send(ManagedString(${stmt.dataType === 'STRING' ? `(${message})` : `(int)(${message})`}));`,
        );
        break;
      }
      // Only the mBot and the NIBO robots have infrared (see `cppSupports`).
      case 'IrSendStmt':
        lines.push(
          isNibo
            ? `${indent}rob.transmitIRCode(${emitExpr(stmt.message)});`
            : `${indent}_meIr.sendString(${emitExpr(stmt.message)});`,
        );
        break;
      case 'RememberStmt':
        lines.push(`${indent}remember((int)(${emitExpr(stmt.value)}));`);
        break;
      case 'RadioSetChannelStmt':
        lines.push(`${indent}_uBit.radio.setGroup(${emitExpr(stmt.channel)});`);
        break;
      case 'CustomExtensionStmt':
        lines.push(
          `${indent}${stmt.codeTemplate?.cpp ? fillTemplate(stmt.codeTemplate.cpp, stmt.args, emitExpr, 'cpp') : `${safeExtensionSymbol(stmt.symbol)}()`};`,
        );
        break;
      default:
        stmt satisfies UnsupportedNode<NepoStmt, typeof CPP_UNSUPPORTED_KINDS>;
        break;
    }
  }

  // The Calliope's functions change the lists they get, as in the other languages.
  const signature = (m: NepoMethodDecl) => {
    const parameters = m.parameters.map((p) => {
      const reference = isCalliope && isListType(p.paramType) ? ' &' : ' ';
      return `${cppType(p.paramType)}${reference}___${safeIdentifier(p.name)}`;
    });
    return `${cppType(m.returnType)} ____${safeIdentifier(m.name)}(${parameters.join(', ')})`;
  };

  // Neural network: neuron, weight, and bias variables and the step function
  const nn = runnableNeuralNetwork(program);
  if (nn) {
    const { neurons, units } = neuralNetworkUnits(nn);
    for (const neuron of neurons) {
      lines.push(`double ____${safeIdentifier(neuron)};`);
    }
    const steps: string[] = [];
    for (const unit of units) {
      const unitId = safeIdentifier(unit.neuron);
      const target = `____${unitId}`;
      lines.push(`double ____b_${unitId} = ${unit.bias};`);
      for (const input of unit.inputs) {
        const srcId = safeIdentifier(input.neuron);
        lines.push(`double ____w_${srcId}_${unitId} = ${input.weight};`);
      }
      steps.push(`    ${target} = ${neuralNetworkSum(unit)};`);
      const activation: Partial<Record<NnActivation, string>> = {
        relu: `fmax(0.0, ${target})`,
        tanh: `tanh(${target})`,
        sigmoid: `1 / (1 + exp(-${target}))`,
        bool: `${target} < 1 ? 0 : 1`,
      };
      if (activation[nn.activation]) steps.push(`    ${target} = ${activation[nn.activation]};`);
    }
    lines.push('', 'void ____nnStep() {', ...steps, '}', '');
  }

  const declarationsAt = lines.length;
  for (const gv of program.globalVariables) {
    lines.push(`${cppType(gv.varType)} ___${safeIdentifier(gv.name)};`);
  }
  // Prototypes, so that functions can be called before their definition.
  for (const m of program.methods) {
    lines.push(`${signature(m)};`);
  }

  if (isCalliope) {
    lines.push('');
    lines.push('int main()');
    lines.push('{');
    lines.push('    _uBit.init();');
    // Starts the accelerometer, which otherwise recognizes no gestures.
    if (
      uses(
        program,
        (node) => node.kind === 'SensorExpr' && ACCELEROMETER_SENSORS.includes(node.sensorType),
      )
    ) {
      lines.push('    _uBit.accelerometer.updateSample();');
    }
    if (callibot) lines.push('    _cbInit(_buf, &_i2c, &_uBit);');
    if (addons.has('colour')) {
      const [gain, time] = tcs3472Settings(config);
      lines.push(
        `    _TCS3472_init(_buf, &_i2c, TCS3472_INTEGRATIONTIME_${time}, TCS3472_GAIN_${gain});`,
        `    _TCS3472_time = TCS3472_INTEGRATIONTIME_${time};`,
      );
    }
    // The display shows brightnesses only in greyscale mode.
    if (usesPixelBrightness(program)) {
      lines.push('    _uBit.display.setDisplayMode(DISPLAY_MODE_GREYSCALE);');
    }
    if (usesRadio(program)) lines.push('    _uBit.radio.enable();');
    if (motorPair) {
      lines.push(
        '    nrf_gpiote_task_configure(0, CALLIOPE_PIN_MOTOR_IN2, NRF_GPIOTE_POLARITY_TOGGLE, NRF_GPIOTE_INITIAL_VALUE_HIGH);',
        '    nrf_gpiote_task_configure(1, CALLIOPE_PIN_MOTOR_IN1, NRF_GPIOTE_POLARITY_TOGGLE, NRF_GPIOTE_INITIAL_VALUE_LOW);',
      );
    }
    for (const gv of program.globalVariables) {
      if (gv.value) {
        lines.push(`    ___${safeIdentifier(gv.name)} = ${emitExpr(gv.value)};`);
      }
    }
    program.mainStatements.forEach((s) => emitStmt(s, '    '));
    if (callibot) lines.push('    _cbStop(_buf, &_i2c);');
    lines.push('    release_fiber();');
    lines.push('}');
  } else {
    lines.push('');
    lines.push('void setup()');
    lines.push('{');
    // The NIBO robots have no serial port.
    if (!isNibo) lines.push(`    Serial.begin(${ARDUINO_SERIAL_BAUD_RATE});`);
    if (isArduino) lines.push(...arduinoSetup(config).map((line) => `    ${line}`));
    // The LED matrix starts at the brightness that the program reads before it sets one.
    if (isMbot && uses(program, (node) => node.kind === 'DisplayGetBrightnessExpr')) {
      mbotBrightnessHelper();
      lines.push(`    _setBrightness(${mbotScreen()}, 9);`);
    }
    if (codegen.powerEnablePin !== undefined) {
      lines.push('    // Enable the actuator power supply');
      lines.push(`    pinMode(${codegen.powerEnablePin}, OUTPUT);`);
      lines.push(`    digitalWrite(${codegen.powerEnablePin}, HIGH);`);
    }
    if (neopixel) {
      lines.push('    _rgbled_R.begin();');
      lines.push('    _rgbled_R.clear();');
      lines.push('    _rgbled_R.show();');
    }
    if (isFesto) {
      for (const comp of Object.values(config.components)) {
        if (isOfType(comp, ['SERVO', 'MOTOR'])) {
          const pin = comp.connections.PORT || codegen.defaultServoPin || comp.name;
          const mappedPin =
            codegen.servoPins && Object.hasOwn(codegen.servoPins, pin)
              ? codegen.servoPins[pin]
              : safePinToken(pin, '0');
          lines.push(`    _servo_${safeIdentifier(comp.name)}.attach(${mappedPin});`);
        }
      }
    }
    for (const gv of program.globalVariables) {
      if (gv.value) {
        lines.push(`    ___${safeIdentifier(gv.name)} = ${emitExpr(gv.value)};`);
      }
    }
    const bodyInLoop = usesArduinoLoop(runtime);
    if (!bodyInLoop) {
      program.mainStatements.forEach((s) => emitStmt(s, '    '));
    }
    lines.push('}');
    lines.push('');
    lines.push('void loop()');
    lines.push('{');
    if (bodyInLoop) {
      // A single forever loop attached to `start` represents `loop()` itself.
      const first = program.mainStatements[0];
      const loopBody =
        program.mainStatements.length === 1 &&
        first.kind === 'RepeatStmt' &&
        first.mode === 'FOREVER'
          ? first.statements
          : program.mainStatements;
      loopBody.forEach((s) => emitStmt(s, '    '));
    }
    if (program.arduinoLoopStatements && program.arduinoLoopStatements.length > 0) {
      program.arduinoLoopStatements.forEach((s) => emitStmt(s, '    '));
    }
    lines.push('}');
  }

  for (const m of program.methods) {
    lines.push('');
    lines.push(`${signature(m)} {`);
    // Only the function's own variables and the global ones are visible.
    variables.clear();
    for (const [name, type] of globalTypes) variables.set(name, type);
    for (const p of m.parameters) variables.set(p.name, p.paramType);
    m.statements.forEach((s) => emitStmt(s, '    '));
    if (m.returnExpr) {
      lines.push(`    return ${emitExpr(m.returnExpr)};`);
    }
    lines.push('}');
  }

  lines.splice(declarationsAt, 0, ...declarations);

  return lines.join('\n') + '\n';
}
