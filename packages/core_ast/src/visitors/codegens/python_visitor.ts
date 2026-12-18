import type {
  CodegenProfile,
  CodegenRuntime,
  ConfigurationModel,
  ConnectionKey,
  NnActivation,
} from '@edulab/protocol';
import { fittedImage } from '@edulab/platforms';
import { isOfType, MelodySchema, NumberedSoundSchema } from '@edulab/protocol';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import {
  EV3DEV_IMPORTS,
  EV3DEV_MAIN,
  Ev3devHardware,
  ev3devColour,
  ev3devMotorPower,
  ev3devSensor,
  ev3devStatement,
} from './ev3dev_python.js';
import { fillTemplate } from './extension_templates.js';
import {
  pyString,
  safeExtensionSymbol,
  safeIdentifier,
  safePinToken,
  safeTimerPort,
} from './safe_codegen.js';
import {
  PYBRICKS_MAIN,
  PybricksHardware,
  pybricksColour,
  pybricksImage,
  pybricksSensor,
  pybricksStatement,
} from './pybricks_python.js';
import {
  MOVE_HUB_MAIN,
  MoveHubHardware,
  moveHubColour,
  moveHubSensor,
  moveHubStatement,
} from './pybricks_movehub_python.js';
import {
  Ev3PybricksHardware,
  PYBRICKS_EV3_MAIN,
  pybricksEv3Colour,
  pybricksEv3MotorPower,
  pybricksEv3Sensor,
  pybricksEv3Statement,
} from './pybricks_ev3_python.js';
import {
  SpikeHardware,
  spikeColour,
  spikeImage,
  spikeSensor,
  spikeStatement,
} from './spike_python.js';
import { isImageShiftCount, NO_MATRIX, sizedMatrixCode } from './images.js';
import { neuralNetworkSum, neuralNetworkUnits, runnableNeuralNetwork } from './neural_network.js';
import { PYTHON_BINARY_OPS } from './operators.js';
import { callibotPart, usesCallibot } from './callibot.js';
import { usedCalliopeAddons } from './calliope_addons.js';
import {
  CALLIBOT_IDS,
  EDISON_TUNES,
  mbedSound,
  pythonButtonPressed,
  pythonSupports,
  PYTHON_HELPERS,
} from './python_robots.js';
import type { UnsupportedNode } from './unsupported.js';
import { UNKNOWN_KINDS } from './unsupported.js';
import type { CodegenOptions } from './codegen_options.js';
import { usesRadio, usesRadioRssi } from './radio.js';
import { usesSpeech } from './speech.js';
import { SPEECH_VOICES, speechVoiceOfLocale } from '../../ast/speech_language.js';

/** Node kinds the Python generator does not support; see also {@link pythonSupports}. */
export const PYTHON_UNSUPPORTED_KINDS = [
  ...UNKNOWN_KINDS,
  // Relays are wired to Arduino boards, whose code is C++.
  'RelayActionStmt',
  // Only the Calliope's C++ dims the whole display.
  'DisplaySetBrightnessActionStmt',
  'DisplayGetBrightnessExpr',
  // Only the mBot, BOB3 and ROB3RTA send messages by infrared light.
  'IrSendStmt',
  'IrReceiveExpr',
  // Only BOB3 and ROB3RTA remember a number when switched off.
  'RememberStmt',
  'RecallExpr',
] as const satisfies readonly NepoNodeKind[];

/** Statements whose support depends on the robot ({@link pythonSupports}). */
type RobotSpecificStmt = Extract<
  NepoStmt,
  {
    kind:
      | 'SensorResetStmt'
      | 'PlayFileActionStmt'
      | 'SetVolumeActionStmt'
      | 'SpeakerSwitchActionStmt'
      | 'SayTextActionStmt'
      | 'SetLanguageActionStmt'
      | 'ShowPictureActionStmt'
      | 'BluetoothSendStmt'
      | 'RadioSendStmt'
      | 'RadioSetChannelStmt'
      | 'MotorSetPowerActionStmt'
      | 'StatusLightActionStmt'
      | 'PinWriteActionStmt'
      | 'OmniDriveActionStmt'
      | 'MotorPairOnActionStmt'
      | 'MotorPairStopActionStmt'
      | 'MotionKitActionStmt'
      | 'SwitchLedMatrixActionStmt'
      | 'FourDigitDisplayShowActionStmt'
      | 'FourDigitDisplayClearActionStmt'
      | 'LedBarSetActionStmt';
  }
>;

/** Python index expression for a list position. */
function listIndex(position: string, index: string): string {
  switch (position) {
    case 'FROM_START':
      return index;
    case 'FROM_END':
      return `-1 - ${index}`;
    case 'LAST':
      return '-1';
    default:
      // `FIRST`, and `RANDOM` for backwards compatibility
      return '0';
  }
}

/**
 * A user variable or parameter in Python. The prefix keeps user names apart from the names of
 * the runtimes and of Python, e.g. `hal` or `print`, as in the legacy lab.
 */
function pyVar(name: string): string {
  return `___${safeIdentifier(name)}`;
}

/** A `#rrggbb` colour as a tuple of its red, green and blue, as MicroPython LEDs take it. */
function rgbTuple(hex: string): string {
  const channel = (i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) || 0;
  return `(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

/** A user function in Python, prefixed like {@link pyVar} but apart from variables. */
function pyMethod(name: string): string {
  return `____${safeIdentifier(name)}`;
}

/** Generates Python source code (MicroPython, Pybricks, EdPy, and others) for the robot. */
export function generatePythonSource(
  program: NepoProgram,
  config: ConfigurationModel,
  codegen: CodegenProfile,
  { locale, matrix = NO_MATRIX }: CodegenOptions = {},
): string {
  const runtime = codegen.runtime;
  // Without floating point, `/` divides whole numbers and rounds down.
  const integers = codegen.integersOnly ?? false;
  const lines: string[] = [];
  // The motors and sensors of the EV3 that the program uses.
  const ev3dev = runtime === 'ev3dev' ? new Ev3devHardware(program, config) : null;
  if (ev3dev && usesSpeech(program)) ev3dev.speakIn(speechVoiceOfLocale(locale));
  // The hub's motors, sensors and features that the program uses.
  const pybricks = runtime === 'pybricks' ? new PybricksHardware(program, config, matrix) : null;
  const spike = runtime === 'spike' ? new SpikeHardware(program, config, matrix) : null;
  const ev3Pybricks = runtime === 'pybricks-ev3' ? new Ev3PybricksHardware(program, config) : null;
  const moveHub = runtime === 'pybricks-movehub' ? new MoveHubHardware(program, config) : null;

  const radio = runtime === 'micropython-mbed' && usesRadio(program);
  const mbed = runtime === 'micropython-mbed';
  // Of the micro:bit-like boards, only the Calliope mini V3 has motor ports and a Calli:bot.
  const calliope = mbed && codegen.boardModule === 'calliopemini';
  // The Calli:bot is set up at the start and its motors stopped at the end.
  const callibot = calliope && usesCallibot(program, config);
  // The add-on modules are set up at the start too.
  const addons = calliope ? usedCalliopeAddons(program) : new Set<never>();

  // Platform-specific imports & hardware initialization preamble
  switch (runtime) {
    case 'pybricks':
      lines.push(...(pybricks?.importLines() ?? []), '', ...(pybricks?.setupLines() ?? []));
      break;
    case 'pybricks-ev3':
      lines.push(...(ev3Pybricks?.importLines() ?? []), '', ...(ev3Pybricks?.setupLines() ?? []));
      break;
    // Their imports follow at the end, once the modules and tools they use are known.
    case 'pybricks-movehub':
      lines.push(...(moveHub?.setupLines() ?? []));
      break;
    case 'spike':
      lines.push(...(spike?.setupLines() ?? []));
      break;
    case 'micropython-mbed':
      lines.push(`from ${codegen.boardModule ?? 'microbit'} import *`);
      lines.push('import math');
      lines.push('import random');
      lines.push('import music');
      lines.push('import machine');
      if (radio) lines.push('import radio');
      if (callibot) lines.push('from callibot2 import Callibot2', '', 'callibot = Callibot2()');
      if (addons.has('fourDigitDisplay'))
        lines.push('from tm1637 import TM1637', '_fdd = TM1637()');
      if (addons.has('humidity')) lines.push('from sht31 import SHT31', '_sht31 = SHT31()');
      if (addons.has('colour')) lines.push('from tcs3472 import tcs3472', '_tcs3472 = tcs3472()');
      break;
    case 'ev3dev':
      lines.push(...EV3DEV_IMPORTS, '', ...(ev3dev?.configurationLines() ?? []));
      break;
    case 'edison':
      lines.push('import Ed');
      lines.push('Ed.EdisonVersion = Ed.V2');
      lines.push('Ed.DistanceUnits = Ed.CM');
      lines.push('Ed.Tempo = Ed.TEMPO_SLOW');
      break;
    case 'mbot2':
      lines.push('import cyberpi');
      lines.push('import mbuild');
      lines.push('import mbot2');
      lines.push('import time');
      lines.push('import math');
      break;
    default:
      lines.push('import math');
      lines.push('import time');
      break;
  }
  lines.push('');

  // Neural network: neuron, weight, bias variables, and the step function
  const nn = runnableNeuralNetwork(program);
  const nnGlobals: string[] = [];
  if (nn) {
    const { neurons, units } = neuralNetworkUnits(nn);
    for (const neuron of neurons) {
      const id = safeIdentifier(neuron);
      lines.push(`____${id} = 0`);
      nnGlobals.push(`____${id}`);
    }
    const steps: string[] = [];
    for (const unit of units) {
      const unitId = safeIdentifier(unit.neuron);
      const target = `____${unitId}`;
      lines.push(`____b_${unitId} = ${unit.bias}`);
      nnGlobals.push(`____b_${unitId}`);
      for (const input of unit.inputs) {
        const srcId = safeIdentifier(input.neuron);
        lines.push(`____w_${srcId}_${unitId} = ${input.weight}`);
        nnGlobals.push(`____w_${srcId}_${unitId}`);
      }
      steps.push(`    ${target} = ${neuralNetworkSum(unit)}`);
      const activation: Partial<Record<NnActivation, string>> = {
        relu: `max(0, ${target})`,
        tanh: `math.tanh(${target})`,
        sigmoid: `1 / (1 + math.exp(-${target}))`,
        bool: `0 if ${target} < 1 else 1`,
      };
      if (activation[nn.activation]) steps.push(`    ${target} = ${activation[nn.activation]}`);
    }
    lines.push('');
    lines.push('def ____nnStep():');
    lines.push(`    global ${units.map((u) => `____${safeIdentifier(u.neuron)}`).join(', ')}`);
    lines.push(...steps);
    lines.push('');
  }
  // Helper functions used by the program are inserted here.
  const helperInsertAt = lines.length;
  const usedHelpers = new Set<string>();
  const useHelper = (name: string): string => {
    for (const dependency of PYTHON_HELPERS[name]?.uses ?? []) useHelper(dependency);
    usedHelpers.add(name);
    return name;
  };

  /** Connector of a configured component, e.g. its `PORT`. */
  const componentConnection = (name: string, key: ConnectionKey): string | undefined =>
    (
      (Object.hasOwn(config.components, name) ? config.components[name] : undefined) ??
      Object.values(config.components).find((c) => c.name === name)
    )?.connections[key];

  /** The port a configured component is connected to. */
  const componentPort = (name: string): string | undefined => componentConnection(name, 'PORT');

  /** The pin object of pin `pin`: named by its number, as in `pin1`, unless the robot names it. */
  const mbedPin = (pin: string): string => {
    const mapped =
      codegen.pinNames && Object.hasOwn(codegen.pinNames, pin) ? codegen.pinNames[pin] : undefined;
    return mapped ?? `pin${pin.replace(/\D+/g, '') || '0'}`;
  };

  /** The board motor port, `A` or `B`, of the configured motor `name`. */
  const boardMotorPort = (name: string): string => safePinToken(componentPort(name) ?? name, 'A');

  /** The argument for the pin that the speaker is connected to, if it isn't the default one. */
  const musicPin = codegen.musicPin ? `, ${codegen.musicPin}` : '';

  /** Plays a tone of the period on the Edison and waits until it has ended. */
  function emitEdisonTone(period: string, duration: string, indent: string): void {
    lines.push(`${indent}Ed.PlayTone(${period}, ${duration})`);
    lines.push(`${indent}Ed.TimeWait(${duration}, Ed.TIME_MILLISECONDS)`);
    // The clap sensor hears the tone, so its reading is dropped.
    lines.push(`${indent}Ed.ReadClapSensor()`);
  }

  /** Plays a tone and waits until it has ended; `pythonSupports` reports the other runtimes. */
  function emitTone(frequency: string, duration: string, indent: string): void {
    switch (runtime) {
      case 'micropython-mbed':
        lines.push(`${indent}music.pitch(int(${frequency}), int(${duration})${musicPin})`);
        break;
      case 'edison':
        emitEdisonTone(`8000000/${frequency}`, duration, indent);
        break;
      case 'mbot2':
        lines.push(`${indent}cyberpi.audio.play_tone(int(${frequency}), ${duration} * 0.001)`);
        break;
      default:
        break;
    }
  }

  /** Runs a Calliope mini V3 motor or servo, on the board or the Calli:bot, at `value`. */
  function calliopeMotorOn(name: string, value: string, indent: string, isServo = false): void {
    const add = (line: string) => lines.push(`${indent}${line}`);
    const servo = callibotPart(config, name, 'servo');
    const motor = callibotPart(config, name, 'motor');
    if (isServo && servo) {
      add(`callibot.servo(${CALLIBOT_IDS[servo]}, ${value})`);
    } else if (isServo) {
      const pin = mbedPin(boardMotorPort(name));
      add(`${pin}.set_analog_period(20)`);
      add(`${pin}.write_analog(${useHelper('_servoAngle')}(${value}))`);
    } else if (motor) {
      add(`callibot.set_speed_motor(${CALLIBOT_IDS[motor]}, ${value})`);
    } else {
      add(`${useHelper('_setMotor')}("${boardMotorPort(name)}", ${value})`);
    }
  }

  /** A text argument: constants as they are, everything else converted with `str`. */
  function pythonText(expr: NepoExpr): string {
    return expr.kind === 'StringConst' ? emitExpr(expr) : `str(${emitExpr(expr)})`;
  }

  // On the SPIKE firmware, the program and its functions are coroutines.
  const def = spike ? 'async def' : 'def';

  function methodCall(name: string, args: NepoExpr[]): string {
    const call = `${pyMethod(name)}(${args.map(emitExpr).join(', ')})`;
    return spike ? `(await ${call})` : call;
  }

  function emitExpr(expr: NepoExpr): string {
    switch (expr.kind) {
      case 'NumConst':
        return String(expr.value);
      case 'BoolConst':
        return expr.value ? 'True' : 'False';
      case 'StringConst':
        return JSON.stringify(expr.value);
      case 'ColorConst':
        if (ev3dev) return ev3devColour(expr.hexValue);
        if (spike) return spikeColour(expr.hexValue, spike);
        if (mbed) return rgbTuple(expr.hexValue);
        if (ev3Pybricks) return pybricksEv3Colour(expr.hexValue);
        if (moveHub) return moveHubColour(expr.hexValue);
        return pybricks ? pybricksColour(expr.hexValue) : JSON.stringify(expr.hexValue);
      case 'RgbColorExpr':
        return `(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)})`;
      case 'ImageConst': {
        const grid = fittedImage(expr.grid, matrix);
        if (pybricks) return pybricksImage(grid);
        if (spike) return spikeImage(grid);
        if (expr.predefinedName) {
          return `Image.${expr.predefinedName}`;
        }
        return `Image("${grid.map((row) => row.join('')).join(':')}")`;
      }
      case 'ImageInvertExpr': {
        const image = emitExpr(expr.image);
        const hub = pybricks ?? spike;
        return hub ? `${hub.use('invert_image')}(${image})` : `${image}.invert()`;
      }
      case 'ImageShiftExpr': {
        const image = emitExpr(expr.image);
        const count = emitExpr(expr.count);
        const direction = expr.direction.toLowerCase();
        const hub = pybricks ?? spike;
        if (hub) return `${hub.use('shift_image')}(${image}, '${direction}', ${count})`;
        const steps = isImageShiftCount(expr.count, matrix)
          ? count
          : `${useHelper('_shiftCount')}(${count})`;
        return `${image}.shift_${direction}(${steps})`;
      }
      case 'DisplayGetPixelExpr': {
        const getPixel = pybricks
          ? pybricks.use('get_pixel')
          : spike
            ? spike.use('get_pixel')
            : useHelper('_getPixel');
        return `${getPixel}(${emitExpr(expr.x)}, ${emitExpr(expr.y)})`;
      }
      case 'NullConst':
        return 'None';
      // Reported by validation, see `PYTHON_UNSUPPORTED_KINDS`.
      case 'UnknownExpr':
      case 'DisplayGetBrightnessExpr':
        return '0';
      case 'IrReceiveExpr':
        return "''";
      case 'RecallExpr':
        return '0';
      case 'MathConst': {
        const map: Record<string, string> = {
          PI: 'math.pi',
          E: 'math.e',
          GOLDEN_RATIO: '((1 + math.sqrt(5)) / 2)',
          SQRT2: 'math.sqrt(2)',
          SQRT1_2: 'math.sqrt(0.5)',
          INFINITY: 'float("inf")',
        };
        return map[expr.constant] ?? 'math.pi';
      }
      case 'VarRef':
        return pyVar(expr.name);
      case 'BinaryExpr': {
        const op = integers && expr.op === 'DIVIDE' ? '//' : PYTHON_BINARY_OPS[expr.op];
        return `(${emitExpr(expr.left)} ${op} ${emitExpr(expr.right)})`;
      }
      case 'UnaryExpr':
        return expr.op === 'NOT' ? `(not ${emitExpr(expr.expr)})` : `(-${emitExpr(expr.expr)})`;
      case 'TernaryExpr':
        return `(${emitExpr(expr.thenExpr)} if ${emitExpr(expr.condition)} else ${emitExpr(expr.elseExpr)})`;
      case 'MathSingleExpr': {
        const a = emitExpr(expr.arg);
        switch (expr.func) {
          case 'ROOT':
            return `math.sqrt(${a})`;
          case 'ABS':
            return `abs(${a})`;
          case 'SIN':
            return `math.sin(math.radians(${a}))`;
          case 'COS':
            return `math.cos(math.radians(${a}))`;
          case 'TAN':
            return `math.tan(math.radians(${a}))`;
          case 'ASIN':
            return `math.degrees(math.asin(${a}))`;
          case 'ACOS':
            return `math.degrees(math.acos(${a}))`;
          case 'ATAN':
            return `math.degrees(math.atan(${a}))`;
          case 'EXP':
            return `math.exp(${a})`;
          case 'LN':
            return `math.log(${a})`;
          case 'LOG10':
            // The `math` of the Pybricks and SPIKE firmwares has no `log10`.
            return pybricks || spike || ev3Pybricks
              ? `(math.log(${a}) / math.log(10))`
              : `math.log10(${a})`;
          // Whole numbers are rounded already.
          case 'ROUND':
            return integers ? a : `round(${a})`;
          case 'ROUNDUP':
            return integers ? a : `math.ceil(${a})`;
          case 'ROUNDDOWN':
            return integers ? a : `math.floor(${a})`;
          case 'SQUARE':
            return `(${a} ** 2)`;
          case 'POW10':
            return `(10 ** ${a})`;
        }
      }
      case 'MathPropExpr': {
        const a = emitExpr(expr.arg1);
        switch (expr.prop) {
          case 'EVEN':
            return `(${a} % 2 == 0)`;
          case 'ODD':
            return `(${a} % 2 != 0)`;
          case 'POSITIVE':
            return `(${a} > 0)`;
          case 'NEGATIVE':
            return `(${a} < 0)`;
          case 'WHOLE':
            return `(${a} % 1 == 0)`;
          case 'DIVISIBLE_BY':
            return `(${a} % ${expr.arg2 ? emitExpr(expr.arg2) : '1'} == 0)`;
          case 'PRIME':
            return `${useHelper('_isPrime')}(${a})`;
        }
      }
      case 'MathConstrainExpr':
        return `min(max(${emitExpr(expr.value)}, ${emitExpr(expr.low)}), ${emitExpr(expr.high)})`;
      case 'MathRandomIntExpr': {
        // The Move hub has no `random` module.
        const randint = moveHub ? moveHub.use('randint') : 'random.randint';
        return `${randint}(int(${emitExpr(expr.from)}), int(${emitExpr(expr.to)}))`;
      }
      case 'MathRandomFloatExpr':
        return 'random.random()';
      case 'MathOnListExpr': {
        const l = emitExpr(expr.list);
        if (expr.op === 'SUM') return `sum(${l})`;
        if (expr.op === 'MIN') return `min(${l})`;
        if (expr.op === 'MAX') return `max(${l})`;
        if (expr.op === 'AVERAGE') return `(sum(${l}) / float(len(${l})))`;
        return `sum(${l})`;
      }
      case 'TextJoinExpr':
        return `"".join([${expr.items.map((i) => `str(${emitExpr(i)})`).join(', ')}])`;
      case 'NumberCastExpr':
        return expr.to === 'CHAR'
          ? `chr(int(${emitExpr(expr.value)}))`
          : `str(${emitExpr(expr.value)})`;
      case 'TextToNumberExpr':
        return `${integers ? 'int' : 'float'}(${emitExpr(expr.value)})`;
      case 'CharCodeExpr':
        return `ord(${emitExpr(expr.text)}[int(${emitExpr(expr.index)})])`;
      case 'ListCreateExpr':
        return `[${expr.items.map(emitExpr).join(', ')}]`;
      case 'ListRepeatExpr':
        return `[${emitExpr(expr.item)}] * int(${emitExpr(expr.count)})`;
      case 'ListLengthExpr':
        return `len(${emitExpr(expr.list)})`;
      case 'ListIsEmptyExpr':
        return `(len(${emitExpr(expr.list)}) == 0)`;
      case 'ListGetIndexExpr': {
        const ix = listIndex(expr.position, expr.index ? emitExpr(expr.index) : '0');
        return expr.op === 'GET_REMOVE'
          ? `${emitExpr(expr.list)}.pop(${ix})`
          : `${emitExpr(expr.list)}[${ix}]`;
      }
      case 'ListGetSublistExpr': {
        const list = emitExpr(expr.list);
        const from = expr.fromIndex ? emitExpr(expr.fromIndex) : '0';
        const to = expr.toIndex ? emitExpr(expr.toIndex) : '0';
        const start = expr.from === 'FIRST' ? '' : listIndex(expr.from, from);
        // The slice's end is exclusive, the block's is not.
        const end =
          expr.to === 'LAST' ? '' : expr.to === 'FROM_START' ? `${to} + 1` : `len(${list}) - ${to}`;
        return `${list}[${start}:${end}]`;
      }
      case 'ListIndexOfExpr':
        return `${emitExpr(expr.list)}.index(${emitExpr(expr.item)})`;
      case 'MethodCallExpr':
        return methodCall(expr.name, expr.args);
      case 'SensorExpr': {
        if (expr.sensorType === 'KEYS') {
          return pythonButtonPressed(runtime, expr.port, config) ?? 'False';
        }
        const ev3devRead = ev3dev ? ev3devSensor(expr, ev3dev) : undefined;
        if (ev3devRead) return ev3devRead;
        const hubRead = pybricks
          ? pybricksSensor(expr, pybricks)
          : spike
            ? spikeSensor(expr, spike)
            : ev3Pybricks
              ? pybricksEv3Sensor(expr, ev3Pybricks)
              : moveHub
                ? moveHubSensor(expr, moveHub)
                : undefined;
        if (hubRead) return hubRead;
        switch (runtime) {
          case 'micropython-mbed':
            if (expr.sensorType === 'TEMPERATURE') return 'temperature()';
            if (expr.sensorType === 'LIGHT') return 'display.read_light_level()';
            if (expr.sensorType === 'COMPASS') return 'compass.heading()';
            if (expr.sensorType === 'SOUND') return 'int((microphone.sound_level() / 255) * 100)';
            if (expr.sensorType === 'PINTOUCH') return `${mbedPin(expr.port)}.is_touched()`;
            if (expr.sensorType === 'TOUCH' && componentPort(expr.port) === 'LOGO') {
              return 'pin_logo.is_touched()';
            }
            if (expr.sensorType === 'GESTURE') {
              // MicroPython names the gestures in lowercase words, e.g. `face up`.
              return `(${pyString(expr.mode.toLowerCase().replace('_', ' '), '"')} == accelerometer.current_gesture())`;
            }
            // An ultrasonic sensor that is no Calli:bot's is on a Grove socket, A1 by default.
            if (expr.sensorType === 'ULTRASONIC' && calliope) {
              return callibotPart(config, expr.port, 'ultrasonic')
                ? 'callibot.get_ultrasonic_sensor()'
                : `${useHelper('_ultrasonicDistance')}(${mbedPin(componentPort(expr.port) ?? '5')})`;
            }
            if (expr.sensorType === 'INFRARED') {
              const lineSensor = callibotPart(config, expr.port, 'infrared');
              if (lineSensor) return `callibot.get_line_sensor(${CALLIBOT_IDS[lineSensor]})`;
            }
            if (expr.sensorType === 'GYRO') {
              return `${useHelper('_getRotation')}("${expr.slot === 'Y' ? 'roll' : 'pitch'}")`;
            }
            if (expr.sensorType === 'ACCELEROMETER') {
              const axis = (name: string) => `accelerometer.get_${name}()`;
              return expr.slot === 'STRENGTH'
                ? `math.sqrt(${['x', 'y', 'z'].map((name) => `${axis(name)} ** 2`).join(' + ')})`
                : axis(safePinToken((expr.slot ?? 'X').toLowerCase(), 'x'));
            }
            if (expr.sensorType === 'HUMIDITY') {
              return expr.mode === 'TEMPERATURE' ? '_sht31.temperature()' : '_sht31.humidity()';
            }
            // The sensor reads at most about 950 in water.
            if (expr.sensorType === 'MOISTURE') {
              return `((${mbedPin(componentPort(expr.port) ?? '5')}.read_analog() / 950) * 100)`;
            }
            if (expr.sensorType === 'TCS3472') {
              if (expr.mode === 'LIGHT') return 'int(_tcs3472.light() / 40)';
              return expr.mode === 'RGB' ? 'list(_tcs3472.rgb())' : '_tcs3472.rgb()';
            }
            break;
        }
        return `get_sample(${pyString(expr.sensorType, '"')}, ${pyString(expr.mode, '"')}, ${pyString(expr.port, '"')})`;
      }
      case 'PinReadExpr': {
        // Programs read a pin by the name of its sensor.
        const pin = mbedPin(componentConnection(expr.pin, 'PORT') ?? expr.pin);
        if (expr.mode === 'PULSEHIGH' || expr.mode === 'PULSELOW') {
          return `machine.time_pulse_us(${pin}, ${expr.mode === 'PULSEHIGH' ? 1 : 0})`;
        }
        return `${pin}.read_${expr.mode === 'ANALOG' ? 'analog' : 'digital'}()`;
      }
      case 'NnGetOutputNeuronExpr':
        return `____${safeIdentifier(expr.neuronName)}`;
      case 'NnGetWeightExpr':
        return `____w_${safeIdentifier(expr.fromNeuron)}_${safeIdentifier(expr.toNeuron)}`;
      case 'NnGetBiasExpr':
        return `____b_${safeIdentifier(expr.neuronName)}`;
      // Only some robots read these (see `pythonSupports`); validation reports the others.
      case 'MotorGetPowerExpr':
        if (ev3Pybricks) return pybricksEv3MotorPower(expr, ev3Pybricks);
        return ev3dev ? ev3devMotorPower(expr, ev3dev) : '0';
      case 'GetVolumeExpr':
        if (ev3Pybricks) return 'ev3.speaker.volume()';
        return runtime === 'mbot2' ? 'cyberpi.audio.get_vol()' : 'hal.getVolume()';
      case 'BluetoothConnectExpr':
        return `hal.establishConnectionTo(${pythonText(expr.address)})`;
      case 'BluetoothWaitForConnectionExpr':
        return 'hal.waitForConnection()';
      case 'BluetoothReceiveExpr':
        return `hal.readMessage(${emitExpr(expr.connection)})`;
      case 'BluetoothCheckConnectExpr':
        return `${useHelper('_isConnected')}(${emitExpr(expr.connection)})`;
      case 'RadioReceiveExpr':
        return `${useHelper('_receiveMessage')}("${expr.dataType}")`;
      // Set by `_receiveMessage`.
      case 'RadioRssiExpr':
        return '_rssi';
      case 'CustomExtensionExpr':
        return expr.codeTemplate?.python
          ? fillTemplate(expr.codeTemplate.python, expr.args, emitExpr, 'python')
          : `${safeExtensionSymbol(expr.symbol)}()`;
    }
  }

  function emitStmts(stmts: NepoStmt[], indent: string): void {
    const start = lines.length;
    for (const stmt of stmts) {
      emitStmt(stmt, indent);
    }
    // A Python block needs a statement, also if none of its blocks generates code.
    if (lines.length === start) lines.push(`${indent}pass`);
  }

  function emitStmt(stmt: NepoStmt, indent: string): void {
    const runtimeCode = ev3dev
      ? ev3devStatement(stmt, ev3dev, emitExpr)
      : pybricks
        ? pybricksStatement(stmt, pybricks, emitExpr)
        : spike
          ? spikeStatement(stmt, spike, emitExpr)
          : ev3Pybricks
            ? pybricksEv3Statement(stmt, ev3Pybricks, emitExpr)
            : moveHub
              ? moveHubStatement(stmt, moveHub, emitExpr)
              : undefined;
    if (runtimeCode !== undefined) {
      // `null`: no code, e.g. for a drive statement on a robot without a drive.
      if (runtimeCode !== null) {
        for (const line of [runtimeCode].flat()) lines.push(`${indent}${line}`);
      }
      return;
    }
    switch (stmt.kind) {
      case 'AssignStmt':
        lines.push(`${indent}${pyVar(stmt.varName)} = ${emitExpr(stmt.expr)}`);
        break;
      case 'VarDeclarationStmt':
        lines.push(`${indent}${pyVar(stmt.name)} = ${emitExpr(stmt.value)}`);
        break;
      case 'IfStmt': {
        stmt.branches.forEach((branch, idx) => {
          const kw = idx === 0 ? 'if' : 'elif';
          lines.push(`${indent}${kw} ${emitExpr(branch.condition)}:`);
          emitStmts(branch.statements, `${indent}    `);
        });
        if (stmt.elseStatements.length > 0) {
          lines.push(`${indent}else:`);
          emitStmts(stmt.elseStatements, `${indent}    `);
        }
        break;
      }
      case 'RepeatStmt': {
        if (stmt.mode === 'FOREVER') {
          lines.push(`${indent}while True:`);
          emitStmts(stmt.statements, `${indent}    `);
        } else if (stmt.mode === 'TIMES') {
          lines.push(`${indent}for _ in range(int(${stmt.times ? emitExpr(stmt.times) : '10'})):`);
          emitStmts(stmt.statements, `${indent}    `);
        } else if (stmt.mode === 'WHILE') {
          lines.push(`${indent}while ${stmt.condition ? emitExpr(stmt.condition) : 'True'}:`);
          emitStmts(stmt.statements, `${indent}    `);
        } else if (stmt.mode === 'UNTIL') {
          lines.push(
            `${indent}while not (${stmt.condition ? emitExpr(stmt.condition) : 'False'}):`,
          );
          emitStmts(stmt.statements, `${indent}    `);
        } else if (stmt.mode === 'FOR') {
          const v = pyVar(stmt.varName || 'i');
          const from = stmt.from ? emitExpr(stmt.from) : '0';
          const to = stmt.to ? emitExpr(stmt.to) : '10';
          const step = stmt.step ? emitExpr(stmt.step) : '1';
          lines.push(`${indent}for ${v} in range(int(${from}), int(${to}), int(${step})):`);
          emitStmts(stmt.statements, `${indent}    `);
        } else if (stmt.mode === 'FOR_EACH') {
          const v = pyVar(stmt.varName || 'item');
          const list = stmt.listExpr ? emitExpr(stmt.listExpr) : '[]';
          lines.push(`${indent}for ${v} in ${list}:`);
          emitStmts(stmt.statements, `${indent}    `);
        }
        break;
      }
      case 'WaitStmt': {
        lines.push(`${indent}while True:`);
        stmt.branches.forEach((branch, idx) => {
          const kw = idx === 0 ? 'if' : 'elif';
          lines.push(`${indent}    ${kw} ${emitExpr(branch.condition)}:`);
          emitStmts(branch.statements, `${indent}        `);
          lines.push(`${indent}        break`);
        });
        const pause: Partial<Record<CodegenRuntime, string>> = {
          pybricks: 'wait(10)',
          'pybricks-ev3': 'wait(10)',
          'pybricks-movehub': 'wait(10)',
          spike: 'await runloop.sleep_ms(10)',
          ev3dev: 'hal.waitFor(15)',
        };
        lines.push(`${indent}    ${pause[runtime] ?? 'sleep(10)'}`);
        break;
      }
      case 'WaitTimeStmt': {
        const ms = emitExpr(stmt.durationMs);
        switch (runtime) {
          case 'micropython-mbed':
            lines.push(`${indent}sleep(${ms})`);
            break;
          default:
            lines.push(`${indent}time.sleep(${ms} / 1000.0)`);
            break;
        }
        break;
      }
      case 'FlowControlStmt':
        lines.push(`${indent}${stmt.mode === 'BREAK' ? 'break' : 'continue'}`);
        break;
      case 'MathChangeStmt':
        lines.push(`${indent}${pyVar(stmt.varName)} += ${emitExpr(stmt.delta)}`);
        break;
      case 'TextAppendStmt':
        lines.push(`${indent}${pyVar(stmt.varName)} += str(${emitExpr(stmt.text)})`);
        break;
      case 'DriveActionStmt': {
        const sign = stmt.direction === 'BACKWARD' ? '-' : '';
        const spd = emitExpr(stmt.speed);
        if (stmt.distance) {
          lines.push(`${indent}drive_distance(${sign}${spd}, ${emitExpr(stmt.distance)})`);
        } else {
          lines.push(`${indent}drive_speed(${sign}${spd})`);
        }
        break;
      }
      case 'CurveActionStmt': {
        const sign = stmt.direction === 'BACKWARD' ? '-' : '';
        lines.push(
          `${indent}curve_drive(${sign}${emitExpr(stmt.speedLeft)}, ${sign}${emitExpr(stmt.speedRight)}${stmt.distance ? `, ${emitExpr(stmt.distance)}` : ''})`,
        );
        break;
      }
      case 'TurnActionStmt': {
        const dir = stmt.direction === 'LEFT' ? '-' : '';
        lines.push(
          `${indent}turn_${stmt.angle ? 'angle' : 'speed'}(${dir}${emitExpr(stmt.speed)}${stmt.angle ? `, ${emitExpr(stmt.angle)}` : ''})`,
        );
        break;
      }
      case 'StopDriveStmt':
        lines.push(`${indent}stop_drive()`);
        break;
      case 'MotorOnActionStmt':
        if (calliope) calliopeMotorOn(stmt.port, emitExpr(stmt.speed), indent, stmt.isServo);
        else lines.push(`${indent}motor_on(${pyString(stmt.port, '"')}, ${emitExpr(stmt.speed)})`);
        break;
      case 'MotorStopActionStmt': {
        const motor = calliope ? callibotPart(config, stmt.port, 'motor') : undefined;
        if (motor) {
          lines.push(`${indent}callibot.stop_motor(${CALLIBOT_IDS[motor]})`);
        } else if (calliope) {
          // Braking leaves the motor driver turning backwards at no speed.
          const speed = stmt.mode === 'NONFLOAT' ? '-0.01' : '0';
          lines.push(
            `${indent}${useHelper('_setMotor')}("${boardMotorPort(stmt.port)}", ${speed})`,
          );
        } else {
          lines.push(`${indent}motor_stop(${pyString(stmt.port, '"')})`);
        }
        break;
      }
      case 'DisplayTextActionStmt':
        switch (runtime) {
          case 'micropython-mbed': {
            const fn = stmt.mode === 'CHARACTER' ? 'show' : 'scroll';
            lines.push(`${indent}display.${fn}(str(${emitExpr(stmt.text)}))`);
            break;
          }
          case 'mbot2':
            lines.push(`${indent}cyberpi.console.println(str(${emitExpr(stmt.text)}))`);
            break;
          default:
            lines.push(`${indent}print(${emitExpr(stmt.text)})`);
            break;
        }
        break;
      case 'DisplayImageActionStmt':
        lines.push(`${indent}display.show(${emitExpr(stmt.image)})`);
        break;
      case 'ClearDisplayActionStmt':
        lines.push(`${indent}display.clear()`);
        break;
      case 'DisplaySetPixelActionStmt':
        lines.push(
          `${indent}${useHelper('_setPixel')}(${emitExpr(stmt.x)}, ${emitExpr(stmt.y)}, ${emitExpr(stmt.brightness)})`,
        );
        break;
      case 'LedOnActionStmt': {
        const rgbLed = calliope ? callibotPart(config, stmt.port, 'rgbled') : undefined;
        const led = calliope ? callibotPart(config, stmt.port, 'led') : undefined;
        const color = stmt.color ? emitExpr(stmt.color) : '255';
        if (rgbLed) {
          lines.push(`${indent}callibot.set_rgb_led(${CALLIBOT_IDS[rgbLed]}, ${color})`);
        } else if (led) {
          lines.push(`${indent}callibot.set_red_led_on(${CALLIBOT_IDS[led]})`);
        } else {
          lines.push(`${indent}led_on(${pyString(stmt.port, '"')}, ${color})`);
        }
        break;
      }
      case 'LedOffActionStmt': {
        const rgbLed = calliope ? callibotPart(config, stmt.port, 'rgbled') : undefined;
        const led = calliope ? callibotPart(config, stmt.port, 'led') : undefined;
        if (rgbLed) {
          lines.push(`${indent}callibot.set_rgb_led(${CALLIBOT_IDS[rgbLed]}, (0, 0, 0))`);
        } else if (led) {
          lines.push(`${indent}callibot.set_red_led_off(${CALLIBOT_IDS[led]})`);
        } else {
          lines.push(`${indent}led_off(${pyString(stmt.port, '"')})`);
        }
        break;
      }
      case 'ToneActionStmt':
        emitTone(emitExpr(stmt.frequency), emitExpr(stmt.duration), indent);
        break;
      case 'PlayNoteActionStmt':
        if (runtime === 'edison') {
          // Half the dividend, since the one of low notes is too large for the Edison.
          emitEdisonTone(`4000000/${Math.trunc(stmt.frequency)}`, String(stmt.duration), indent);
        } else if (mbed) {
          lines.push(
            `${indent}music.pitch(${Math.round(stmt.frequency)}, ${stmt.duration}${musicPin})`,
          );
        } else {
          emitTone(String(Math.round(stmt.frequency)), String(stmt.duration), indent);
        }
        break;
      case 'SerialWriteActionStmt':
        lines.push(`${indent}print(${emitExpr(stmt.value)})`);
        break;
      case 'MethodCallVoidStmt':
        lines.push(`${indent}${methodCall(stmt.name, stmt.args)}`);
        break;
      case 'MethodReturnStmt':
        if (stmt.condition) {
          lines.push(`${indent}if ${emitExpr(stmt.condition)}:`);
          lines.push(
            `${indent}    return${stmt.returnValue ? ` ${emitExpr(stmt.returnValue)}` : ''}`,
          );
        } else {
          lines.push(`${indent}return${stmt.returnValue ? ` ${emitExpr(stmt.returnValue)}` : ''}`);
        }
        break;
      case 'NnStepStmt':
        lines.push(`${indent}____nnStep()`);
        break;
      case 'NnSetInputNeuronStmt':
        lines.push(`${indent}____${safeIdentifier(stmt.neuronName)} = ${emitExpr(stmt.value)}`);
        break;
      case 'NnSetWeightStmt':
        lines.push(
          `${indent}____w_${safeIdentifier(stmt.fromNeuron)}_${safeIdentifier(stmt.toNeuron)} = ${emitExpr(stmt.value)}`,
        );
        break;
      case 'NnSetBiasStmt':
        lines.push(`${indent}____b_${safeIdentifier(stmt.neuronName)} = ${emitExpr(stmt.value)}`);
        break;
      case 'ListSetIndexStmt': {
        const list = emitExpr(stmt.list);
        const value = stmt.value ? emitExpr(stmt.value) : 'None';
        const ix = listIndex(stmt.position, stmt.index ? emitExpr(stmt.index) : '0');
        if (stmt.op === 'SET') {
          lines.push(`${indent}${list}[${ix}] = ${value}`);
        } else if (stmt.op === 'REMOVE') {
          lines.push(`${indent}${list}.pop(${ix})`);
        } else if (stmt.position === 'LAST') {
          lines.push(`${indent}${list}.append(${value})`);
        } else {
          lines.push(`${indent}${list}.insert(${ix}, ${value})`);
        }
        break;
      }
      case 'CustomExtensionStmt':
        lines.push(
          `${indent}${stmt.codeTemplate?.python ? fillTemplate(stmt.codeTemplate.python, stmt.args, emitExpr, 'python') : `${safeExtensionSymbol(stmt.symbol)}()`}`,
        );
        break;
      // Reported by validation, see `PYTHON_UNSUPPORTED_KINDS`.
      case 'UnknownStmt':
      case 'DisplaySetBrightnessActionStmt':
      case 'IrSendStmt':
      case 'RememberStmt':
      case 'RelayActionStmt':
        break;
      default:
        emitRobotStmt(stmt, indent);
        break;
    }
  }

  /** Statements only some robots support ({@link pythonSupports}); others get no code. */
  function emitRobotStmt(stmt: RobotSpecificStmt, indent: string): void {
    if (!pythonSupports(stmt, codegen)) return;
    const add = (line: string) => lines.push(`${indent}${line}`);
    switch (stmt.kind) {
      case 'SensorResetStmt': {
        const port = stmt.port;
        if (stmt.sensorType === 'TIMER') {
          const timerPort = safeTimerPort(port);
          switch (runtime) {
            case 'micropython-mbed':
              add('timer1 = running_time()');
              break;
            case 'mbot2':
              add(`_timer${timerPort} = cyberpi.timer.get()`);
              break;
            case 'ev3dev':
              add(`hal.resetTimer(${timerPort})`);
              break;
            default:
              add(`_timer${timerPort} = time.time()`);
              break;
          }
        } else if (stmt.sensorType === 'ENCODER') {
          const motorPort = componentConnection(port, 'PORT') ?? port;
          switch (runtime) {
            case 'mbot2':
              add(`mbot2.EM_reset_angle(${pyString(motorPort, '"')})`);
              break;
            case 'ev3dev':
              add(`hal.resetMotorTacho(${pyString(port)})`);
              break;
            default:
              add(`TXT_M_${safePinToken(motorPort, 'M1')}_motor_step_counter.reset()`);
              break;
          }
        } else if (stmt.sensorType === 'GYRO') {
          switch (runtime) {
            case 'mbot2':
              add(`cyberpi.reset_rotation(${pyString((stmt.slot ?? 'all').toLowerCase(), '"')})`);
              break;
            default:
              add(`hal.resetGyroSensor(${pyString(port)})`);
              break;
          }
        } else {
          const odometry: Record<string, string> = {
            X: '(RV, 0, RV.readFloatVector(1)[1], RV.readFloatVector(1)[2])',
            Y: '(RV, RV.readFloatVector(1)[0], 0, RV.readFloatVector(1)[2])',
            THETA: '(RV, RV.readFloatVector(1)[0], RV.readFloatVector(1)[1], 0)',
          };
          add(`${useHelper('resetOdometry')}${odometry[stmt.slot ?? ''] ?? '(RV, 0, 0, 0)'}`);
        }
        break;
      }
      case 'PlayFileActionStmt': {
        const file = stmt.fileName;
        switch (runtime) {
          case 'micropython-mbed': {
            const name = mbedSound(file) ?? file;
            if (MelodySchema.safeParse(name).success) add(`music.play(music.${name}${musicPin})`);
            else add(`audio.play(Sound.${name})`);
            break;
          }
          case 'ev3dev':
            add(`hal.playFile(${file})`);
            break;
          case 'txt4':
            add(`TXT_M.get_loudspeaker().play("${file}.wav", False)`);
            add('while TXT_M.get_loudspeaker().is_playing():');
            add('    pass');
            break;
          default: {
            const tuneName = NumberedSoundSchema.safeParse(file).data;
            if (!tuneName) break;
            const [length, tune] = EDISON_TUNES[tuneName];
            const variable = `___soundfile${Number(file) + 1}`;
            add(`${variable} = Ed.TuneString(${length}, "${tune}")`);
            add(`Ed.PlayTune(${variable})`);
            add('while (Ed.ReadMusicEnd() == Ed.MUSIC_NOT_FINISHED):');
            add('    pass');
            add('Ed.ReadClapSensor()');
            break;
          }
        }
        break;
      }
      case 'SetVolumeActionStmt': {
        const volume = emitExpr(stmt.volume);
        if (runtime === 'mbot2') add(`cyberpi.audio.set_vol(${volume})`);
        else if (runtime === 'ev3dev') add(`hal.setVolume(${volume})`);
        else add(`set_volume(int(2.55 * ${volume}))`);
        break;
      }
      case 'SpeakerSwitchActionStmt':
        add(stmt.on ? 'speaker.on()' : 'speaker.off()');
        break;
      // Generated by `ev3devStatement`, the only runtime that supports it.
      case 'MotorSetPowerActionStmt':
        break;
      case 'SetLanguageActionStmt':
        add(`hal.setLanguage("${SPEECH_VOICES[stmt.language]}")`);
        break;
      case 'BluetoothSendStmt':
        add(`hal.sendMessage(${emitExpr(stmt.connection)}, ${pythonText(stmt.message)})`);
        break;
      case 'RadioSendStmt':
        add(`radio.config(power=${stmt.power})`);
        add(`radio.send(str(${emitExpr(stmt.message)}))`);
        break;
      case 'RadioSetChannelStmt':
        add(`radio.config(group=${emitExpr(stmt.channel)})`);
        break;
      case 'ShowPictureActionStmt':
        add(
          `hal.drawPicture(predefinedImages['${stmt.picture}'], ${emitExpr(stmt.x)}, ${emitExpr(stmt.y)})`,
        );
        break;
      case 'SayTextActionStmt': {
        const voice =
          stmt.speed && stmt.pitch ? `,${emitExpr(stmt.speed)},${emitExpr(stmt.pitch)}` : '';
        add(`hal.sayText(${pythonText(stmt.text)}${voice})`);
        break;
      }
      case 'StatusLightActionStmt':
        if (stmt.mode === 'OFF') add('hal.ledOff()');
        else if (stmt.mode === 'RESET') add('hal.resetLED()');
        else
          add(
            `hal.ledOn(${pyString((stmt.color ?? 'GREEN').toLowerCase())}, ${pyString(stmt.mode.toLowerCase())})`,
          );
        break;
      case 'PinWriteActionStmt': {
        const value = emitExpr(stmt.value);
        const pin = componentConnection(stmt.pin, 'PORT') ?? stmt.pin;
        const write = `write_${stmt.mode === 'DIGITAL' ? 'digital' : 'analog'}(${value})`;
        if (runtime === 'robotino') {
          const input = componentConnection(stmt.pin, 'PORT') ?? `DI${stmt.pin}`;
          add(`${useHelper('setDigitalPin')}(${safePinToken(input.substring(2))}, ${value})`);
        } else {
          add(`${mbedPin(pin)}.${write}`);
        }
        break;
      }
      case 'MotorPairOnActionStmt': {
        const [motorA, motorB] = [
          callibotPart(config, stmt.portA, 'motor'),
          callibotPart(config, stmt.portB, 'motor'),
        ];
        const [speedA, speedB] = [emitExpr(stmt.speedA), emitExpr(stmt.speedB)];
        const [boardA, boardB] = [boardMotorPort(stmt.portA), boardMotorPort(stmt.portB)];
        if (motorA && motorB && motorA !== motorB) {
          const [left, right] = motorA === 'MOTOR_L' ? [speedA, speedB] : [speedB, speedA];
          add(`callibot.set_speed(${left}, ${right})`);
        } else if (!motorA && !motorB && boardA !== boardB) {
          const [a, b] = boardA === 'A' ? [speedA, speedB] : [speedB, speedA];
          add(`${useHelper('_setBothMotors')}(${a}, ${b})`);
        } else {
          calliopeMotorOn(stmt.portA, speedA, indent);
          calliopeMotorOn(stmt.portB, speedB, indent);
        }
        break;
      }
      // The Motion Kit's motors are servos that turn on: forwards is 0° on the right, 180° on the left.
      case 'MotionKitActionStmt': {
        const turns = [
          ['C16', stmt.right, 0],
          ['C17', stmt.left, 180],
        ] as const;
        for (const [pin, direction, forwards] of turns) {
          if (!direction) continue;
          const angle = direction === 'FOREWARD' ? forwards : 180 - forwards;
          add(
            direction === 'OFF'
              ? `${mbedPin(pin)}.write_analog(0)`
              : `${mbedPin(pin)}.write_analog(${useHelper('_servoAngle')}(${angle}))`,
          );
        }
        break;
      }
      case 'SwitchLedMatrixActionStmt':
        add(stmt.on ? 'display.on()' : 'display.off()');
        break;
      case 'FourDigitDisplayShowActionStmt':
        add(
          `_fdd.show(str(int(${emitExpr(stmt.value)})), ${emitExpr(stmt.position)}, ${emitExpr(stmt.colon)})`,
        );
        break;
      case 'FourDigitDisplayClearActionStmt':
        add('_fdd.clear()');
        break;
      case 'LedBarSetActionStmt':
        add(`${useHelper('_setLedBar')}(${emitExpr(stmt.led)}, ${emitExpr(stmt.brightness)})`);
        break;
      case 'MotorPairStopActionStmt': {
        const motors = Object.values(config.components).filter((c) => isOfType(c, ['MOTOR']));
        for (const port of ['A', 'B']) {
          if (motors.some((c) => c.connections.PORT === port)) {
            add(`${useHelper('_setMotor')}("${port}", 0)`);
          }
        }
        if (motors.some((c) => callibotPart(config, c.name, 'motor'))) add('callibot.stop()');
        break;
      }
      case 'OmniDriveActionStmt': {
        const x = emitExpr(stmt.xSpeed);
        const y = emitExpr(stmt.ySpeed);
        if (stmt.distance) {
          add(`${useHelper('driveForDistance')}(RV, ${x}, ${y}, ${emitExpr(stmt.distance)})`);
        } else {
          add(
            `${useHelper('setSpeedOmnidrivePercent')}(${x}, ${y}, ${stmt.thetaSpeed ? emitExpr(stmt.thetaSpeed) : '0'})`,
          );
        }
        break;
      }
      default:
        stmt satisfies UnsupportedNode<NepoStmt, typeof PYTHON_UNSUPPORTED_KINDS>;
        break;
    }
  }

  if (radio) lines.push('radio.on()', '');
  // The Motion Kit's servos need pulses every 20 ms.
  if (addons.has('motionKit')) {
    lines.push(...['C16', 'C17'].map((pin) => `${mbedPin(pin)}.set_analog_period(20)`), '');
  }
  if (radio && usesRadioRssi(program)) lines.push('_rssi = 0', '');

  // Emit global variables
  for (const gv of program.globalVariables) {
    lines.push(`${pyVar(gv.name)} = ${gv.value ? emitExpr(gv.value) : '0'}`);
  }
  if (program.globalVariables.length > 0) {
    lines.push('');
  }

  // Emit user methods
  const methodGlobals = [...program.globalVariables.map((v) => pyVar(v.name)), ...nnGlobals];
  for (const m of program.methods) {
    lines.push(`${def} ${pyMethod(m.name)}(${m.parameters.map((p) => pyVar(p.name)).join(', ')}):`);
    if (methodGlobals.length > 0) {
      lines.push(`    global ${methodGlobals.join(', ')}`);
    }
    emitStmts(m.statements, '    ');
    if (m.returnExpr) {
      lines.push(`    return ${emitExpr(m.returnExpr)}`);
    }
    lines.push('');
  }

  // Emit main statements; on the EV3 and Pybricks hubs in a function, which `main` may guard.
  if (ev3dev || pybricks || spike || ev3Pybricks || moveHub) {
    lines.push(ev3dev ? 'def _run():' : `${def} run():`);
    if (methodGlobals.length > 0) lines.push(`    global ${methodGlobals.join(', ')}`);
    emitStmts(program.mainStatements, '    ');
    lines.push(
      '',
      ...(ev3dev
        ? EV3DEV_MAIN
        : pybricks
          ? PYBRICKS_MAIN
          : ev3Pybricks
            ? PYBRICKS_EV3_MAIN
            : moveHub
              ? MOVE_HUB_MAIN
              : (spike?.mainLines() ?? [])),
    );
  } else if (callibot) {
    // The Calli:bot's motors keep running after the program unless they are stopped.
    lines.push('try:');
    emitStmts(program.mainStatements, '    ');
    lines.push('finally:', '    callibot.stop()');
  } else {
    for (const stmt of program.mainStatements) {
      emitStmt(stmt, '');
    }
  }

  const helpers = Object.keys(PYTHON_HELPERS).filter((name) => usedHelpers.has(name));
  lines.splice(
    helperInsertAt,
    0,
    ...(pybricks?.helperCode() ?? []),
    ...(ev3Pybricks?.helperCode() ?? []),
    ...(moveHub?.helperCode() ?? []),
    ...(spike ? spikeHelpers(spike) : []),
    ...helpers.flatMap((name) => [sizedMatrixCode(PYTHON_HELPERS[name].code, matrix), '']),
  );

  if (spike) lines.unshift(...spike.importLines(), ...(lines[0] === '' ? [] : ['']));
  if (moveHub) lines.unshift(...moveHub.importLines(/\bwait\(/.test(lines.join('\n'))), '');

  return lines.join('\n') + '\n';
}

/** The helpers of a SPIKE program, and its timers, whose class is one of them. */
function spikeHelpers(spike: SpikeHardware): string[] {
  const timers = spike.timerLines();
  return [...spike.helperCode(), ...timers, ...(timers.length > 0 ? [''] : [])];
}
