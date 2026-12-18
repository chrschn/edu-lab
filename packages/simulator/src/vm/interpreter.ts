import type { MatrixSize, StackMachineInstruction, StackMachineProgram } from '@edulab/protocol';
import { fittedImage } from '@edulab/platforms';
import type { NeuronValues } from '@edulab/core-ast';
import {
  forward,
  neuronBias,
  neuronNames,
  neuronWeight,
  withNeuronBias,
  withNeuronWeight,
} from '@edulab/core-ast';
import type { NeuralNetwork } from '@edulab/protocol';
import { C, NeuralNetworkSchema } from '@edulab/protocol';
import type { ImageShift } from '../engine/matrix_display.js';
import type { SimSound } from '../engine/sounds.js';
import { soundDurationMs } from '../engine/sounds.js';
import type { SimSpeech } from '../engine/speech.js';
import { DEFAULT_SPEECH_PITCH, DEFAULT_SPEECH_SPEED, speechDurationMs } from '../engine/speech.js';
import {
  brightnessLevel,
  invertedImage,
  MATRIX_MAX_BRIGHTNESS,
  matrixDisplayDurationMs,
  matrixDisplayFrame,
  NO_MATRIX,
  shiftedImage,
  withPixel,
} from '../engine/matrix_display.js';

/** Drive train of a simulated robot: lowercase ports of the wheel motors and its dimensions. */
export interface SimDriveTrain {
  leftPort: string;
  rightPort: string;
  wheelDiameterCm: number;
  trackWidthCm: number;
}

export const DEFAULT_DRIVE_TRAIN: SimDriveTrain = {
  leftPort: 'left',
  rightPort: 'right',
  wheelDiameterCm: 5.6,
  trackWidthCm: 15,
};

/** State of a simulated motor. */
export interface Motor {
  /** Accumulated shaft rotation in degrees. */
  angle: number;
  /** Power in percent [-100, 100]. */
  power: number;
  /** Degrees left for the current motion block (always positive). */
  target?: number;
  /** False for a motor that runs at its power, which stalls under load; regulated otherwise. */
  regulated?: boolean;
  /** Stopped floating: the motor runs out, and the scene lowers its power to 0. */
  coasting?: boolean;
}

export type SensorValue = number | string | boolean | number[];

/** Types of the sensors the scene simulates. */
export type SimSensorType =
  | typeof C.GYRO
  | typeof C.COMPASS
  | typeof C.ENCODER_SENSOR_SAMPLE
  | typeof C.ODOMETRY
  | typeof C.ULTRASONIC
  | typeof C.COLOR
  | typeof C.HT_COLOR
  | typeof C.INFRARED
  | typeof C.IRREMOTE
  | typeof C.TOUCH
  | typeof C.KEYS
  | typeof C.GESTURE
  | typeof C.LIGHT
  | typeof C.TEMPERATURE
  | typeof C.SOUND
  | typeof C.PIN
  | 'pintouch';

/** State of a simulated sensor of one type on one port. */
export interface Sensor {
  /** Current readings by lowercase mode, written by the scene. */
  values: Record<string, SensorValue>;
  /** Numeric readings at the last reset; later readings are reported relative to them. */
  offsets?: Record<string, number>;
}

/**
 * What the robot's display shows since `sinceMs`: text, images (rows of brightness 0..9), or a
 * predefined picture of the EV3 display with its top left corner at x, y.
 */
export type SimDisplay =
  | { kind: 'text' | 'character'; text: string; sinceMs: number }
  | { kind: 'image' | 'animation'; images: number[][][]; sinceMs: number }
  // The picture name comes from the bytecode, which the simulator takes as it is.
  | { kind: 'picture'; picture: string; x: number; y: number; sinceMs: number };

export interface SimHardwareState {
  sensors: Record<string, Record<string, Sensor>>;
  motors: Record<string, Motor>;
  timers: Record<string, number>;
  actions: {
    displayText: string;
    display: SimDisplay | null;
    displayBrightness: number;
    leds: Record<string, { mode: string; color: string }>;
    sound: SimSound | null;
    speakerOn: boolean;
    volume: number;
    speech: SimSpeech | null;
    pins: Record<string, number>;
    /** Printed lines the UI hasn't taken yet; it empties the array as it shows them. */
    serialOutput: string[];
  };
  /** The program's neural network, as the program changed it, and its neurons' values. */
  neuralNetwork: {
    network: NeuralNetwork | null;
    values: NeuronValues;
  };
}

/** Key of the state of one LED of the multi-LED component on `port`. */
export function rgbLedKey(port: string, slot: string): string {
  return `${port}:${slot}`;
}

const isSafeMapKey = (key: string): boolean =>
  key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

function ownProp<V>(record: Record<string, V> | undefined, key: string): V | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Reading of `sensor` in `mode` as the program sees it. */
export function readSensorValue(
  sensor: Sensor | undefined,
  sensorType: string,
  mode: string,
  signedGyroAngle = false,
): SensorValue {
  const val = ownProp(sensor?.values, mode) ?? 0;
  const offset = ownProp(sensor?.offsets, mode) ?? 0;
  if (typeof val !== 'number') return val;
  if (sensorType !== C.GYRO || mode !== C.ANGLE) return val - offset;
  // The scene reports the heading in [0, 360); some robots report it from -180 to 180.
  const angle = (((val - offset) % 360) + 360) % 360;
  return signedGyroAngle && angle > 180 ? angle - 360 : angle;
}

/** Updates the readings of a sensor, keeping its reset offsets. */
export function setSensorValues(
  state: SimHardwareState,
  port: string,
  sensorType: SimSensorType,
  values: Record<string, SensorValue>,
): void {
  if (!isSafeMapKey(port) || !isSafeMapKey(sensorType)) return;
  const sensorsOnPort = ownProp(state.sensors, port) ?? (state.sensors[port] = {});
  const sensor = ownProp(sensorsOnPort, sensorType);
  if (sensor) sensor.values = values;
  else sensorsOnPort[sensorType] = { values };
}

function createInitialHardwareState(): SimHardwareState {
  return {
    sensors: {},
    timers: { '1': Date.now() },
    motors: {},
    actions: {
      displayText: '',
      display: null,
      displayBrightness: MATRIX_MAX_BRIGHTNESS,
      leds: {},
      sound: null,
      speakerOn: true,
      volume: 50,
      speech: null,
      pins: {},
      serialOutput: [],
    },
    neuralNetwork: { network: null, values: new Map() },
  };
}

const MATH_CONSTANTS: Record<string, number> = {
  PI: Math.PI,
  E: Math.E,
  GOLDEN_RATIO: (1 + Math.sqrt(5)) / 2,
  SQRT2: Math.SQRT2,
  SQRT1_2: Math.SQRT1_2,
  INFINITY: Infinity,
};

const DEG = Math.PI / 180;

/** Trigonometric functions use degrees, like the generated robot code. */
function singleFunction(func: string, x: number): number {
  switch (func) {
    case 'ROOT':
      return Math.sqrt(x);
    case 'ABS':
      return Math.abs(x);
    case 'SIN':
      return Math.sin(x * DEG);
    case 'COS':
      return Math.cos(x * DEG);
    case 'TAN':
      return Math.tan(x * DEG);
    case 'ASIN':
      return Math.asin(x) / DEG;
    case 'ACOS':
      return Math.acos(x) / DEG;
    case 'ATAN':
      return Math.atan(x) / DEG;
    case 'EXP':
      return Math.exp(x);
    case 'LN':
      return Math.log(x);
    case 'LOG10':
      return Math.log10(x);
    case 'ROUND':
      return Math.round(x);
    case 'ROUNDUP':
      return Math.ceil(x);
    case 'ROUNDDOWN':
      return Math.floor(x);
    case 'SQUARE':
      return x * x;
    case 'POW10':
      return 10 ** x;
    default:
      return x;
  }
}

const MAX_CALL_STACK = 256;
const MAX_LIST_LENGTH = 10_000;
const MAX_STRING_LENGTH = 65_536;

/** Deterministic Miller-Rabin witness bases exact for all 64-bit integers. */
const PRIME_WITNESSES: readonly bigint[] = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % mod;
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

function isPrime(n: number): boolean {
  if (!Number.isSafeInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (n % 2 === 0 || n % 3 === 0) return false;
  const num = BigInt(n);
  let d = num - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  for (const a of PRIME_WITNESSES) {
    if (a >= num) break;
    let x = modPow(a, d, num);
    if (x === 1n || x === num - 1n) continue;
    let composite = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % num;
      if (x === num - 1n) {
        composite = false;
        break;
      }
    }
    if (composite) return false;
  }
  return true;
}

function numberProperty(prop: string, x: number, divisor: number): boolean {
  switch (prop) {
    case 'EVEN':
      return Number.isInteger(x) && x % 2 === 0;
    case 'ODD':
      return Number.isInteger(x) && x % 2 !== 0;
    case 'PRIME':
      return isPrime(x);
    case 'WHOLE':
      return Number.isInteger(x);
    case 'POSITIVE':
      return x >= 0;
    case 'NEGATIVE':
      return x < 0;
    case 'DIVISIBLE_BY':
      return x % divisor === 0;
    default:
      return false;
  }
}

/** The last column and row that text can be written at. */
const MAX_TEXT_CELL = 63;

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Converts a VM value to text like `String()`, using `fallback` for `null` and `undefined`. */
function toText(value: unknown, fallback: string): string {
  // VM values are dynamically typed; String() is the intended conversion (lists become `1,2,3`).
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  return value == null ? fallback : String(value);
}

/** A column or row of the display: a whole number from 0, so that text can't grow without end. */
function cell(value: unknown): number {
  return Math.min(Math.max(Math.floor(finiteNumber(value, 0)), 0), MAX_TEXT_CELL);
}

/** Converts a VM value to a number, using `fallback` for what isn't a finite one. */
function finiteNumber(value: unknown, fallback: number): number {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? number : fallback;
}

function listFunction(func: string, xs: number[]): number {
  switch (func.toLowerCase()) {
    case C.SUM:
      return xs.reduce((a, b) => a + b, 0);
    case C.MIN:
      return xs.length === 0
        ? Number.POSITIVE_INFINITY
        : xs.reduce((a, b) => (b < a ? b : a), xs[0]);
    case C.MAX:
      return xs.length === 0
        ? Number.NEGATIVE_INFINITY
        : xs.reduce((a, b) => (b > a ? b : a), xs[0]);
    case C.AVERAGE:
      return mean(xs);
    case C.MEDIAN: {
      const sorted = [...xs].sort((a, b) => a - b);
      return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
    }
    case C.STD_DEV:
      return Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
    case C.RANDOM:
      return xs[Math.floor(Math.random() * xs.length)] ?? 0;
    default:
      return 0;
  }
}

/** Index of a list position; `index` counts from 0 for `from_start` and `from_end`. */
function listIndex(list: unknown[], position: string, index: number): number {
  switch (position) {
    case C.FROM_START:
      return index;
    case C.FROM_END:
      return list.length - 1 - index;
    case C.LAST:
      return list.length - 1;
    case C.RANDOM:
      return Math.floor(Math.random() * list.length);
    default:
      return 0;
  }
}

/** Whether `value` is an image given by rows. */
function isImage(value: unknown): value is number[][] {
  return Array.isArray(value) && value.every((row) => Array.isArray(row));
}

export interface InterpreterOptions {
  /** The size of the robot's LED matrix, which shows text and animations the program waits for. */
  matrixDisplay?: MatrixSize;
  /** The gyro's heading goes from -180 to 180 degrees, as on the SPIKE hub. */
  signedGyroAngle?: boolean;
  /** Motion blocks run their motors for a time in ms, not for a distance, angle or rotations. */
  timedMotors?: boolean;
  /** The robot calculates with whole numbers: division and sensor values round down. */
  integersOnly?: boolean;
  /** The robot's sound of the name, if it can be simulated; others are skipped. */
  // The name comes from the bytecode, which the simulator takes as it is.
  sound?: (file: string) => SimSound | undefined;
}

/** Whether a motor instruction runs its motors regulated, which is the default. */
function regulated(op: StackMachineInstruction): boolean {
  return op[C.REGULATED] !== false;
}

/** Runs stack-machine bytecode on a simulated robot's hardware state. */
export class StackMachineInterpreter {
  private readonly ops: StackMachineInstruction[];
  private pc = 0;
  private readonly stack: unknown[] = [];
  private readonly vars = new Map<string, unknown>();
  private readonly callStack: Array<{ returnPc: number; saved: Map<string, unknown> }> = [];
  private terminated = false;
  private waitUntilTimestamp = 0;
  /** The motors that a timed motion block stops when its wait ends. */
  private stopAfterWait: string[] = [];
  private awaitedSpeech: SimSpeech | null = null;
  private speechLanguage: string | null = null;
  /** The number of the remember block, see `C.REMEMBER`. */
  private rememberedNumber = 0;
  private activeBlockId: string | null = null;
  private lastFrameMs: number | undefined;
  readonly hardwareState: SimHardwareState;
  readonly driveTrain: SimDriveTrain;
  private readonly options: InterpreterOptions;

  constructor(
    program: StackMachineProgram,
    hardwareState?: SimHardwareState,
    driveTrain: SimDriveTrain = DEFAULT_DRIVE_TRAIN,
    options: InterpreterOptions = {},
  ) {
    this.ops = program.ops;
    this.hardwareState = hardwareState ?? createInitialHardwareState();
    this.driveTrain = driveTrain;
    this.options = options;
  }

  /** Whether the program has ended; a wait at its end, e.g. for scrolling text, still counts. */
  isTerminated(): boolean {
    return this.terminated || (this.pc >= this.ops.length && this.waitUntilTimestamp === 0);
  }

  /** Ends the program where it is, as the Stop button does. Its hardware state stays readable. */
  stop(): void {
    this.terminated = true;
    this.awaitedSpeech = null;
  }

  /** Whether the program waits for motors to reach the targets of a motion block. */
  isBlockedByMotion(): boolean {
    return Object.values(this.hardwareState.motors).some((motor) => motor.target !== undefined);
  }

  getProgramCounter(): number {
    return this.pc;
  }

  getActiveBlockId(): string | null {
    return this.activeBlockId;
  }

  getVariable(name: string): unknown {
    return this.vars.get(name);
  }

  /** The variables the program has assigned so far, in the order of their first assignment. */
  getVariables(): ReadonlyMap<string, unknown> {
    return this.vars;
  }

  /** Time of the last {@link stepFrame} call in ms, or `undefined` before the first one. */
  getLastFrameMs(): number | undefined {
    return this.lastFrameMs;
  }

  reset(): void {
    this.pc = 0;
    this.stack.length = 0;
    this.vars.clear();
    this.rememberedNumber = 0;
    this.callStack.length = 0;
    for (const sensorsOnPort of Object.values(this.hardwareState.sensors)) {
      for (const sensor of Object.values(sensorsOnPort)) delete sensor.offsets;
    }
    this.terminated = false;
    this.waitUntilTimestamp = 0;
    this.stopAfterWait = [];
    this.awaitedSpeech = null;
    this.speechLanguage = null;
    for (const motor of Object.values(this.hardwareState.motors)) delete motor.target;
  }

  /** Lets the program wait until `endMs` for the end of `speech`, if it still waits for it. */
  setSpeechEnd(speech: SimSpeech, endMs: number): void {
    if (speech === this.awaitedSpeech) this.waitUntilTimestamp = endMs;
  }

  /** Executes up to `maxOperations` instructions in one frame, until the program waits or ends. */
  stepFrame(nowMs = Date.now(), maxOperations = 100): void {
    if (this.isTerminated()) return;
    this.lastFrameMs = nowMs;
    if (this.isBlockedByMotion()) return;
    if (this.waitUntilTimestamp > nowMs) return;
    this.waitUntilTimestamp = 0;
    for (const port of this.stopAfterWait.splice(0)) this.setMotorPower(port, 0);
    this.awaitedSpeech = null;

    for (let i = 0; i < maxOperations && !this.isTerminated(); i++) {
      const yielded = this.executeSingleOp(nowMs);
      if (yielded) break;
    }
  }

  executeSingleOp(nowMs = Date.now()): boolean {
    if (this.isTerminated()) return true;
    const op = this.ops[this.pc++];
    if (!op) {
      this.terminated = true;
      return true;
    }

    if (typeof op[C.BLOCK_ID] === 'string') {
      this.activeBlockId = op[C.BLOCK_ID] as string;
    }

    switch (op.opc) {
      case C.EXPR:
        this.evalExprOp(op);
        return false;

      case C.VAR_DECLARATION:
      case C.ASSIGN_STMT: {
        const name = String(op[C.NAME]);
        const val = this.stack.pop();
        this.vars.set(name, val);
        return false;
      }

      case C.MATH_CHANGE: {
        const name = String(op[C.NAME]);
        const delta = Number(this.stack.pop() ?? 0);
        const cur = Number(this.stack.pop() ?? this.vars.get(name) ?? 0);
        this.vars.set(name, cur + delta);
        return false;
      }

      case C.TEXT_APPEND: {
        const name = String(op[C.NAME]);
        const text = this.stack.pop();
        const cur = this.stack.pop();
        this.vars.set(name, (toText(cur, '') + toText(text, '')).slice(0, MAX_STRING_LENGTH));
        return false;
      }

      case C.LIST_OPERATION: {
        const listOp = String(op[C.OP]);
        const position = String(op[C.POSITION]);
        const value = listOp === C.REMOVE ? undefined : this.stack.pop();
        const index =
          position === C.FROM_START || position === C.FROM_END ? Number(this.stack.pop()) : 0;
        const list = this.stack.pop();
        if (!Array.isArray(list)) return false;
        const ix = listIndex(list, position, index);
        if (listOp === C.SET) {
          list[ix] = value;
        } else if (listOp === C.INSERT) {
          if (list.length < MAX_LIST_LENGTH) {
            list.splice(position === C.LAST ? list.length : ix, 0, value);
          }
        } else if (listOp === C.REMOVE) {
          list.splice(ix, 1);
        }
        return false;
      }

      case C.JUMP: {
        const cond = op[C.CONDITIONAL];
        const target = Number(op[C.TARGET]);
        if (cond === C.ALWAYS) {
          this.pc = target;
        } else {
          const top = Boolean(this.stack.pop());
          if (top === Boolean(cond)) {
            this.pc = target;
          }
        }
        return false;
      }

      case C.WAIT_TIME_STMT: {
        const duration = Number(this.stack.pop() ?? 0);
        this.waitUntilTimestamp = nowMs + Math.max(0, duration);
        return true;
      }

      case C.GET_SAMPLE: {
        const port = toText(op[C.PORT], 'NO_PORT');
        const sensorType = toText(op[C.SENSOR_TYPE], '').toLowerCase();
        const mode = toText(op[C.SENSOR_MODE], '').toLowerCase();
        if (sensorType === 'timer') {
          const start =
            ownProp(this.hardwareState.timers, port) ??
            ownProp(this.hardwareState.timers, '1') ??
            nowMs;
          this.stack.push(nowMs - start);
          return false;
        }
        const sensor = this.findSensor(port, sensorType);
        const slot = op[C.SLOT] === undefined ? undefined : String(op[C.SLOT]).toLowerCase();
        // Odometry selects its value (x, y, or theta) by the slot, the gyro its axis besides z,
        // a two-sided line follower its side, and the IR remote its channel.
        const key =
          sensorType === C.ODOMETRY && slot !== undefined
            ? slot
            : (sensorType === C.GYRO && (slot === 'x' || slot === 'y')) ||
                ((sensorType === C.INFRARED || sensorType === C.IRREMOTE) && slot !== undefined)
              ? `${mode}_${slot}`
              : mode;
        const value = readSensorValue(
          sensor,
          sensorType,
          key,
          this.options.signedGyroAngle ?? false,
        );
        this.stack.push(
          this.options.integersOnly && typeof value === 'number' ? Math.floor(value) : value,
        );
        return false;
      }

      case C.DRIVE_ACTION: {
        const speedOnly = Boolean(op[C.SPEED_ONLY]);
        const dist = speedOnly ? undefined : Number(this.stack.pop() ?? 0);
        const speed = Number(this.stack.pop() ?? 0);
        const sign = this.driveDirectionSign(op);
        if (dist !== undefined && this.options.timedMotors) {
          this.runWheels(sign * speed, sign * speed, undefined, undefined, false, regulated(op));
          return this.stopWheelsAfter(dist, nowMs);
        }
        const degrees = dist === undefined ? undefined : this.cmToMotorDegrees(Math.abs(dist));
        const reverse = dist !== undefined && dist < 0;
        return this.runWheels(sign * speed, sign * speed, degrees, degrees, reverse, regulated(op));
      }

      case C.CURVE_ACTION: {
        const speedOnly = Boolean(op[C.SPEED_ONLY]);
        const dist = speedOnly ? undefined : Number(this.stack.pop() ?? 0);
        const speedR = Number(this.stack.pop() ?? 0);
        const speedL = Number(this.stack.pop() ?? 0);
        const sign = this.driveDirectionSign(op);
        if (dist !== undefined && this.options.timedMotors) {
          this.runWheels(sign * speedL, sign * speedR, undefined, undefined, false, regulated(op));
          return this.stopWheelsAfter(dist, nowMs);
        }
        // Both wheels cover the distance on average, each turning in proportion to its power.
        const meanPower = (Math.abs(speedL) + Math.abs(speedR)) / 2;
        const degrees = dist === undefined ? undefined : this.cmToMotorDegrees(Math.abs(dist));
        const wheelDegrees = (power: number) =>
          degrees === undefined
            ? undefined
            : meanPower > 0
              ? (degrees * Math.abs(power)) / meanPower
              : 0;
        const reverse = dist !== undefined && dist < 0;
        return this.runWheels(
          sign * speedL,
          sign * speedR,
          wheelDegrees(speedL),
          wheelDegrees(speedR),
          reverse,
          regulated(op),
        );
      }

      case C.TURN_ACTION: {
        const speedOnly = Boolean(op[C.SPEED_ONLY]);
        const angle = speedOnly ? undefined : Number(this.stack.pop() ?? 0);
        const speed = Number(this.stack.pop() ?? 0);
        const dir = String(op[C.TURN_DIRECTION]).toLowerCase() === C.LEFT ? -1 : 1;
        if (angle !== undefined && this.options.timedMotors) {
          this.runWheels(dir * speed, -dir * speed, undefined, undefined, false, regulated(op));
          return this.stopWheelsAfter(angle, nowMs);
        }
        // On the spot, each wheel moves along a circle with the track width as diameter.
        const { trackWidthCm, wheelDiameterCm } = this.driveTrain;
        const degrees =
          angle === undefined ? undefined : (Math.abs(angle) * trackWidthCm) / wheelDiameterCm;
        const reverse = angle !== undefined && angle < 0;
        return this.runWheels(dir * speed, -dir * speed, degrees, degrees, reverse, regulated(op));
      }

      case C.STOP_DRIVE:
        this.stopMotor(this.driveTrain.leftPort, op);
        this.stopMotor(this.driveTrain.rightPort, op);
        return false;

      case C.MOTOR_ON_ACTION: {
        const speedOnly = Boolean(op[C.SPEED_ONLY]);
        const amount = speedOnly ? undefined : Number(this.stack.pop() ?? 0);
        const speed = Number(this.stack.pop() ?? 0);
        const port = toText(op[C.PORT], 'a').toLowerCase();
        const unit = toText(op[C.MOTOR_DURATION], C.ROTATIONS).toLowerCase();
        if (amount !== undefined && this.options.timedMotors) {
          this.setMotorPower(port, speed, regulated(op));
          return this.stopAfter([port], amount, nowMs);
        }
        this.setMotorPower(
          port,
          amount !== undefined && amount < 0 ? -speed : speed,
          regulated(op),
        );
        if (amount === undefined) return false;
        const degrees =
          unit === C.ROTATIONS
            ? Math.abs(amount) * 360
            : unit === C.DISTANCE
              ? this.cmToMotorDegrees(Math.abs(amount))
              : Math.abs(amount);
        return this.startMotorTarget(port, degrees);
      }

      case C.MOTOR_STOP:
        this.stopMotor(toText(op[C.PORT], 'a').toLowerCase(), op);
        return false;

      // Changes the power, but not how far a motor block still turns the motor.
      case C.MOTOR_SET_POWER:
        this.motor(toText(op[C.PORT], 'a').toLowerCase()).power = Number(this.stack.pop() ?? 0);
        return false;

      case C.MOTOR_GET_POWER:
        this.stack.push(this.motor(toText(op[C.PORT], 'a').toLowerCase()).power);
        return false;

      case C.SHOW_TEXT_ACTION: {
        if (op[C.POSITION] === true) {
          const row = cell(this.stack.pop());
          const col = cell(this.stack.pop());
          const text = this.textAt(toText(this.stack.pop(), ''), col, row);
          this.hardwareState.actions.displayText = text;
          return this.showOnDisplay({ kind: 'text', text, sinceMs: nowMs }, nowMs);
        }
        const text = toText(this.stack.pop(), '');
        const kind = op[C.MODE] === 'character' ? 'character' : 'text';
        this.hardwareState.actions.displayText = text;
        return this.showOnDisplay({ kind, text, sinceMs: nowMs }, nowMs);
      }

      case C.SHOW_IMAGE_ACTION: {
        const value = this.stack.pop();
        const animated = op[C.MODE] === 'animation' && Array.isArray(value) && value.every(isImage);
        const images = animated ? value : isImage(value) ? [value] : [];
        this.hardwareState.actions.displayText = '';
        return this.showOnDisplay(
          { kind: animated ? 'animation' : 'image', images, sinceMs: nowMs },
          nowMs,
        );
      }

      case C.SHOW_PICTURE_ACTION: {
        const y = Number(this.stack.pop() ?? 0);
        const x = Number(this.stack.pop() ?? 0);
        this.hardwareState.actions.displayText = '';
        return this.showOnDisplay(
          { kind: 'picture', picture: toText(op[C.PICTURE], ''), x, y, sinceMs: nowMs },
          nowMs,
        );
      }

      case C.CLEAR_DISPLAY_ACTION:
        this.hardwareState.actions.displayText = '';
        this.hardwareState.actions.display = null;
        return false;

      // The whole display is dimmed when it is drawn; its LEDs keep their brightness.
      case C.DISPLAY_SET_BRIGHTNESS_ACTION:
        this.hardwareState.actions.displayBrightness = brightnessLevel(this.stack.pop());
        return false;

      case C.DISPLAY_GET_BRIGHTNESS_ACTION:
        this.stack.push(this.hardwareState.actions.displayBrightness);
        return false;

      case C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION: {
        const level = brightnessLevel(this.stack.pop());
        const y = Math.trunc(Number(this.stack.pop() ?? 0));
        const x = Math.trunc(Number(this.stack.pop() ?? 0));
        return this.showFrame(withPixel(this.displayFrame(nowMs), x, y, level), nowMs);
      }

      case C.DISPLAY_GET_PIXEL_BRIGHTNESS_ACTION: {
        const y = Math.trunc(Number(this.stack.pop() ?? 0));
        const x = Math.trunc(Number(this.stack.pop() ?? 0));
        this.stack.push(this.displayFrame(nowMs)[y]?.[x] ?? 0);
        return false;
      }

      case C.IMAGE_INVERT_ACTION: {
        const image = this.stack.pop();
        this.stack.push(isImage(image) ? invertedImage(image) : []);
        return false;
      }

      case C.IMAGE_SHIFT_ACTION: {
        const count = Number(this.stack.pop() ?? 0) || 0;
        const image = this.stack.pop();
        const direction = op[C.DIRECTION] as ImageShift;
        this.stack.push(isImage(image) ? shiftedImage(image, direction, count) : []);
        return false;
      }

      case C.RGBLED_ON_ACTION: {
        const color = toText(this.stack.pop(), '#ffffff');
        this.setRgbLed(op, { mode: 'on', color });
        return false;
      }

      case C.RGBLED_OFF_ACTION:
        this.setRgbLed(op, { mode: 'off', color: '#000000' });
        return false;

      case C.LED_ACTION: {
        const port = toText(op[C.PORT], 'L');
        const mode = toText(op[C.MODE], 'on');
        if (isSafeMapKey(port)) {
          this.hardwareState.actions.leds[port] = { mode, color: '#ff0000' };
        }
        return false;
      }

      case C.TONE_ACTION: {
        const durationMs = Number(this.stack.pop() ?? 100);
        const frequencyHz = Number(this.stack.pop() ?? 440);
        if (!Number.isFinite(durationMs) || durationMs <= 0) return false;
        return this.playSound({ tones: [{ frequencyHz, durationMs }] }, nowMs);
      }

      case C.SERIAL_WRITE_ACTION: {
        const val = toText(this.stack.pop(), '');
        this.hardwareState.actions.serialOutput.push(val);
        return false;
      }

      case C.WRITE_PIN_ACTION: {
        const pin = String(op[C.PIN]);
        const value = Number(this.stack.pop() ?? 0);
        if (isSafeMapKey(pin)) this.hardwareState.actions.pins[pin] = value;
        return false;
      }

      case C.LIGHT_ACTION: {
        const port = toText(op[C.PORT], 'L');
        const mode = toText(op[C.MODE], 'on');
        const color = mode === 'off' ? '#000000' : toText(op[C.COLOR], 'green');
        if (isSafeMapKey(port)) this.hardwareState.actions.leds[port] = { mode, color };
        return false;
      }

      case C.PLAY_FILE_ACTION: {
        const sound = this.options.sound?.(toText(op[C.FILE], ''));
        return sound ? this.playSound(sound, nowMs) : false;
      }

      case C.SPEAKER_SWITCH_ACTION:
        this.hardwareState.actions.speakerOn = op[C.VALUE] !== false;
        return false;

      case C.GET_VOLUME:
        this.stack.push(this.hardwareState.actions.volume);
        return false;

      // Like a 16-bit integer in the EEPROM, which flashing erases: each run starts from 0.
      case C.REMEMBER: {
        const value = Number(this.stack.pop() ?? 0);
        this.rememberedNumber = Number.isFinite(value) ? (Math.trunc(value) << 16) >> 16 : 0;
        return false;
      }

      case C.RECALL:
        this.stack.push(this.rememberedNumber);
        return false;

      case C.SET_VOLUME_ACTION:
        this.hardwareState.actions.volume = Math.max(
          0,
          Math.min(100, Number(this.stack.pop() ?? 0)),
        );
        return false;

      case C.SET_LANGUAGE_ACTION:
        this.speechLanguage = toText(op[C.LANGUAGE], '') || null;
        return false;

      case C.SAY_TEXT_ACTION: {
        const pitch = finiteNumber(this.stack.pop(), DEFAULT_SPEECH_PITCH);
        const speed = finiteNumber(this.stack.pop(), DEFAULT_SPEECH_SPEED);
        const text = toText(this.stack.pop(), '');
        return this.say({ text, language: this.speechLanguage, speed, pitch }, nowMs);
      }

      case C.ENCODER_SENSOR_RESET:
        this.resetSensor(String(op[C.PORT]), 'encoder');
        return false;

      case C.GYRO_SENSOR_RESET:
        this.resetSensor(String(op[C.PORT]), 'gyro');
        return false;

      case C.ODOMETRY_SENSOR_RESET:
        this.resetSensor(
          'NO_PORT',
          C.ODOMETRY,
          op[C.SLOT] === undefined ? undefined : String(op[C.SLOT]),
        );
        return false;

      case C.TIMER_SENSOR_RESET: {
        const port = toText(op[C.PORT], '1');
        if (isSafeMapKey(port)) this.hardwareState.timers[port] = nowMs;
        return false;
      }

      case C.NEURAL_NETWORK: {
        const parsed = NeuralNetworkSchema.safeParse(op[C.NEURAL_NETWORK]);
        const network = parsed.success ? parsed.data : null;
        const values: NeuronValues = new Map(
          network ? neuronNames(network).map((n) => [n, 0]) : [],
        );
        this.hardwareState.neuralNetwork = { network, values };
        return false;
      }

      case C.NN_SETINPUTNEURON_STMT: {
        const val = Number(this.stack.pop() ?? 0);
        const name = String(op[C.NAME]);
        const nn = this.hardwareState.neuralNetwork;
        if (nn.network?.inputs.includes(name)) nn.values.set(name, val);
        return false;
      }

      case C.NN_SETWEIGHT_STMT: {
        const val = Number(this.stack.pop() ?? 0);
        const nn = this.hardwareState.neuralNetwork;
        if (nn.network) {
          nn.network = withNeuronWeight(nn.network, String(op[C.FROM]), String(op[C.TO]), val);
        }
        return false;
      }

      case C.NN_SETBIAS_STMT: {
        const val = Number(this.stack.pop() ?? 0);
        const nn = this.hardwareState.neuralNetwork;
        if (nn.network) nn.network = withNeuronBias(nn.network, String(op[C.NAME]), val);
        return false;
      }

      case C.NN_STEP_STMT: {
        const nn = this.hardwareState.neuralNetwork;
        if (nn.network) nn.values = forward(nn.network, nn.values);
        return false;
      }

      case C.STOP:
        this.terminated = true;
        return true;

      case C.CALL: {
        if (this.callStack.length >= MAX_CALL_STACK) {
          this.terminated = true;
          return true;
        }
        // Bind the parameters to the arguments on the stack, saving the values they shadow.
        const names = (op[C.NAMES] as string[] | undefined) ?? [];
        const args = this.stack.splice(this.stack.length - names.length, names.length);
        const saved = new Map(names.map((n) => [n, this.vars.get(n)]));
        names.forEach((n, i) => this.vars.set(n, args[i]));
        this.callStack.push({ returnPc: this.pc, saved });
        this.pc = Number(op[C.TARGET]);
        return false;
      }

      case C.RETURN: {
        // A returned value stays on the stack for the caller.
        const frame = this.callStack.pop();
        if (!frame) {
          this.terminated = true;
          return true;
        }
        for (const [name, value] of frame.saved) {
          if (value === undefined) this.vars.delete(name);
          else this.vars.set(name, value);
        }
        this.pc = frame.returnPc;
        return false;
      }

      default:
        return false;
    }
  }

  /** What the matrix display shows at `nowMs`, e.g. the current step of scrolling text. */
  private displayFrame(nowMs: number): number[][] {
    const size = this.options.matrixDisplay ?? NO_MATRIX;
    return matrixDisplayFrame(this.hardwareState.actions.display, nowMs, size);
  }

  /** The display's text lines with `text` written over them from the column of the row. */
  private textAt(text: string, col: number, row: number): string {
    const { display, displayText } = this.hardwareState.actions;
    // Text stays until it is overwritten or the display is cleared, as on a screen.
    const lines = display?.kind === 'text' ? displayText.split('\n') : [];
    while (lines.length <= row) lines.push('');
    const line = (lines[row] ?? '').padEnd(col);
    lines[row] = line.slice(0, col) + text + line.slice(col + text.length);
    return lines.join('\n');
  }

  /** Shows the frame as an image; returns whether execution yields. */
  private showFrame(frame: number[][], nowMs: number): boolean {
    this.hardwareState.actions.displayText = '';
    return this.showOnDisplay({ kind: 'image', images: [frame], sinceMs: nowMs }, nowMs);
  }

  /** Shows `display`; returns whether execution yields. */
  private showOnDisplay(display: SimDisplay, nowMs: number): boolean {
    this.hardwareState.actions.display = display;
    // The program waits while an LED matrix scrolls text or plays an animation.
    const size = this.options.matrixDisplay;
    const durationMs = size ? matrixDisplayDurationMs(display, size) : 0;
    if (durationMs <= 0) return false;
    this.waitUntilTimestamp = nowMs + durationMs;
    return true;
  }

  /** Plays `sound` and lets the program wait for its end; returns that execution yields. */
  private playSound(sound: SimSound, nowMs: number): boolean {
    this.hardwareState.actions.sound = sound;
    // Silent tones take their time too, which makes them rests.
    this.waitUntilTimestamp = nowMs + soundDurationMs(sound);
    return true;
  }

  /** Says `speech` and lets the program wait for its end; returns whether execution yields. */
  private say(speech: SimSpeech, nowMs: number): boolean {
    const durationMs = speechDurationMs(speech);
    if (durationMs <= 0) return false;
    this.hardwareState.actions.speech = speech;
    this.awaitedSpeech = speech;
    // An estimate, unless `setSpeechEnd` tells otherwise.
    this.waitUntilTimestamp = nowMs + durationMs;
    return true;
  }

  /** Sets one LED of a multi-LED component, or all of them, which drops those set one by one. */
  private setRgbLed(op: StackMachineInstruction, led: { mode: string; color: string }): void {
    const port = toText(op[C.PORT], 'R');
    if (!isSafeMapKey(port)) return;
    const slot = op[C.SLOT] === undefined ? 'ALL' : String(op[C.SLOT]);
    const { leds } = this.hardwareState.actions;
    if (slot.toUpperCase() !== 'ALL') {
      const key = rgbLedKey(port, slot);
      if (isSafeMapKey(key)) leds[key] = led;
      return;
    }
    for (const key of Object.keys(leds)) if (key.startsWith(`${port}:`)) delete leds[key];
    leds[port] = led;
  }

  /** The sensor of the type on the port, or else the one without a port (like the gyro). */
  private findSensor(port: string, sensorType: string): Sensor | undefined {
    return (
      ownProp(ownProp(this.hardwareState.sensors, port), sensorType) ??
      ownProp(ownProp(this.hardwareState.sensors, 'NO_PORT'), sensorType)
    );
  }

  /** -1 for driving backward, 1 otherwise. */
  private driveDirectionSign(op: StackMachineInstruction): number {
    return String(op[C.DRIVE_DIRECTION]).toLowerCase() === C.BACKWARD ? -1 : 1;
  }

  /** Lets the program wait `ms`, after which the wheel motors stop; returns that it yields. */
  private stopWheelsAfter(ms: number, nowMs: number): boolean {
    return this.stopAfter([this.driveTrain.leftPort, this.driveTrain.rightPort], ms, nowMs);
  }

  /** Lets the program wait `ms`, after which the motors on `ports` stop; returns that it yields. */
  private stopAfter(ports: string[], ms: number, nowMs: number): boolean {
    this.waitUntilTimestamp = nowMs + Math.max(0, ms);
    this.stopAfterWait = ports;
    return true;
  }

  /** Motor rotation that moves a wheel of the drive train by `cm`. */
  private cmToMotorDegrees(cm: number): number {
    return (cm / (Math.PI * this.driveTrain.wheelDiameterCm)) * 360;
  }

  /**
   * Sets the power of both wheel motors and, with degrees, the rotation each one has to turn.
   * `reverse` (a negative distance or angle) inverts the powers. Returns whether execution yields.
   */
  private runWheels(
    powerLeft: number,
    powerRight: number,
    degreesLeft: number | undefined,
    degreesRight: number | undefined,
    reverse: boolean,
    regulatedMotors: boolean,
  ): boolean {
    const { leftPort, rightPort } = this.driveTrain;
    const sign = reverse ? -1 : 1;
    this.setMotorPower(leftPort, sign * powerLeft, regulatedMotors);
    this.setMotorPower(rightPort, sign * powerRight, regulatedMotors);
    if (degreesLeft === undefined || degreesRight === undefined) return false;
    const left = this.startMotorTarget(leftPort, degreesLeft);
    const right = this.startMotorTarget(rightPort, degreesRight);
    return left || right;
  }

  /** Lets the scene turn the motor by `degrees`; returns whether the program yields. */
  private startMotorTarget(port: string, degrees: number): boolean {
    const motor = this.motor(port);
    // A target that can never be reached stops the motor instead.
    if (degrees <= 0 || !motor.power) {
      this.setMotorPower(port, 0);
      return false;
    }
    motor.target = degrees;
    return true;
  }

  /** Sets the power of a motor, cancelling the target of an earlier motion block. */
  private setMotorPower(port: string, power: number, regulatedMotor = true): void {
    const motor = this.motor(port);
    motor.power = power;
    motor.regulated = regulatedMotor;
    delete motor.target;
    delete motor.coasting;
  }

  /** Stops a motor: braking at once, or floating, so that it runs out. */
  private stopMotor(port: string, op: StackMachineInstruction): void {
    if (op[C.MODE] !== C.FLOAT) {
      this.setMotorPower(port, 0);
      return;
    }
    const motor = this.motor(port);
    delete motor.target;
    if (motor.power) motor.coasting = true;
  }

  private motor(port: string): Motor {
    if (!isSafeMapKey(port)) return { angle: 0, power: 0 };
    return (
      ownProp(this.hardwareState.motors, port) ??
      (this.hardwareState.motors[port] = { angle: 0, power: 0 })
    );
  }

  /** Makes later readings of the sensor relative to its current values, or to that of `slot`. */
  private resetSensor(port: string, sensorType: string, slot?: string): void {
    const sensor = this.findSensor(port, sensorType);
    if (!sensor) return;
    const only =
      slot === undefined || slot.toUpperCase() === 'ALL' ? undefined : slot.toLowerCase();
    const numeric = Object.entries(sensor.values).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === 'number' && (only === undefined || entry[0] === only),
    );
    sensor.offsets = { ...sensor.offsets, ...Object.fromEntries(numeric) };
  }

  private evalExprOp(op: StackMachineInstruction): void {
    const kind = String(op[C.EXPR]);
    switch (kind) {
      case C.NUM_CONST:
      case C.BOOL_CONST:
      case C.STRING_CONST:
      case C.COLOR_CONST:
        this.stack.push(op[C.VALUE]);
        break;
      // Images take the size of the robot's matrix.
      case C.IMAGE_CONST: {
        const image = op[C.VALUE];
        const size = this.options.matrixDisplay;
        this.stack.push(size && isImage(image) ? fittedImage(image, size) : image);
        break;
      }
      case C.NULL_CONST:
        this.stack.push(null);
        break;
      case C.VAR:
        this.stack.push(this.vars.get(String(op[C.NAME])) ?? 0);
        break;
      case C.BINARY: {
        const right = this.stack.pop();
        const left = this.stack.pop();
        const binOp = String(op[C.OP]);
        switch (binOp) {
          case C.ADD:
            this.stack.push(Number(left) + Number(right));
            break;
          case C.MINUS:
            this.stack.push(Number(left) - Number(right));
            break;
          case C.MULTIPLY:
            this.stack.push(Number(left) * Number(right));
            break;
          case C.DIVIDE:
            if (Number(right) === 0) this.stack.push(0);
            else if (this.options.integersOnly) {
              this.stack.push(Math.floor(Number(left) / Number(right)));
            } else this.stack.push(Number(left) / Number(right));
            break;
          case C.MOD:
            this.stack.push(Number(left) % Number(right));
            break;
          case C.POWER:
            this.stack.push(Math.pow(Number(left), Number(right)));
            break;
          case C.EQ:
            this.stack.push(left === right);
            break;
          case C.NEQ:
            this.stack.push(left !== right);
            break;
          case C.LT:
            this.stack.push(Number(left) < Number(right));
            break;
          case C.LTE:
            this.stack.push(Number(left) <= Number(right));
            break;
          case C.GT:
            this.stack.push(Number(left) > Number(right));
            break;
          case C.GTE:
            this.stack.push(Number(left) >= Number(right));
            break;
          case C.AND:
            this.stack.push(Boolean(left) && Boolean(right));
            break;
          case C.OR:
            this.stack.push(Boolean(left) || Boolean(right));
            break;
          default:
            this.stack.push(0);
            break;
        }
        break;
      }
      case C.UNARY: {
        const val = this.stack.pop();
        if (op[C.OP] === C.NOT) {
          this.stack.push(!val);
        } else {
          this.stack.push(-Number(val));
        }
        break;
      }
      case C.RANDOM_INT: {
        const to = Math.floor(Number(this.stack.pop() ?? 100));
        const from = Math.ceil(Number(this.stack.pop() ?? 0));
        this.stack.push(Math.floor(Math.random() * (to - from + 1)) + from);
        break;
      }
      case C.RANDOM_DOUBLE:
        this.stack.push(Math.random());
        break;
      case C.CAST_STRING:
        this.stack.push(toText(this.stack.pop(), ''));
        break;
      case C.CAST_CHAR:
        this.stack.push(String.fromCharCode(Number(this.stack.pop() ?? 0)));
        break;
      case C.CAST_STRING_NUMBER:
        this.stack.push(Number.parseFloat(toText(this.stack.pop(), '')));
        break;
      case C.CAST_CHAR_NUMBER: {
        const index = Number(this.stack.pop() ?? 0);
        this.stack.push(toText(this.stack.pop(), '').charCodeAt(index));
        break;
      }
      case C.CREATE_LIST: {
        const count = Math.min(MAX_LIST_LENGTH, Math.max(0, Math.floor(Number(op[C.NUMBER] ?? 0))));
        const items: unknown[] = [];
        for (let i = 0; i < count; i++) {
          items.unshift(this.stack.pop());
        }
        this.stack.push(items);
        break;
      }
      case C.TEXT_JOIN: {
        const count = Math.min(MAX_LIST_LENGTH, Math.max(0, Math.floor(Number(op[C.NUMBER] ?? 0))));
        const parts: string[] = [];
        for (let i = 0; i < count; i++) {
          parts.unshift(toText(this.stack.pop(), ''));
        }
        this.stack.push(parts.join('').slice(0, MAX_STRING_LENGTH));
        break;
      }
      case C.NN_GETOUTPUTNEURON_VAL: {
        this.stack.push(this.hardwareState.neuralNetwork.values.get(String(op[C.NAME])) ?? 0);
        break;
      }
      case C.NN_GETWEIGHT: {
        const { network } = this.hardwareState.neuralNetwork;
        const weight = network && neuronWeight(network, String(op[C.FROM]), String(op[C.TO]));
        this.stack.push(weight ?? 0);
        break;
      }
      case C.NN_GETBIAS: {
        const { network } = this.hardwareState.neuralNetwork;
        this.stack.push((network && neuronBias(network, String(op[C.NAME]))) ?? 0);
        break;
      }
      case C.MATH_CONST: {
        const key = String(op[C.VALUE]);
        this.stack.push(Object.hasOwn(MATH_CONSTANTS, key) ? MATH_CONSTANTS[key] : 0);
        break;
      }
      case C.SINGLE_FUNCTION:
        this.stack.push(singleFunction(String(op[C.OP]), Number(this.stack.pop() ?? 0)));
        break;
      case C.MATH_PROP_FUNCT: {
        const prop = String(op[C.OP]);
        const divisor = prop === 'DIVISIBLE_BY' ? Number(this.stack.pop() ?? 1) : 0;
        this.stack.push(numberProperty(prop, Number(this.stack.pop() ?? 0), divisor));
        break;
      }
      case C.MATH_CONSTRAIN_FUNCTION: {
        const high = Number(this.stack.pop() ?? 0);
        const low = Number(this.stack.pop() ?? 0);
        this.stack.push(Math.min(Math.max(Number(this.stack.pop() ?? 0), low), high));
        break;
      }
      case C.MATH_ON_LIST: {
        const list = this.stack.pop();
        this.stack.push(Array.isArray(list) ? listFunction(String(op[C.OP]), list.map(Number)) : 0);
        break;
      }
      case C.RGB_COLOR_CONST: {
        const b = this.stack.pop();
        const g = this.stack.pop();
        const r = this.stack.pop();
        const hex = (v: unknown) =>
          Math.max(0, Math.min(255, Math.round(Number(v) || 0)))
            .toString(16)
            .padStart(2, '0');
        this.stack.push(`#${hex(r)}${hex(g)}${hex(b)}`);
        break;
      }
      case C.CREATE_LIST_REPEAT: {
        const count = Math.min(
          MAX_LIST_LENGTH,
          Math.max(0, Math.floor(Number(this.stack.pop() ?? 0))),
        );
        const item = this.stack.pop();
        this.stack.push(Array.from({ length: count }, () => item));
        break;
      }
      case C.LIST_LENGTH: {
        const list = this.stack.pop();
        this.stack.push(Array.isArray(list) ? list.length : 0);
        break;
      }
      case C.LIST_IS_EMPTY: {
        const list = this.stack.pop();
        this.stack.push(!Array.isArray(list) || list.length === 0);
        break;
      }
      case C.LIST_FIND_ITEM: {
        const item = this.stack.pop();
        const list = this.stack.pop();
        const find = op[C.POSITION] === C.LAST ? 'lastIndexOf' : 'indexOf';
        this.stack.push(Array.isArray(list) ? list[find](item) : -1);
        break;
      }
      case C.LIST_GET_INDEX: {
        const position = String(op[C.POSITION]);
        const index =
          position === C.FROM_START || position === C.FROM_END ? Number(this.stack.pop()) : 0;
        const list = this.stack.pop();
        if (!Array.isArray(list)) {
          this.stack.push(0);
          break;
        }
        const ix = listIndex(list, position, index);
        this.stack.push(list[ix]);
        if (String(op[C.OP]).toLowerCase() === C.GET_REMOVE) list.splice(ix, 1);
        break;
      }
      case C.LIST_GET_SUBLIST: {
        const positions = op[C.POSITION];
        const [from, to] = Array.isArray(positions) ? positions.map(String) : [];
        const toIndex = to === C.FROM_START || to === C.FROM_END ? Number(this.stack.pop()) : 0;
        const fromIndex =
          from === C.FROM_START || from === C.FROM_END ? Number(this.stack.pop()) : 0;
        const list = this.stack.pop();
        if (!Array.isArray(list) || from === undefined || to === undefined) {
          this.stack.push([]);
          break;
        }
        // Both ends are included.
        const start = listIndex(list, from, fromIndex);
        this.stack.push(list.slice(start, listIndex(list, to, toIndex) + 1));
        break;
      }
      default:
        this.stack.push(0);
        break;
    }
  }
}
