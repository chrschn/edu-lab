import type { ConfigurationModel } from '@edulab/protocol';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import { neuralNetworkLayers } from './neural_network.js';
import {
  CALLIOPE_V3_PINS,
  EDISON_TUNES,
  MBED_MELODIES,
  pythonButtonPressed,
  pythonSupports,
  PYTHON_HELPERS,
} from './python_robots.js';
import type { UnsupportedNode } from './unsupported.js';

/** Node kinds the Python generator does not support; see also {@link pythonSupports}. */
export const PYTHON_UNSUPPORTED_KINDS = [] as const satisfies readonly NepoNodeKind[];

/** Statements whose support depends on the robot ({@link pythonSupports}). */
type RobotSpecificStmt = Extract<
  NepoStmt,
  {
    kind:
      | 'SensorResetStmt'
      | 'PlayFileActionStmt'
      | 'SetVolumeActionStmt'
      | 'SayTextActionStmt'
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

/** Generates Python source code (MicroPython, Pybricks, EdPy, and others) for the robot. */
export function generatePythonSource(program: NepoProgram, config: ConfigurationModel): string {
  const robot = program.robot;
  const lines: string[] = [];

  // Platform-specific imports & hardware initialization preamble
  switch (robot) {
    case 'spikePybricks':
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
        const ct = comp.componentType.toUpperCase();
        if (ct === 'MOTOR' && /^[A-F]$/.test(port)) {
          lines.push(`motor_${port} = Motor(Port.${port})`);
        } else if (ct === 'ULTRASONIC' && /^[A-F]$/.test(port)) {
          lines.push(`ultrasonic_${port} = UltrasonicSensor(Port.${port})`);
        } else if ((ct === 'COLOR' || ct === 'COLOUR') && /^[A-F]$/.test(port)) {
          lines.push(`color_${port} = ColorSensor(Port.${port})`);
        } else if (ct === 'TOUCH' && /^[A-F]$/.test(port)) {
          lines.push(`touch_${port} = ForceSensor(Port.${port})`);
        }
      }
      break;
    case 'calliopev3':
    case 'microbit':
    case 'microbitv2':
    case 'joycar':
      lines.push(robot === 'calliopev3' ? 'from calliopemini import *' : 'from microbit import *');
      lines.push('import math');
      lines.push('import random');
      lines.push('import music');
      break;
    case 'ev3dev':
      lines.push('#!/usr/bin/env python3');
      lines.push('import math');
      lines.push('import time');
      lines.push(
        'from ev3dev2.motor import LargeMotor, MediumMotor, MoveTank, OUTPUT_A, OUTPUT_B, OUTPUT_C, OUTPUT_D',
      );
      lines.push(
        'from ev3dev2.sensor.lego import TouchSensor, ColorSensor, UltrasonicSensor, GyroSensor',
      );
      lines.push('from ev3dev2.sound import Sound');
      lines.push('sound = Sound()');
      break;
    case 'edisonv2':
    case 'edisonv3':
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
    const layers = neuralNetworkLayers(nn);
    for (const neuron of layers.flat()) {
      lines.push(`____${neuron} = 0`);
      nnGlobals.push(`____${neuron}`);
    }
    const steps: string[] = [];
    for (let l = 0; l < layers.length - 1; l++) {
      layers[l + 1].forEach((target, t) => {
        lines.push(`____b_${target} = ${nn.biases[l + 1]?.[t] ?? 0}`);
        nnGlobals.push(`____b_${target}`);
        let sum = `____b_${target}`;
        layers[l].forEach((source, s) => {
          lines.push(`____w_${source}_${target} = ${nn.weights[l]?.[s]?.[t] ?? 0}`);
          nnGlobals.push(`____w_${source}_${target}`);
          sum += ` + ____${source} * ____w_${source}_${target}`;
        });
        steps.push(`    ____${target} = ${sum}`);
        const activation: Record<string, string> = {
          relu: `max(0, ____${target})`,
          tanh: `math.tanh(____${target})`,
          sigmoid: `1 / (1 + math.exp(-____${target}))`,
          bool: `0 if ____${target} < 1 else 1`,
        };
        if (activation[nn.activationKey])
          steps.push(`    ____${target} = ${activation[nn.activationKey]}`);
      });
    }
    lines.push('');
    lines.push('def ____nnStep():');
    lines.push(
      `    global ${layers
        .slice(1)
        .flat()
        .map((n) => `____${n}`)
        .join(', ')}`,
    );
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

  /** Property of a configured component, e.g. its `PORT`. */
  const componentProperty = (name: string, key: string): string | undefined => {
    const comp =
      config.components[name] ?? Object.values(config.components).find((c) => c.name === name);
    const value = comp?.connections[key] ?? comp?.properties[key];
    return value === undefined ? undefined : String(value);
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

  function emitExpr(expr: NepoExpr): string {
    switch (expr.kind) {
      case 'NumConst':
        return String(expr.value);
      case 'BoolConst':
        return expr.value ? 'True' : 'False';
      case 'StringConst':
        return JSON.stringify(expr.value);
      case 'ColorConst':
        return JSON.stringify(expr.hexValue);
      case 'RgbColorExpr':
        return `(${emitExpr(expr.r)}, ${emitExpr(expr.g)}, ${emitExpr(expr.b)})`;
      case 'ImageConst':
        if (expr.predefinedName) {
          return `Image.${expr.predefinedName}`;
        }
        return `Image("${expr.grid.map((row) => row.join('')).join(':')}")`;
      case 'NullConst':
        return 'None';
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
        return expr.name;
      case 'BinaryExpr': {
        const opMap: Record<string, string> = {
          ADD: '+',
          MINUS: '-',
          MULTIPLY: '*',
          DIVIDE: '/',
          MOD: '%',
          POWER: '**',
          EQ: '==',
          NEQ: '!=',
          LT: '<',
          LTE: '<=',
          GT: '>',
          GTE: '>=',
          AND: 'and',
          OR: 'or',
        };
        return `(${emitExpr(expr.left)} ${opMap[expr.op] ?? '+'} ${emitExpr(expr.right)})`;
      }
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
        return `${expr.name}(${expr.args.map(emitExpr).join(', ')})`;
      case 'SensorExpr': {
        if (expr.sensorType === 'KEYS') {
          return pythonButtonPressed(robot, expr.port, config) ?? 'False';
        }
        switch (robot) {
          case 'spikePybricks':
            if (expr.sensorType === 'ULTRASONIC')
              return `(ultrasonic_${expr.port}.distance() / 10)`;
            if (expr.sensorType === 'COLOR') return `color_${expr.port}.color()`;
            if (expr.sensorType === 'TOUCH') return `touch_${expr.port}.pressed()`;
            if (expr.sensorType === 'GYRO') return `hub.imu.heading()`;
            if (expr.sensorType === 'TIMER') return `stopwatch.time()`;
            break;
          case 'calliopev3':
          case 'microbit':
          case 'microbitv2':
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
      case 'CustomExtensionExpr':
        return expr.codeTemplate?.python
          ? fillTemplate(expr.codeTemplate.python, expr.args)
          : `${expr.symbol}()`;
    }
  }

  function emitStmts(stmts: NepoStmt[], indent: string): void {
    if (stmts.length === 0) {
      lines.push(`${indent}pass`);
      return;
    }
    for (const stmt of stmts) {
      emitStmt(stmt, indent);
    }
  }

  function emitStmt(stmt: NepoStmt, indent: string): void {
    switch (stmt.kind) {
      case 'AssignStmt':
        lines.push(`${indent}${stmt.varName} = ${emitExpr(stmt.expr)}`);
        break;
      case 'VarDeclarationStmt':
        lines.push(`${indent}${stmt.name} = ${emitExpr(stmt.value)}`);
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
          const v = stmt.varName || 'i';
          const from = stmt.from ? emitExpr(stmt.from) : '0';
          const to = stmt.to ? emitExpr(stmt.to) : '10';
          const step = stmt.step ? emitExpr(stmt.step) : '1';
          lines.push(`${indent}for ${v} in range(int(${from}), int(${to}), int(${step})):`);
          emitStmts(stmt.statements, `${indent}    `);
        } else if (stmt.mode === 'FOR_EACH') {
          const v = stmt.varName || 'item';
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
        lines.push(`${indent}    ${robot === 'spikePybricks' ? 'wait(10)' : 'sleep(10)'}`);
        break;
      }
      case 'WaitTimeStmt': {
        const ms = emitExpr(stmt.durationMs);
        switch (robot) {
          case 'spikePybricks':
            lines.push(`${indent}wait(${ms})`);
            break;
          case 'calliopev3':
          case 'microbit':
          case 'microbitv2':
          case 'joycar':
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
        lines.push(`${indent}${stmt.varName} += ${emitExpr(stmt.delta)}`);
        break;
      case 'TextAppendStmt':
        lines.push(`${indent}${stmt.varName} += str(${emitExpr(stmt.text)})`);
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
        if (robot === 'spikePybricks') {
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
        if (robot === 'spikePybricks') {
          lines.push(`${indent}motor_${stmt.port}.stop()`);
        } else {
          lines.push(`${indent}motor_stop("${stmt.port}")`);
        }
        break;
      case 'DisplayTextActionStmt':
        switch (robot) {
          case 'calliopev3':
          case 'microbit':
          case 'microbitv2': {
            const fn = stmt.mode === 'CHARACTER' ? 'show' : 'scroll';
            lines.push(`${indent}display.${fn}(str(${emitExpr(stmt.text)}))`);
            break;
          }
          case 'spikePybricks':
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
        if (robot === 'spikePybricks') {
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
        if (robot === 'spikePybricks') {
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
        if (robot === 'spikePybricks') {
          lines.push(`${indent}hub.speaker.beep(${stmt.frequency}, ${stmt.duration})`);
        } else {
          lines.push(`${indent}music.pitch(${Math.round(stmt.frequency)}, ${stmt.duration})`);
        }
        break;
      case 'SerialWriteActionStmt':
        lines.push(`${indent}print(${emitExpr(stmt.value)})`);
        break;
      case 'MethodCallVoidStmt':
        lines.push(`${indent}${stmt.name}(${stmt.args.map(emitExpr).join(', ')})`);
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
          `${indent}${stmt.codeTemplate?.python ? fillTemplate(stmt.codeTemplate.python, stmt.args) : `${stmt.symbol}()`}`,
        );
        break;
      default:
        emitRobotStmt(stmt, indent);
        break;
    }
  }

  /** Statements only some robots support ({@link pythonSupports}); others get no code. */
  function emitRobotStmt(stmt: RobotSpecificStmt, indent: string): void {
    if (!pythonSupports(stmt, robot)) return;
    const add = (line: string) => lines.push(`${indent}${line}`);
    switch (stmt.kind) {
      case 'SensorResetStmt': {
        const port = stmt.port;
        if (stmt.sensorType === 'TIMER') {
          switch (robot) {
            case 'microbit':
            case 'microbitv2':
            case 'calliopev3':
            case 'joycar':
              add('timer1 = running_time()');
              break;
            case 'spike':
              add('timer.reset()');
              break;
            case 'spikePybricks':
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
          const motorPort = componentProperty(port, 'PORT') ?? port;
          switch (robot) {
            case 'spikePybricks':
              add(`motor_${motorPort}.reset_angle(0)`);
              break;
            case 'spike':
              add(`motor${motorPort}.set_degrees_counted(0)`);
              break;
            case 'mbot2':
              add(`mbot2.EM_reset_angle("${componentProperty(port, 'PORT1') ?? port}")`);
              break;
            case 'ev3dev':
              add(`hal.resetMotorTacho('${port}')`);
              break;
            default:
              add(`TXT_M_${motorPort}_motor_step_counter.reset()`);
              break;
          }
        } else if (stmt.sensorType === 'GYRO') {
          switch (robot) {
            case 'spikePybricks':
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
        switch (robot) {
          case 'microbit':
          case 'microbitv2':
          case 'calliopev3':
          case 'joycar': {
            const name = file.toUpperCase();
            if (!MBED_MELODIES.includes(name)) add(`audio.play(Sound.${name})`);
            else add(`music.play(music.${name}${robot === 'joycar' ? ', pin16' : ''})`);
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
        if (robot === 'mbot2') add(`cyberpi.audio.set_vol(${volume})`);
        else if (robot === 'ev3dev') add(`hal.setVolume(${volume})`);
        else add(`set_volume(int(2.55 * ${volume}))`);
        break;
      }
      case 'SayTextActionStmt': {
        const text =
          stmt.text.kind === 'StringConst' ? emitExpr(stmt.text) : `str(${emitExpr(stmt.text)})`;
        const voice =
          stmt.speed && stmt.pitch ? `,${emitExpr(stmt.speed)},${emitExpr(stmt.pitch)}` : '';
        add(`hal.sayText(${text}${voice})`);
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
        const pin = componentProperty(stmt.pin, 'PORT') ?? stmt.pin;
        const write = `write_${stmt.mode === 'DIGITAL' ? 'digital' : 'analog'}(${value})`;
        switch (robot) {
          case 'robotino': {
            const input = componentProperty(stmt.pin, 'PORT') ?? `DI${stmt.pin}`;
            add(`${useHelper('setDigitalPin')}(${input.substring(2)}, ${value})`);
            break;
          }
          case 'calliopev3':
            add(`${CALLIOPE_V3_PINS[pin] ?? `pin${pin}`}.${write}`);
            break;
          case 'joycar':
            add(`pin${pin.replace(/\D+/g, '')}.${write}`);
            break;
          default:
            add(`pin${pin}.${write}`);
            break;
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
    lines.push(`${gv.name} = ${gv.value ? emitExpr(gv.value) : '0'}`);
  }
  if (program.globalVariables.length > 0) {
    lines.push('');
  }

  // Emit user methods
  const methodGlobals = [...program.globalVariables.map((v) => v.name), ...nnGlobals];
  for (const m of program.methods) {
    lines.push(`def ${m.name}(${m.parameters.map((p) => p.name).join(', ')}):`);
    if (methodGlobals.length > 0) {
      lines.push(`    global ${methodGlobals.join(', ')}`);
    }
    emitStmts(m.statements, '    ');
    if (m.returnExpr) {
      lines.push(`    return ${emitExpr(m.returnExpr)}`);
    }
    lines.push('');
  }

  // Emit main statements
  for (const stmt of program.mainStatements) {
    emitStmt(stmt, '');
  }

  const helpers = Object.keys(PYTHON_HELPERS).filter((name) => usedHelpers.has(name));
  lines.splice(helperInsertAt, 0, ...helpers.flatMap((name) => [PYTHON_HELPERS[name].code, '']));

  return lines.join('\n') + '\n';
}
