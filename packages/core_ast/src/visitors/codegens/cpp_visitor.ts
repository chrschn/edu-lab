import type { ConfigurationModel, RobotId } from '@edulab/protocol';
import { C, CALLIOPE_CPP_ROBOTS, isRobotIn } from '@edulab/protocol';
import type {
  NepoDataType,
  NepoExpr,
  NepoMethodDecl,
  NepoNodeKind,
  NepoProgram,
  NepoStmt,
} from '../../ast/nodes.js';
import { neuralNetworkLayers } from './neural_network.js';
import type { UnsupportedNode } from './unsupported.js';

/** Node kinds the C++ generator does not support; see {@link cppSupports} for per-robot ones. */
export const CPP_UNSUPPORTED_KINDS = [
  'OmniDriveActionStmt',
  'StatusLightActionStmt',
  'PlayFileActionStmt',
  'SetVolumeActionStmt',
  'SayTextActionStmt',
] as const satisfies readonly NepoNodeKind[];

/** How the C++ code of a robot reads its built-in buttons, by configured name and pin. */
interface CppButtons {
  read: (name: string, pin: string) => string;
  /** Platform call for any button; otherwise all buttons are or-ed. */
  any?: string;
}

const CALLIOPE_BUTTONS: CppButtons = { read: (_name, pin) => `_uBit.button${pin}.isPressed()` };

const BOTNROLL_BUTTON: Readonly<Record<string, number>> = { LEFT: 1, ENTER: 2, RIGHT: 3 };

/** The robots whose C++ code reads their built-in buttons. */
const CPP_BUTTONS: Partial<Record<RobotId, CppButtons>> = {
  calliope2016: CALLIOPE_BUTTONS,
  calliope2017: CALLIOPE_BUTTONS,
  calliope2017NoBlue: CALLIOPE_BUTTONS,
  botnroll: {
    read: (name) => `bnr.buttonIsPressed(${BOTNROLL_BUTTON[name] ?? 0})`,
    any: 'bnr.buttonIsPressed(123)',
  },
  mbot: { read: () => '(analogRead(A7) < 512)' },
};

/** Code that is true while the button `port` (or any for `ANY`) of `robot` is pressed. */
function cppButtonPressed(
  robot: RobotId,
  port: string,
  config: ConfigurationModel,
): string | undefined {
  const buttons = CPP_BUTTONS[robot];
  if (!buttons) return undefined;
  const keys = Object.values(config.components).filter(
    (c) => c.componentType.toUpperCase() === 'KEYS',
  );
  const read = (name: string) =>
    buttons.read(name, keys.find((c) => c.name === name)?.pins.PIN1 ?? name);
  if (port !== C.ANY) return read(port);
  return buttons.any ?? `(${keys.map((c) => read(c.name)).join(' || ')})`;
}

/** Whether the C++ generator can translate the node for the robot. */
export function cppSupports(node: NepoExpr | NepoStmt, robot: RobotId): boolean {
  switch (node.kind) {
    case 'DriveActionStmt':
    case 'CurveActionStmt':
    case 'TurnActionStmt':
    case 'StopDriveStmt':
      return robot === 'mbot' || robot === 'botnroll';
    case 'SensorResetStmt':
      return node.sensorType === 'TIMER';
    case 'SensorExpr':
      return node.sensorType !== 'KEYS' || robot in CPP_BUTTONS;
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

const LIST_FUNCTIONS: Record<string, string> = {
  SUM: '_getListSum',
  MIN: '_getListMin',
  MAX: '_getListMax',
  AVERAGE: '_getListAverage',
  MEDIAN: '_getListMedian',
  STD_DEV: '_getListStandardDeviation',
};

function mapCppType(dt: NepoDataType): string {
  switch (dt) {
    case 'NUMBER':
      return 'double';
    case 'BOOLEAN':
      return 'bool';
    case 'STRING':
      return 'String';
    case 'COLOUR':
      return 'uint32_t';
    case 'ARRAY_NUMBER':
      return 'std::list<double>';
    case 'ARRAY_BOOLEAN':
      return 'std::list<bool>';
    case 'ARRAY_STRING':
      return 'std::list<String>';
    case 'ARRAY_COLOUR':
      return 'std::list<uint32_t>';
    case 'VOID':
      return 'void';
    default:
      return 'double';
  }
}

const FESTO_V2_SERVO_PIN_MAP: Record<string, string> = {
  S1: '14',
  S2: '27',
  S3: '26',
  S4: '25',
  '1': '14',
  '2': '27',
  '3': '26',
  '4': '25',
};

/** Generates C++ source code for the Calliope, Arduino, mBot, BOB3, and similar robots. */
export function generateCppSource(program: NepoProgram, config: ConfigurationModel): string {
  const robot = program.robot;
  const isCalliope = isRobotIn(CALLIOPE_CPP_ROBOTS, robot);
  const isFestoV2 = robot === 'festobionicv2';
  const isFestoV1 = robot === 'festobionic';
  const isFestoFlower = robot === 'festobionicflower';
  const isBob3 = robot === 'bob3';
  const isRob3rta = robot === 'rob3rta';
  const lines: string[] = [];

  if (isCalliope) {
    lines.push('#define _GNU_SOURCE');
    lines.push('#include "MicroBit.h"');
    lines.push('#include "NEPODefs.h"');
    lines.push('#include <list>');
    lines.push('#include <array>');
    lines.push('#include <stdlib.h>');
    lines.push('MicroBit _uBit;');
  } else if (isFestoV2) {
    lines.push('#define _ARDUINO_STL_NOT_NEEDED');
    lines.push('#include <Arduino.h>');
    lines.push('#include <NEPODefs.h>');
    lines.push('#include <ESP32Servo.h>');
    lines.push('#include <Adafruit_NeoPixel.h>');
    lines.push('');
    lines.push('// Festo Bionics Kit V2 onboard 5x WS2812 RGB LEDs on GPIO 13');
    lines.push('Adafruit_NeoPixel _rgbled_R(5, 13, NEO_GRB + NEO_KHZ800);');
    for (const comp of Object.values(config.components)) {
      if (
        comp.componentType.toUpperCase() === 'SERVO' ||
        comp.componentType.toUpperCase() === 'MOTOR'
      ) {
        lines.push(`Servo _servo_${comp.name};`);
      }
    }
  } else if (isFestoV1 || isFestoFlower) {
    lines.push('#define _ARDUINO_STL_NOT_NEEDED');
    lines.push('#include <Arduino.h>');
    lines.push('#include <NEPODefs.h>');
    lines.push('#include <ESP32Servo.h>');
    if (isFestoFlower) {
      lines.push('#include <Adafruit_NeoPixel.h>');
      lines.push('Adafruit_NeoPixel _rgbled_R(5, 16, NEO_GRB + NEO_KHZ800);');
    }
    for (const comp of Object.values(config.components)) {
      if (
        comp.componentType.toUpperCase() === 'SERVO' ||
        comp.componentType.toUpperCase() === 'MOTOR'
      ) {
        lines.push(`Servo _servo_${comp.name};`);
      }
    }
  } else if (isBob3 || isRob3rta) {
    lines.push('#include "bob3.h"');
    lines.push('Bob3 rob;');
  } else {
    lines.push('#include <Arduino.h>');
    lines.push('#include <NEPODefs.h>');
  }
  lines.push('');

  const isNibo = isBob3 || isRob3rta;
  const stringType = isCalliope ? 'ManagedString' : 'String';
  /** Declarations the program needs (helpers, timers), placed before the global variables. */
  const declarations = new Set<string>();

  /** Property of a configured component, e.g. `MOTOR_REVERSE`. */
  const componentProperty = (name: string, key: string): string | undefined => {
    const comp =
      config.components[name] ?? Object.values(config.components).find((c) => c.name === name);
    const value = comp?.pins[key] ?? comp?.properties[key];
    return value === undefined ? undefined : String(value);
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

  /** Fills `${arg}` placeholders of a MakeCode extension code template. */
  const fillTemplate = (
    template: string,
    args: Record<string, NepoExpr | string | number | boolean>,
  ) =>
    template.replace(/\$\{(\w+)\}/g, (match, name: string) => {
      const arg = args[name];
      if (arg === undefined) return match;
      return typeof arg === 'object' ? emitExpr(arg) : String(arg);
    });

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

  function emitExpr(expr: NepoExpr): string {
    switch (expr.kind) {
      case 'NumConst':
        return String(expr.value);
      case 'BoolConst':
        return expr.value ? 'true' : 'false';
      case 'StringConst':
        return isCalliope
          ? `ManagedString(${JSON.stringify(expr.value)})`
          : `String(${JSON.stringify(expr.value)})`;
      case 'ColorConst': {
        const hex = expr.hexValue.replace('#', '');
        const r = parseInt(hex.slice(0, 2) || 'ff', 16);
        const g = parseInt(hex.slice(2, 4) || 'ff', 16);
        const b = parseInt(hex.slice(4, 6) || 'ff', 16);
        if (isCalliope) {
          return `MicroBitColor(${r}, ${g}, ${b}, 255)`;
        }
        if (isFestoV2 || isFestoFlower) {
          return `_rgbled_R.Color(${r}, ${g}, ${b})`;
        }
        return `RGB(${r}, ${g}, ${b})`;
      }
      case 'RgbColorExpr':
        if (isCalliope) {
          return `MicroBitColor(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)}, 255)`;
        }
        return `_rgbled_R.Color(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)})`;
      case 'ImageConst': {
        const flat = expr.grid
          .map((row) => row.map((v) => (v > 0 ? 255 : 0)).join(', '))
          .join(', ');
        return `MicroBitImage("5,5:${flat}\\n")`;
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
        return map[expr.constant] ?? 'M_PI';
      }
      case 'VarRef':
        return `___${expr.name}`;
      case 'BinaryExpr': {
        if (expr.op === 'POWER') {
          return `pow(${emitExpr(expr.left)}, ${emitExpr(expr.right)})`;
        }
        if (expr.op === 'MOD') {
          return `fmod(${emitExpr(expr.left)}, ${emitExpr(expr.right)})`;
        }
        const opMap: Record<string, string> = {
          ADD: '+',
          MINUS: '-',
          MULTIPLY: '*',
          DIVIDE: '/',
          EQ: '==',
          NEQ: '!=',
          LT: '<',
          LTE: '<=',
          GT: '>',
          GTE: '>=',
          AND: '&&',
          OR: '||',
        };
        return `(${emitExpr(expr.left)} ${opMap[expr.op] ?? '+'} ${emitExpr(expr.right)})`;
      }
      case 'UnaryExpr':
        return expr.op === 'NOT' ? `(!${emitExpr(expr.expr)})` : `(-${emitExpr(expr.expr)})`;
      case 'MathSingleExpr': {
        const a = emitExpr(expr.arg);
        switch (expr.func) {
          case 'ROOT':
            return `sqrt(${a})`;
          case 'ABS':
            return `abs(${a})`;
          case 'SIN':
            return `sin(M_PI / 180.0 * (${a}))`;
          case 'COS':
            return `cos(M_PI / 180.0 * (${a}))`;
          case 'TAN':
            return `tan(M_PI / 180.0 * (${a}))`;
          case 'ROUND':
            return `round(${a})`;
          case 'ROUNDUP':
            return `ceil(${a})`;
          case 'ROUNDDOWN':
            return `floor(${a})`;
          default:
            return a;
        }
      }
      case 'SensorExpr': {
        if (expr.sensorType === 'KEYS')
          return cppButtonPressed(robot, expr.port, config) ?? 'false';
        if (isCalliope) {
          if (expr.sensorType === 'LIGHT')
            return 'round(_uBit.display.readLightLevel() * _GET_LIGHTLEVEL_MULTIPLIER)';
          if (expr.sensorType === 'TEMPERATURE') return '_uBit.thermometer.getTemperature()';
          if (expr.sensorType === 'COMPASS') return '_uBit.compass.heading()';
        }
        return '0';
      }
      case 'PinReadExpr':
        return expr.mode === 'ANALOG' ? `analogRead(${expr.pin})` : `digitalRead(${expr.pin})`;
      case 'MethodCallExpr':
        return `____${expr.name}(${expr.args.map(emitExpr).join(', ')})`;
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
        if (isCalliope) return `min(max(${value}, ${low}), ${high})`;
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
        const list = emitExpr(expr.list);
        // No random element yet: returns the first one.
        return expr.op === 'RANDOM'
          ? `_getListElementByIndex(${list}, 0)`
          : `${LIST_FUNCTIONS[expr.op]}(${list})`;
      }
      case 'TextJoinExpr':
        return expr.items.map((item) => `${stringType}(${emitExpr(item)})`).join(' + ');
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
        return `((int) ${emitExpr(expr.list)}.size())`;
      case 'ListIsEmptyExpr':
        return `${emitExpr(expr.list)}.empty()`;
      case 'ListGetIndexExpr': {
        const list = emitExpr(expr.list);
        const fn =
          expr.op === 'GET_REMOVE' ? '_getAndRemoveListElementByIndex' : '_getListElementByIndex';
        return `${fn}(${list}, ${listIndex(list, expr.position, expr.index)})`;
      }
      case 'ListIndexOfExpr':
        return `${expr.position === 'LAST' ? '_getLastOccuranceOfElement' : '_getFirstOccuranceOfElement'}(${emitExpr(expr.list)}, ${emitExpr(expr.item)})`;
      case 'NnGetOutputNeuronExpr':
        return `____${expr.neuronName}`;
      case 'NnGetWeightExpr':
        return `____w_${expr.fromNeuron}_${expr.toNeuron}`;
      case 'NnGetBiasExpr':
        return `____b_${expr.neuronName}`;
      case 'CustomExtensionExpr':
        return expr.codeTemplate?.cpp
          ? fillTemplate(expr.codeTemplate.cpp, expr.args)
          : `${expr.symbol}()`;
      default:
        expr satisfies UnsupportedNode<NepoExpr, typeof CPP_UNSUPPORTED_KINDS>;
        return '0';
    }
    return '0';
  }

  function emitStmt(stmt: NepoStmt, indent: string): void {
    switch (stmt.kind) {
      case 'AssignStmt':
        lines.push(`${indent}___${stmt.varName} = ${emitExpr(stmt.expr)};`);
        break;
      case 'VarDeclarationStmt':
        lines.push(
          `${indent}${mapCppType(stmt.varType)} ___${stmt.name} = ${emitExpr(stmt.value)};`,
        );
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
          lines.push(
            `${indent}    ${isCalliope ? '_uBit.sleep(_ITERATION_SLEEP_TIMEOUT);' : 'delay(1);'}`,
          );
          lines.push(`${indent}}`);
        } else if (stmt.mode === 'TIMES') {
          const tExpr = stmt.times ? emitExpr(stmt.times) : '10';
          lines.push(`${indent}for (int ___k = 0; ___k < ${tExpr}; ___k++) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(
            `${indent}    ${isCalliope ? '_uBit.sleep(_ITERATION_SLEEP_TIMEOUT);' : 'delay(1);'}`,
          );
          lines.push(`${indent}}`);
        } else if (stmt.mode === 'WHILE' || stmt.mode === 'UNTIL') {
          const cond = stmt.condition ? emitExpr(stmt.condition) : 'true';
          lines.push(`${indent}while ( ${stmt.mode === 'UNTIL' ? `!(${cond})` : cond} ) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(
            `${indent}    ${isCalliope ? '_uBit.sleep(_ITERATION_SLEEP_TIMEOUT);' : 'delay(1);'}`,
          );
          lines.push(`${indent}}`);
        } else if (stmt.mode === 'FOR') {
          const v = `___${stmt.varName || 'i'}`;
          const from = stmt.from ? emitExpr(stmt.from) : '0';
          const to = stmt.to ? emitExpr(stmt.to) : '10';
          const step = stmt.step ? emitExpr(stmt.step) : '1';
          lines.push(`${indent}for (double ${v} = ${from}; ${v} < ${to}; ${v} += ${step}) {`);
          stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(
            `${indent}    ${isCalliope ? '_uBit.sleep(_ITERATION_SLEEP_TIMEOUT);' : 'delay(1);'}`,
          );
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
        if (isCalliope) {
          lines.push(`${indent}_uBit.soundmotor.motor${stmt.port}On(${emitExpr(stmt.speed)});`);
        } else if (isFestoV2 || isFestoV1 || isFestoFlower) {
          lines.push(`${indent}_servo_${stmt.port}.write(${emitExpr(stmt.speed)});`);
        }
        break;
      case 'MotorStopActionStmt':
        if (isCalliope) {
          lines.push(`${indent}_uBit.soundmotor.motor${stmt.port}Off();`);
        }
        break;
      case 'DisplayTextActionStmt':
        if (isCalliope) {
          const fn = stmt.mode === 'CHARACTER' ? 'print' : 'scroll';
          lines.push(`${indent}_uBit.display.${fn}(${emitExpr(stmt.text)});`);
        } else {
          lines.push(`${indent}Serial.println(${emitExpr(stmt.text)});`);
        }
        break;
      case 'DisplayImageActionStmt':
        if (isCalliope) {
          lines.push(`${indent}_uBit.display.print(${emitExpr(stmt.image)});`);
        }
        break;
      case 'ClearDisplayActionStmt':
        if (isCalliope) {
          lines.push(`${indent}_uBit.display.clear();`);
        }
        break;
      case 'LedOnActionStmt':
        if (isCalliope) {
          lines.push(
            `${indent}_uBit.rgb.setColour(${stmt.color ? emitExpr(stmt.color) : 'MicroBitColor(255, 0, 0, 255)'});`,
          );
        } else if (isFestoV2 || isFestoFlower) {
          const idx = stmt.ledIndex ? emitExpr(stmt.ledIndex) : '0';
          const col = stmt.color ? emitExpr(stmt.color) : '_rgbled_R.Color(255, 0, 0)';
          lines.push(`${indent}_rgbled_R.setPixelColor(${idx}, ${col});`);
          lines.push(`${indent}_rgbled_R.show();`);
        } else if (isBob3 || isRob3rta) {
          lines.push(`${indent}rob.setLed(EYE_1, RED);`);
        } else {
          lines.push(`${indent}digitalWrite(_led_${stmt.port}, HIGH);`);
        }
        break;
      case 'LedOffActionStmt':
        if (isCalliope) {
          lines.push(`${indent}_uBit.rgb.off();`);
        } else if (isFestoV2 || isFestoFlower) {
          const idx = stmt.ledIndex ? emitExpr(stmt.ledIndex) : '0';
          lines.push(`${indent}_rgbled_R.setPixelColor(${idx}, _rgbled_R.Color(0, 0, 0));`);
          lines.push(`${indent}_rgbled_R.show();`);
        } else if (isBob3 || isRob3rta) {
          lines.push(`${indent}rob.setLed(EYE_1, OFF);`);
        } else {
          lines.push(`${indent}digitalWrite(_led_${stmt.port}, LOW);`);
        }
        break;
      case 'ToneActionStmt':
        if (isCalliope) {
          lines.push(
            `${indent}_uBit.soundmotor.soundOn(${emitExpr(stmt.frequency)}); _uBit.sleep(${emitExpr(stmt.duration)}); _uBit.soundmotor.soundOff();`,
          );
        } else {
          lines.push(
            `${indent}tone(_buzzer_${stmt.port || 'B'}, ${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)});`,
          );
        }
        break;
      case 'PlayNoteActionStmt':
        if (isCalliope) {
          lines.push(
            `${indent}_uBit.soundmotor.soundOn(${stmt.frequency}); _uBit.sleep(${stmt.duration}); _uBit.soundmotor.soundOff();`,
          );
        }
        break;
      case 'PinWriteActionStmt':
        lines.push(
          `${indent}${stmt.mode === 'ANALOG' ? 'analogWrite' : 'digitalWrite'}(${stmt.pin}, ${emitExpr(stmt.value)});`,
        );
        break;
      case 'SerialWriteActionStmt':
        lines.push(`${indent}Serial.println(${emitExpr(stmt.value)});`);
        break;
      case 'MethodCallVoidStmt':
        lines.push(`${indent}____${stmt.name}(${stmt.args.map(emitExpr).join(', ')});`);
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
        lines.push(
          `${indent}    ${isCalliope ? '_uBit.sleep(_ITERATION_SLEEP_TIMEOUT);' : 'delay(1);'}`,
        );
        lines.push(`${indent}}`);
        break;
      case 'FlowControlStmt':
        lines.push(`${indent}${stmt.mode === 'BREAK' ? 'break' : 'continue'};`);
        break;
      case 'MathChangeStmt':
        lines.push(`${indent}___${stmt.varName} += ${emitExpr(stmt.delta)};`);
        break;
      case 'TextAppendStmt':
        lines.push(
          isCalliope
            ? `${indent}___${stmt.varName} = ___${stmt.varName} + ManagedString(${emitExpr(stmt.text)});`
            : `${indent}___${stmt.varName} += String(${emitExpr(stmt.text)});`,
        );
        break;
      case 'ListSetIndexStmt': {
        const list = emitExpr(stmt.list);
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
        if (!cppSupports(stmt, robot)) break;
        const speed = emitExpr(stmt.speed);
        if (robot === 'mbot') {
          const distance = stmt.distance ? `, ${emitExpr(stmt.distance)}` : '';
          lines.push(
            `${indent}_meDrive.drive(${speed}, ${stmt.direction === 'FOREWARD' ? 1 : 0}${distance});`,
          );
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
        if (!cppSupports(stmt, robot)) break;
        const [left, right] = [emitExpr(stmt.speedLeft), emitExpr(stmt.speedRight)];
        if (robot === 'mbot') {
          const distance = stmt.distance ? `, ${emitExpr(stmt.distance)}` : '';
          lines.push(
            `${indent}_meDrive.steer(${left}, ${right}, ${stmt.direction === 'FOREWARD' ? 1 : 0}${distance});`,
          );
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
        if (!cppSupports(stmt, robot)) break;
        const speed = emitExpr(stmt.speed);
        if (robot === 'mbot') {
          const angle = stmt.angle ? `, ${emitExpr(stmt.angle)}` : '';
          lines.push(
            `${indent}_meDrive.turn(${speed}, ${stmt.direction === 'LEFT' ? 1 : 0}${angle});`,
          );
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
        if (!cppSupports(stmt, robot)) break;
        lines.push(`${indent}${robot === 'mbot' ? '_meDrive.stop();' : 'one.stop();'}`);
        break;
      case 'SensorResetStmt':
        if (!cppSupports(stmt, robot)) break;
        if (isCalliope) {
          declarations.add('int _initTime = 0;');
          lines.push(`${indent}_initTime = _uBit.systemTime();`);
        } else {
          declarations.add(`unsigned long __time_${stmt.port} = millis();`);
          lines.push(`${indent}__time_${stmt.port} = millis();`);
        }
        break;
      case 'NnStepStmt':
        lines.push(`${indent}____nnStep();`);
        break;
      case 'NnSetInputNeuronStmt':
        lines.push(`${indent}____${stmt.neuronName} = ${emitExpr(stmt.value)};`);
        break;
      case 'NnSetWeightStmt':
        lines.push(`${indent}____w_${stmt.fromNeuron}_${stmt.toNeuron} = ${emitExpr(stmt.value)};`);
        break;
      case 'NnSetBiasStmt':
        lines.push(`${indent}____b_${stmt.neuronName} = ${emitExpr(stmt.value)};`);
        break;
      case 'CustomExtensionStmt':
        lines.push(
          `${indent}${stmt.codeTemplate?.cpp ? fillTemplate(stmt.codeTemplate.cpp, stmt.args) : `${stmt.symbol}()`};`,
        );
        break;
      default:
        stmt satisfies UnsupportedNode<NepoStmt, typeof CPP_UNSUPPORTED_KINDS>;
        break;
    }
  }

  const signature = (m: NepoMethodDecl) =>
    `${mapCppType(m.returnType)} ____${m.name}(${m.parameters.map((p) => `${mapCppType(p.paramType)} ___${p.name}`).join(', ')})`;

  // Neural network: neuron, weight, and bias variables and the step function
  const nn = program.neuralNetwork;
  if (nn && nn.inputs.length > 0 && nn.outputs.length > 0) {
    const layers = neuralNetworkLayers(nn);
    for (const neuron of layers.flat()) {
      lines.push(`double ____${neuron};`);
    }
    const steps: string[] = [];
    for (let l = 0; l < layers.length - 1; l++) {
      layers[l + 1].forEach((target, t) => {
        lines.push(`double ____b_${target} = ${nn.biases[l + 1]?.[t] ?? 0};`);
        let sum = `____b_${target}`;
        layers[l].forEach((source, s) => {
          lines.push(`double ____w_${source}_${target} = ${nn.weights[l]?.[s]?.[t] ?? 0};`);
          sum += ` + ____${source} * ____w_${source}_${target}`;
        });
        steps.push(`    ____${target} = ${sum};`);
        const activation: Record<string, string> = {
          relu: `fmax(0.0, ____${target})`,
          tanh: `tanh(____${target})`,
          sigmoid: `1 / (1 + exp(-____${target}))`,
          bool: `____${target} < 1 ? 0 : 1`,
        };
        if (activation[nn.activationKey])
          steps.push(`    ____${target} = ${activation[nn.activationKey]};`);
      });
    }
    lines.push('', 'void ____nnStep() {', ...steps, '}', '');
  }

  const declarationsAt = lines.length;
  for (const gv of program.globalVariables) {
    lines.push(`${mapCppType(gv.varType)} ___${gv.name};`);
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
    for (const gv of program.globalVariables) {
      if (gv.value) {
        lines.push(`    ___${gv.name} = ${emitExpr(gv.value)};`);
      }
    }
    program.mainStatements.forEach((s) => emitStmt(s, '    '));
    lines.push('    release_fiber();');
    lines.push('}');
  } else {
    lines.push('');
    lines.push('void setup()');
    lines.push('{');
    lines.push('    Serial.begin(9600);');
    if (isFestoV2) {
      lines.push('    // Festo Bionics Kit V2: Enable actuator power supply on GPIO 33');
      lines.push('    pinMode(33, OUTPUT);');
      lines.push('    digitalWrite(33, HIGH);');
      lines.push('    _rgbled_R.begin();');
      lines.push('    _rgbled_R.clear();');
      lines.push('    _rgbled_R.show();');
      for (const comp of Object.values(config.components)) {
        if (
          comp.componentType.toUpperCase() === 'SERVO' ||
          comp.componentType.toUpperCase() === 'MOTOR'
        ) {
          const rawPin = comp.pins.PIN1 || comp.pins.PORT || comp.name;
          const gpio = FESTO_V2_SERVO_PIN_MAP[rawPin] || rawPin;
          lines.push(`    _servo_${comp.name}.attach(${gpio});`);
        }
      }
    } else if (isFestoV1 || isFestoFlower) {
      if (isFestoFlower) {
        lines.push('    _rgbled_R.begin();');
        lines.push('    _rgbled_R.show();');
      }
      for (const comp of Object.values(config.components)) {
        if (
          comp.componentType.toUpperCase() === 'SERVO' ||
          comp.componentType.toUpperCase() === 'MOTOR'
        ) {
          const pin = comp.pins.PIN1 || comp.pins.PORT || '25';
          lines.push(`    _servo_${comp.name}.attach(${pin});`);
        }
      }
    }
    for (const gv of program.globalVariables) {
      if (gv.value) {
        lines.push(`    ___${gv.name} = ${emitExpr(gv.value)};`);
      }
    }
    program.mainStatements.forEach((s) => emitStmt(s, '    '));
    lines.push('}');
    lines.push('');
    lines.push('void loop()');
    lines.push('{');
    if (program.arduinoLoopStatements && program.arduinoLoopStatements.length > 0) {
      program.arduinoLoopStatements.forEach((s) => emitStmt(s, '    '));
    }
    lines.push('}');
  }

  for (const m of program.methods) {
    lines.push('');
    lines.push(`${signature(m)} {`);
    m.statements.forEach((s) => emitStmt(s, '    '));
    if (m.returnExpr) {
      lines.push(`    return ${emitExpr(m.returnExpr)};`);
    }
    lines.push('}');
  }

  lines.splice(declarationsAt, 0, ...declarations);

  return lines.join('\n') + '\n';
}
