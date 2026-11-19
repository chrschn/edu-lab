import type {
  CodegenProfile,
  CodegenRuntime,
  ConfigurationModel,
  ConnectionKey,
} from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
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
import { neuralNetworkSum, neuralNetworkUnits } from './neural_network.js';
import { PYTHON_BINARY_OPS } from './operators.js';
import {
  EDISON_TUNES,
  MBED_MELODIES,
  pythonButtonPressed,
  pythonSupports,
  PYTHON_HELPERS,
} from './python_robots.js';
import type { UnsupportedNode } from './unsupported.js';
import { UNKNOWN_KINDS } from './unsupported.js';
import type { CodegenOptions } from './codegen_options.js';
import { usesSpeech } from './speech.js';
import { SPEECH_VOICES, speechVoiceOfLocale } from '../../ast/speech_language.js';

/** Node kinds the Python generator does not support; see also {@link pythonSupports}. */
export const PYTHON_UNSUPPORTED_KINDS = [
  ...UNKNOWN_KINDS,
] as const satisfies readonly NepoNodeKind[];

/** Statements whose support depends on the robot ({@link pythonSupports}). */
type RobotSpecificStmt = Extract<
  NepoStmt,
  {
    kind:
      | 'SensorResetStmt'
      | 'PlayFileActionStmt'
      | 'SetVolumeActionStmt'
      | 'SayTextActionStmt'
      | 'SetLanguageActionStmt'
      | 'ShowPictureActionStmt'
      | 'BluetoothSendStmt'
      | 'MotorSetPowerActionStmt'
      | 'StatusLightActionStmt'
      | 'PinWriteActionStmt'
      | 'OmniDriveActionStmt';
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
  return `___${name}`;
}

/** A user function in Python, prefixed like {@link pyVar} but apart from variables. */
function pyMethod(name: string): string {
  return `____${name}`;
}

/** Generates Python source code (MicroPython, Pybricks, EdPy, and others) for the robot. */
export function generatePythonSource(
  program: NepoProgram,
  config: ConfigurationModel,
  codegen: CodegenProfile,
  { locale }: CodegenOptions = {},
): string {
  const runtime = codegen.runtime;
  const lines: string[] = [];
  // The motors and sensors of the EV3 that the program uses.
  const ev3dev = runtime === 'ev3dev' ? new Ev3devHardware(program, config) : null;
  if (ev3dev && usesSpeech(program)) ev3dev.speakIn(speechVoiceOfLocale(locale));

  // Platform-specific imports & hardware initialization preamble
  switch (runtime) {
    case 'pybricks':
      lines.push('from pybricks.hubs import PrimeHub');
      lines.push(
        'from pybricks.pupdevices import Motor, ColorSensor, UltrasonicSensor, ForceSensor',
      );
      lines.push('from pybricks.parameters import Button, Color, Direction, Port, Side, Stop');
      lines.push('from pybricks.robotics import DriveBase');
      lines.push('from pybricks.tools import wait, StopWatch');
      lines.push('import umath as math');
      lines.push('');
      lines.push('hub = PrimeHub()');
      lines.push('stopwatch = StopWatch()');
      for (const comp of Object.values(config.components)) {
        const port = comp.connections.PORT || comp.name;
        if (!/^[A-F]$/.test(port)) continue;
        if (isOfType(comp, ['MOTOR'])) {
          lines.push(`motor_${port} = Motor(Port.${port})`);
        } else if (isOfType(comp, ['ULTRASONIC'])) {
          lines.push(`ultrasonic_${port} = UltrasonicSensor(Port.${port})`);
        } else if (isOfType(comp, ['COLOR'])) {
          lines.push(`color_${port} = ColorSensor(Port.${port})`);
        } else if (isOfType(comp, ['TOUCH'])) {
          lines.push(`touch_${port} = ForceSensor(Port.${port})`);
        }
      }
      break;
    case 'micropython-mbed':
      lines.push(`from ${codegen.boardModule ?? 'microbit'} import *`);
      lines.push('import math');
      lines.push('import random');
      lines.push('import music');
      break;
    case 'ev3dev':
      lines.push(...EV3DEV_IMPORTS, '', ...(ev3dev?.configurationLines() ?? []));
      break;
    case 'edison':
      lines.push('import Ed');
      lines.push('Ed.EdisonVersion = Ed.V2');
      lines.push('Ed.DistanceUnits = Ed.CM');
      lines.push('Ed.Tempo = Ed.TEMPO_MEDIUM');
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
  const nn = program.neuralNetwork;
  const nnGlobals: string[] = [];
  if (nn && nn.inputs.length > 0 && nn.outputs.length > 0) {
    const { neurons, units } = neuralNetworkUnits(nn);
    for (const neuron of neurons) {
      lines.push(`____${neuron} = 0`);
      nnGlobals.push(`____${neuron}`);
    }
    const steps: string[] = [];
    for (const unit of units) {
      const target = `____${unit.neuron}`;
      lines.push(`____b_${unit.neuron} = ${unit.bias}`);
      nnGlobals.push(`____b_${unit.neuron}`);
      for (const input of unit.inputs) {
        lines.push(`____w_${input.neuron}_${unit.neuron} = ${input.weight}`);
        nnGlobals.push(`____w_${input.neuron}_${unit.neuron}`);
      }
      steps.push(`    ${target} = ${neuralNetworkSum(unit)}`);
      const activation: Record<string, string> = {
        relu: `max(0, ${target})`,
        tanh: `math.tanh(${target})`,
        sigmoid: `1 / (1 + math.exp(-${target}))`,
        bool: `0 if ${target} < 1 else 1`,
      };
      if (activation[nn.activationKey])
        steps.push(`    ${target} = ${activation[nn.activationKey]}`);
    }
    lines.push('');
    lines.push('def ____nnStep():');
    lines.push(`    global ${units.map((u) => `____${u.neuron}`).join(', ')}`);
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
    (config.components[name] ?? Object.values(config.components).find((c) => c.name === name))
      ?.connections[key];

  /** A text argument: constants as they are, everything else converted with `str`. */
  function pythonText(expr: NepoExpr): string {
    return expr.kind === 'StringConst' ? emitExpr(expr) : `str(${emitExpr(expr)})`;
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
        return ev3dev ? ev3devColour(expr.hexValue) : JSON.stringify(expr.hexValue);
      case 'RgbColorExpr':
        return `(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)})`;
      case 'ImageConst':
        if (expr.predefinedName) {
          return `Image.${expr.predefinedName}`;
        }
        return `Image("${expr.grid.map((row) => row.join('')).join(':')}")`;
      case 'NullConst':
        return 'None';
      case 'UnknownExpr':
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
      case 'BinaryExpr':
        return `(${emitExpr(expr.left)} ${PYTHON_BINARY_OPS[expr.op]} ${emitExpr(expr.right)})`;
      case 'UnaryExpr':
        return expr.op === 'NOT' ? `(not ${emitExpr(expr.expr)})` : `(-${emitExpr(expr.expr)})`;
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
            return `math.log10(${a})`;
          case 'ROUND':
            return `round(${a})`;
          case 'ROUNDUP':
            return `math.ceil(${a})`;
          case 'ROUNDDOWN':
            return `math.floor(${a})`;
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
      case 'MathRandomIntExpr':
        return `random.randint(int(${emitExpr(expr.from)}), int(${emitExpr(expr.to)}))`;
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
      case 'ListIndexOfExpr':
        return `${emitExpr(expr.list)}.index(${emitExpr(expr.item)})`;
      case 'MethodCallExpr':
        return `${pyMethod(expr.name)}(${expr.args.map(emitExpr).join(', ')})`;
      case 'SensorExpr': {
        if (expr.sensorType === 'KEYS') {
          return pythonButtonPressed(runtime, expr.port, config) ?? 'False';
        }
        const ev3devRead = ev3dev ? ev3devSensor(expr, ev3dev) : undefined;
        if (ev3devRead) return ev3devRead;
        switch (runtime) {
          case 'pybricks':
            if (expr.sensorType === 'ULTRASONIC')
              return `(ultrasonic_${expr.port}.distance() / 10)`;
            if (expr.sensorType === 'COLOR') return `color_${expr.port}.color()`;
            if (expr.sensorType === 'TOUCH') return `touch_${expr.port}.pressed()`;
            if (expr.sensorType === 'GYRO') return `hub.imu.heading()`;
            if (expr.sensorType === 'TIMER') return `stopwatch.time()`;
            break;
          case 'micropython-mbed':
            if (expr.sensorType === 'TEMPERATURE') return 'temperature()';
            if (expr.sensorType === 'LIGHT') return 'display.read_light_level()';
            if (expr.sensorType === 'COMPASS') return 'compass.heading()';
            break;
        }
        return `get_sample("${expr.sensorType}", "${expr.mode}", "${expr.port}")`;
      }
      case 'PinReadExpr':
        return `pin${expr.pin}.read_${expr.mode === 'ANALOG' ? 'analog' : 'digital'}()`;
      case 'NnGetOutputNeuronExpr':
        return `____${expr.neuronName}`;
      case 'NnGetWeightExpr':
        return `____w_${expr.fromNeuron}_${expr.toNeuron}`;
      case 'NnGetBiasExpr':
        return `____b_${expr.neuronName}`;
      // Only some robots read these (see `pythonSupports`); validation reports the others.
      case 'MotorGetPowerExpr':
        return ev3dev ? ev3devMotorPower(expr, ev3dev) : '0';
      case 'GetVolumeExpr':
        return runtime === 'mbot2' ? 'cyberpi.audio.get_vol()' : 'hal.getVolume()';
      case 'BluetoothConnectExpr':
        return `hal.establishConnectionTo(${pythonText(expr.address)})`;
      case 'BluetoothWaitForConnectionExpr':
        return 'hal.waitForConnection()';
      case 'BluetoothReceiveExpr':
        return `hal.readMessage(${emitExpr(expr.connection)})`;
      case 'BluetoothCheckConnectExpr':
        return `${useHelper('_isConnected')}(${emitExpr(expr.connection)})`;
      case 'CustomExtensionExpr':
        return expr.codeTemplate?.python
          ? fillTemplate(expr.codeTemplate.python, expr.args, emitExpr)
          : `${expr.symbol}()`;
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
    const ev3devCode = ev3dev ? ev3devStatement(stmt, ev3dev, emitExpr) : undefined;
    if (ev3devCode !== undefined) {
      // `null`: no code, e.g. for a drive statement on a robot without a drive.
      if (ev3devCode !== null) lines.push(`${indent}${ev3devCode}`);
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
          ev3dev: 'hal.waitFor(15)',
        };
        lines.push(`${indent}    ${pause[runtime] ?? 'sleep(10)'}`);
        break;
      }
      case 'WaitTimeStmt': {
        const ms = emitExpr(stmt.durationMs);
        switch (runtime) {
          case 'pybricks':
            lines.push(`${indent}wait(${ms})`);
            break;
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
        if (runtime === 'pybricks') {
          if (stmt.durationValue) {
            lines.push(
              `${indent}motor_${stmt.port}.run_angle(${emitExpr(stmt.speed)} * 10, ${emitExpr(stmt.durationValue)})`,
            );
          } else {
            lines.push(`${indent}motor_${stmt.port}.dc(${emitExpr(stmt.speed)})`);
          }
        } else {
          lines.push(`${indent}motor_on("${stmt.port}", ${emitExpr(stmt.speed)})`);
        }
        break;
      case 'MotorStopActionStmt':
        if (runtime === 'pybricks') {
          lines.push(`${indent}motor_${stmt.port}.stop()`);
        } else {
          lines.push(`${indent}motor_stop("${stmt.port}")`);
        }
        break;
      case 'DisplayTextActionStmt':
        switch (runtime) {
          case 'micropython-mbed': {
            const fn = stmt.mode === 'CHARACTER' ? 'show' : 'scroll';
            lines.push(`${indent}display.${fn}(str(${emitExpr(stmt.text)}))`);
            break;
          }
          case 'pybricks':
            lines.push(`${indent}hub.display.text(str(${emitExpr(stmt.text)}))`);
            break;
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
        if (runtime === 'pybricks') {
          lines.push(`${indent}hub.display.off()`);
        } else {
          lines.push(`${indent}display.clear()`);
        }
        break;
      case 'LedOnActionStmt':
        lines.push(`${indent}led_on("${stmt.port}", ${stmt.color ? emitExpr(stmt.color) : '255'})`);
        break;
      case 'LedOffActionStmt':
        lines.push(`${indent}led_off("${stmt.port}")`);
        break;
      case 'ToneActionStmt':
        if (runtime === 'pybricks') {
          lines.push(
            `${indent}hub.speaker.beep(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)})`,
          );
        } else {
          lines.push(
            `${indent}music.pitch(int(${emitExpr(stmt.frequency)}), int(${emitExpr(stmt.duration)}))`,
          );
        }
        break;
      case 'PlayNoteActionStmt':
        if (runtime === 'pybricks') {
          lines.push(`${indent}hub.speaker.beep(${stmt.frequency}, ${stmt.duration})`);
        } else {
          lines.push(`${indent}music.pitch(${Math.round(stmt.frequency)}, ${stmt.duration})`);
        }
        break;
      case 'SerialWriteActionStmt':
        lines.push(`${indent}print(${emitExpr(stmt.value)})`);
        break;
      case 'MethodCallVoidStmt':
        lines.push(`${indent}${pyMethod(stmt.name)}(${stmt.args.map(emitExpr).join(', ')})`);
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
        lines.push(`${indent}____${stmt.neuronName} = ${emitExpr(stmt.value)}`);
        break;
      case 'NnSetWeightStmt':
        lines.push(`${indent}____w_${stmt.fromNeuron}_${stmt.toNeuron} = ${emitExpr(stmt.value)}`);
        break;
      case 'NnSetBiasStmt':
        lines.push(`${indent}____b_${stmt.neuronName} = ${emitExpr(stmt.value)}`);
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
          `${indent}${stmt.codeTemplate?.python ? fillTemplate(stmt.codeTemplate.python, stmt.args, emitExpr) : `${stmt.symbol}()`}`,
        );
        break;
      case 'UnknownStmt':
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
          switch (runtime) {
            case 'micropython-mbed':
              add('timer1 = running_time()');
              break;
            case 'spike':
              add('timer.reset()');
              break;
            case 'pybricks':
              add('stopwatch.reset()');
              break;
            case 'mbot2':
              add(`_timer${port} = cyberpi.timer.get()`);
              break;
            case 'ev3dev':
              add(`hal.resetTimer(${port})`);
              break;
            default:
              add(`_timer${port} = time.time()`);
              break;
          }
        } else if (stmt.sensorType === 'ENCODER') {
          const motorPort = componentConnection(port, 'PORT') ?? port;
          switch (runtime) {
            case 'pybricks':
              add(`motor_${motorPort}.reset_angle(0)`);
              break;
            case 'spike':
              add(`motor${motorPort}.set_degrees_counted(0)`);
              break;
            case 'mbot2':
              add(`mbot2.EM_reset_angle("${componentConnection(port, 'PORT') ?? port}")`);
              break;
            case 'ev3dev':
              add(`hal.resetMotorTacho('${port}')`);
              break;
            default:
              add(`TXT_M_${motorPort}_motor_step_counter.reset()`);
              break;
          }
        } else if (stmt.sensorType === 'GYRO') {
          switch (runtime) {
            case 'pybricks':
              add('hub.imu.reset_heading(0)');
              break;
            case 'spike':
              add('hub.motion_sensor.reset_yaw_angle()');
              break;
            case 'mbot2':
              add(`cyberpi.reset_rotation("${(stmt.slot ?? 'all').toLowerCase()}")`);
              break;
            default:
              add(`hal.resetGyroSensor('${port}')`);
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
            const name = file.toUpperCase();
            const pin = codegen.musicPin ? `, ${codegen.musicPin}` : '';
            if (!MBED_MELODIES.includes(name)) add(`audio.play(Sound.${name})`);
            else add(`music.play(music.${name}${pin})`);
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
            const [length, tune] = EDISON_TUNES[file];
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
      // Generated by `ev3devStatement`, the only runtime that supports it.
      case 'MotorSetPowerActionStmt':
        break;
      case 'SetLanguageActionStmt':
        add(`hal.setLanguage("${SPEECH_VOICES[stmt.language]}")`);
        break;
      case 'BluetoothSendStmt':
        add(`hal.sendMessage(${emitExpr(stmt.connection)}, ${pythonText(stmt.message)})`);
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
            `hal.ledOn('${(stmt.color ?? 'GREEN').toLowerCase()}', '${stmt.mode.toLowerCase()}')`,
          );
        break;
      case 'PinWriteActionStmt': {
        const value = emitExpr(stmt.value);
        const pin = componentConnection(stmt.pin, 'PORT') ?? stmt.pin;
        const write = `write_${stmt.mode === 'DIGITAL' ? 'digital' : 'analog'}(${value})`;
        if (runtime === 'robotino') {
          const input = componentConnection(stmt.pin, 'PORT') ?? `DI${stmt.pin}`;
          add(`${useHelper('setDigitalPin')}(${input.substring(2)}, ${value})`);
        } else {
          // Pins are named by their number, as in `P1` or `1`, unless the robot names them.
          add(`${codegen.pinNames?.[pin] ?? `pin${pin.replace(/\D+/g, '')}`}.${write}`);
        }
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
    lines.push(`def ${pyMethod(m.name)}(${m.parameters.map((p) => pyVar(p.name)).join(', ')}):`);
    if (methodGlobals.length > 0) {
      lines.push(`    global ${methodGlobals.join(', ')}`);
    }
    emitStmts(m.statements, '    ');
    if (m.returnExpr) {
      lines.push(`    return ${emitExpr(m.returnExpr)}`);
    }
    lines.push('');
  }

  // Emit main statements; on the EV3 in `_run()`, which `_main()` calls and guards.
  if (ev3dev) {
    lines.push('def _run():');
    if (methodGlobals.length > 0) lines.push(`    global ${methodGlobals.join(', ')}`);
    emitStmts(program.mainStatements, '    ');
    lines.push('', ...EV3DEV_MAIN);
  } else {
    for (const stmt of program.mainStatements) {
      emitStmt(stmt, '');
    }
  }

  const helpers = Object.keys(PYTHON_HELPERS).filter((name) => usedHelpers.has(name));
  lines.splice(helperInsertAt, 0, ...helpers.flatMap((name) => [PYTHON_HELPERS[name].code, '']));

  return lines.join('\n') + '\n';
}
