/**
 * The `spike` runtime of the Python generator: code for LEGO's SPIKE 3 firmware of SPIKE Prime
 * hubs. Everything that takes time is awaited in coroutines, also the user's functions.
 */
import type { ConfigurationModel, MatrixSize } from '@edulab/protocol';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import type { HelperCode } from './hub_hardware.js';
import { SpikeHubHardware } from './hub_hardware.js';
import { SPIKE_COLOURS } from './colour_names.js';

/** Converts an expression to Python. */
type EmitExpr = (expr: NepoExpr) => string;

type SensorExpr = Extract<NepoExpr, { kind: 'SensorExpr' }>;

/** The sensor types the runtime reads. */
const SPIKE_SENSOR_TYPES: readonly string[] = [
  'ULTRASONIC',
  'COLOR',
  'TOUCH',
  'GYRO',
  'ENCODER',
  'GESTURE',
  'TIMER',
  'KEYS',
];

/** Whether the firmware can read the sensor in its mode. */
export function spikeSupportsSensor({ sensorType, mode }: SensorExpr): boolean {
  // The colour sensor only measures the light it reflects.
  if (sensorType === 'COLOR' && mode === 'AMBIENTLIGHT') return false;
  return SPIKE_SENSOR_TYPES.includes(sensorType);
}

/** The firmware's modules that programs import. */
const MODULES = [
  'color',
  'color_sensor',
  'distance_sensor',
  'force_sensor',
  'math',
  'motor',
  'motor_pair',
  'random',
  'runloop',
  'time',
] as const;

/** The parts of the firmware's `hub` module that programs import. */
const HUB_MODULES = ['button', 'light', 'light_matrix', 'motion_sensor', 'port', 'sound'] as const;

type SpikeModule = (typeof MODULES)[number] | (typeof HUB_MODULES)[number];

/** Helper functions of the generated code. */
export type SpikeHelper =
  | 'Timer'
  | 'wait'
  | 'velocity'
  | 'drive_curve'
  | 'drive_straight'
  | 'turn'
  | 'tank_power'
  | 'drive_power'
  | 'run_for_degrees'
  | 'run_for_time'
  | 'reset_encoder'
  | 'get_degrees'
  | 'stop_motors'
  | 'beep'
  | 'get_distance'
  | 'set_status_light'
  | 'show_characters'
  | 'show_text'
  | 'show_animation'
  | 'set_pixel'
  | 'get_pixel'
  | 'invert_image'
  | 'shift_image';

interface SpikeHelperCode extends HelperCode<SpikeHelper> {
  /** The modules the helper calls. */
  modules?: SpikeModule[];
}

/** The shortest tone in ms, as the firmware waits forever for shorter ones. */
const MIN_BEEP_MS = 20;

/** The helpers' code, emitted in this order. */
const SPIKE_HELPERS: Record<SpikeHelper, SpikeHelperCode> = {
  Timer: {
    code: `class Timer:
    def __init__(self):
        self.reset()

    def reset(self):
        self.start = time.ticks_ms()

    def now(self):
        return time.ticks_diff(time.ticks_ms(), self.start)`,
    modules: ['time'],
  },
  // Waiting for 0 ms never ends.
  wait: {
    code: `async def wait(duration):
    if duration >= 1:
        await runloop.sleep_ms(int(duration))`,
  },
  velocity: {
    // Degrees per second, close to the top speed of the motors, as in the simulation.
    code: `def velocity(percent):
    return int(min(max(percent, -100), 100) * 10)`,
  },
  // Both wheels cover the distance on average, each turning in proportion to its speed, as in the
  // simulation. The firmware counts the degrees of the faster wheel.
  drive_curve: {
    code: `async def drive_curve(distance, left, right):
    left, right = velocity(left), velocity(right)
    if distance < 0:
        distance, left, right = -distance, -left, -right
    fastest = max(abs(left), abs(right))
    if fastest > 0:
        mean = (abs(left) + abs(right)) / 2
        degrees = distance / (math.pi * WHEEL_DIAMETER) * 360 * fastest / mean
        await motor_pair.move_tank_for_degrees(motor_pair.PAIR_1, round(degrees), left, right)`,
    uses: ['velocity'],
    modules: ['motor_pair'],
  },
  drive_straight: {
    code: `async def drive_straight(distance, speed):
    await drive_curve(distance, speed, speed)`,
    uses: ['drive_curve'],
  },
  // On the spot, each wheel moves along a circle with the track width as diameter.
  turn: {
    code: `async def turn(angle, speed):
    await drive_curve(angle / 360 * math.pi * TRACKWIDTH, speed, -speed)`,
    uses: ['drive_curve'],
  },
  // The left motor is mounted the other way round.
  tank_power: {
    code: `def tank_power(left, right):
    motor.set_duty_cycle(LEFT_MOTOR, -velocity(left) * 10)
    motor.set_duty_cycle(RIGHT_MOTOR, velocity(right) * 10)`,
    uses: ['velocity'],
    modules: ['motor'],
  },
  drive_power: {
    code: `def drive_power(speed, steering):
    tank_power(-speed if steering < 0 else speed, -speed if steering > 0 else speed)`,
    uses: ['tank_power'],
  },
  // Negative degrees or times turn the motor the other way.
  run_for_degrees: {
    code: `async def run_for_degrees(motor_port, degrees, speed):
    await motor.run_for_degrees(motor_port, round(degrees), velocity(speed))`,
    uses: ['velocity'],
    modules: ['motor'],
  },
  run_for_time: {
    code: `async def run_for_time(motor_port, duration, speed):
    await motor.run_for_time(motor_port, round(abs(duration)), velocity(speed if duration > 0 else -speed))`,
    uses: ['velocity'],
    modules: ['motor'],
  },
  // The firmware's own reset would stop the motor.
  reset_encoder: {
    code: `encoder_start = {}

def reset_encoder(motor_port):
    encoder_start[motor_port] = motor.relative_position(motor_port)`,
    modules: ['motor'],
  },
  get_degrees: {
    code: `def get_degrees(motor_port):
    return motor.relative_position(motor_port) - encoder_start[motor_port]`,
    uses: ['reset_encoder'],
  },
  // A motor that isn't connected can't be stopped.
  stop_motors: {
    code: `def stop_motors(*ports):
    for motor_port in ports:
        try:
            motor.stop(motor_port, stop=motor.COAST)
        except OSError:
            pass`,
    modules: ['motor'],
  },
  // Tones of less than about 12 ms never end.
  beep: {
    code: `async def beep(frequency, duration):
    if duration >= 1:
        await sound.beep(int(frequency), max(int(duration), ${MIN_BEEP_MS}))`,
    modules: ['sound'],
  },
  get_distance: {
    // Nothing in range is reported as 999 cm, as in the legacy lab.
    code: `def get_distance(sensor_port):
    distance = distance_sensor.distance(sensor_port)
    return 999 if distance < 0 else round(distance / 10)`,
    modules: ['distance_sensor'],
  },
  set_status_light: {
    code: `def set_status_light(value):
    light.color(light.POWER, color.BLACK if value == color.UNKNOWN else value)`,
    modules: ['color', 'light'],
  },
  // Writing a single character doesn't take time.
  show_characters: {
    code: `async def show_characters(text):
    for character in text:
        light_matrix.write(character)
        await runloop.sleep_ms(400)`,
  },
  // Writing an empty text never ends.
  show_text: {
    code: `async def show_text(text):
    if len(text) > 1:
        await light_matrix.write(text)
    else:
        await show_characters(text)`,
    uses: ['show_characters'],
  },
  show_animation: {
    code: `async def show_animation(images):
    for image in images:
        light_matrix.show(image)
        await runloop.sleep_ms(400)`,
  },
  // Blocks use brightness 0 to 9, the hub percent: LEDs outside the display are ignored and read
  // as off, halves round up (Python's `round` rounds to even), as in the simulation. `{columns}`,
  // `{rows}` and `{shift}` stand for the matrix's size (`sizedMatrixCode`).
  set_pixel: {
    code: `def set_pixel(x, y, brightness):
    x, y = int(x), int(y)
    if 0 <= x < {columns} and 0 <= y < {rows}:
        light_matrix.set_pixel(x, y, int(min(max(brightness, 0), 9) + 0.5) * 100 // 9)`,
  },
  get_pixel: {
    code: `def get_pixel(x, y):
    x, y = int(x), int(y)
    return int(light_matrix.get_pixel(x, y) * 9 / 100 + 0.5) if 0 <= x < {columns} and 0 <= y < {rows} else 0`,
  },
  // Images are lists of brightnesses in percent, row by row.
  invert_image: {
    code: `def invert_image(image):
    return [100 - brightness for brightness in image]`,
  },
  // Halves round up and negative counts shift the other way, as in the simulation.
  shift_image: {
    code: `def shift_image(image, direction, count):
    count = math.floor(min(max(count, -{shift}), {shift}) + 0.5)
    dx, dy = {'up': (0, -count), 'down': (0, count), 'left': (-count, 0), 'right': (count, 0)}[direction]
    def level(x, y):
        return image[{columns} * y + x] if 0 <= x < {columns} and 0 <= y < {rows} else 0
    return [level(x - dx, y - dy) for y in range({rows}) for x in range({columns})]`,
  },
};

/** The faces of the hub that point up for each gesture; left and right are swapped. */
const UP_FACES: Readonly<Record<string, string>> = {
  FRONT: 'TOP',
  BACK: 'BOTTOM',
  UP: 'BACK',
  DOWN: 'FRONT',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

/** The gestures as the motion sensor names them. */
const GESTURES: Readonly<Record<string, string>> = {
  SHAKE: 'SHAKEN',
  FREEFALL: 'FALLING',
};

/** The index of the angle and of the rate about each axis in the motion sensor's readings. */
const MOTION_AXES: Readonly<Record<string, { angle: number; rate: number }>> = {
  X: { angle: 1, rate: 1 },
  Y: { angle: 2, rate: 0 },
  Z: { angle: 0, rate: 2 },
};

/** What a program uses of the hub, and the SPIKE 3 code that sets it up. */
export class SpikeHardware extends SpikeHubHardware<SpikeHelper> {
  /** The modules the program imports, besides those of the generic code and `main`. */
  private readonly modules = new Set<SpikeModule>(['math', 'random', 'runloop', 'light_matrix']);
  /** The ports of the motors whose encoders the program uses. */
  private readonly encoders = new Set<string>();

  constructor(program: NepoProgram, config: ConfigurationModel, matrix: MatrixSize) {
    super(program, config, SPIKE_HELPERS, matrix);
    if (this.usesButtons) this.modules.add('button');
  }

  override use(helper: SpikeHelper): string {
    for (const module of SPIKE_HELPERS[helper].modules ?? []) this.modules.add(module);
    return super.use(helper);
  }

  /** Records that the code uses the module. */
  module(name: SpikeModule): string {
    this.modules.add(name);
    return name;
  }

  /** The port of a motor or sensor as the firmware names it. */
  portOf(name: string): string {
    return `${this.module('port')}.${this.port(name)}`;
  }

  /** The imports of the generated program, once all of its other code is generated. */
  importLines(): string[] {
    const used = (names: readonly SpikeModule[]) => names.filter((name) => this.modules.has(name));
    return [
      ...used(MODULES).map((name) => `import ${name}`),
      `from hub import ${used(HUB_MODULES).join(', ')}`,
    ];
  }

  /** The drive's constants, before the helpers that drive. */
  setupLines(): string[] {
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    if (!drive) return [];
    this.module('port');
    return [
      `WHEEL_DIAMETER = ${this.wheelDiameterCm()}`,
      `TRACKWIDTH = ${this.trackWidthCm()}`,
      `LEFT_MOTOR = port.${drive.left}`,
      `RIGHT_MOTOR = port.${drive.right}`,
    ];
  }

  /** The port of a motor whose encoder the program uses. */
  encoder(name: string): string {
    const port = this.portOf(name);
    this.encoders.add(port);
    return port;
  }

  /** The timers, after their class. */
  timerLines(): string[] {
    return [...this.timers].map((timer) => `${this.timer(timer)} = ${this.use('Timer')}()`);
  }

  /**
   * Sets up the motors and runs the program: on an error, e.g. a missing motor, the hub shows a sad
   * face and the error ends the program. Motors and sounds are stopped at the end, as they would go
   * on, also after the user stopped the program.
   */
  mainLines(): string[] {
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    const motors = new Set(this.usedMotors().map((name) => this.portOf(name)));
    if (drive) for (const port of [drive.left, drive.right]) motors.add(`port.${port}`);
    if (drive) this.module('motor_pair');
    const setup = [
      ...(drive
        ? [
            // The pair outlives a program, and paired motors can't be paired again.
            '        motor_pair.unpair(motor_pair.PAIR_1)',
            '        motor_pair.pair(motor_pair.PAIR_1, LEFT_MOTOR, RIGHT_MOTOR)',
          ]
        : []),
      ...[...this.encoders].map((port) => `        ${this.use('reset_encoder')}(${port})`),
    ];
    const cleanup = [
      ...(motors.size > 0 ? [`    ${this.use('stop_motors')}(${[...motors].join(', ')})`] : []),
      ...(this.usesSpeaker ? ['    sound.stop()'] : []),
    ];
    return [
      'async def main():',
      '    try:',
      ...setup,
      '        await run()',
      '    except Exception:',
      '        light_matrix.show_image(light_matrix.IMAGE_SAD)',
      '        raise',
      '',
      ...(cleanup.length > 0
        ? ['try:', '    runloop.run(main())', 'finally:', ...cleanup]
        : ['runloop.run(main())']),
    ];
  }
}

/** A colour constant of the firmware's `color` module. */
export function spikeColour(hexValue: string, hardware: SpikeHardware): string {
  hardware.module('color');
  return SPIKE_COLOURS[hexValue.toUpperCase()] ?? 'color.UNKNOWN';
}

/** An image as a list of brightnesses in percent, row by row; the image's are 0 to 9. */
export function spikeImage(grid: number[][]): string {
  return `[${grid.flatMap((row) => row.map((v) => Math.round((v * 100) / 9))).join(', ')}]`;
}

/** The code that reads the sensor, or `undefined` for sensors the runtime doesn't have. */
export function spikeSensor(expr: SensorExpr, hardware: SpikeHardware): string | undefined {
  const { mode, port } = expr;
  switch (expr.sensorType) {
    case 'ULTRASONIC':
      return `${hardware.use('get_distance')}(${hardware.portOf(port)})`;
    case 'COLOR': {
      const read = (value: string) =>
        `${hardware.module('color_sensor')}.${value}(${hardware.portOf(port)})`;
      // The channels go up to 1024; they are read in percent.
      switch (mode) {
        case 'LIGHT':
          return read('reflection');
        // Reported by validation, see `spikeSupportsSensor`.
        case 'AMBIENTLIGHT':
          return '0';
        case 'REDCHANNEL':
          return `(${read('rgbi')}[0] / 10.24)`;
        case 'GREENCHANNEL':
          return `(${read('rgbi')}[1] / 10.24)`;
        case 'BLUECHANNEL':
          return `(${read('rgbi')}[2] / 10.24)`;
        case 'RGB':
          return `[int(v / 10.24) for v in ${read('rgbi')}[:3]]`;
        default:
          return read('color');
      }
    }
    case 'TOUCH': {
      // The sensor measures up to 10 N, in tenths of a newton, which are percent.
      const value = mode === 'FORCE' ? 'force' : 'pressed';
      return `${hardware.module('force_sensor')}.${value}(${hardware.portOf(port)})`;
    }
    case 'GYRO': {
      const slotKey = expr.slot ?? 'Z';
      const axis = Object.hasOwn(MOTION_AXES, slotKey) ? MOTION_AXES[slotKey] : MOTION_AXES.Z;
      const sensor = hardware.module('motion_sensor');
      const value =
        mode === 'RATE' ? `angular_velocity(False)[${axis.rate}]` : `tilt_angles()[${axis.angle}]`;
      // Tenths of a degree, in the opposite direction, e.g. turns to the left as positive.
      return `(-${sensor}.${value} / 10)`;
    }
    case 'ENCODER': {
      const degrees = `${hardware.use('get_degrees')}(${hardware.encoder(port)})`;
      if (mode.startsWith('ROTATION')) return `(${degrees} / 360)`;
      if (mode === 'DISTANCE') {
        return `(${degrees} / 360 * math.pi * ${hardware.wheelDiameterCm()})`;
      }
      return degrees;
    }
    case 'GESTURE': {
      const sensor = hardware.module('motion_sensor');
      const face = UP_FACES[mode];
      if (face) return `(${sensor}.up_face() == motion_sensor.${face})`;
      const gesture = GESTURES[mode];
      if (gesture) return `(${sensor}.gesture() == motion_sensor.${gesture})`;
      // Two quick taps only count as a double tap.
      return `(${sensor}.gesture() in (motion_sensor.TAPPED, motion_sensor.DOUBLE_TAPPED))`;
    }
    case 'TIMER':
      return `${hardware.timer(port)}.now()`;
    default:
      return undefined;
  }
}

/** Whether the expression is a number of at least `min`. */
function isAtLeast(expr: NepoExpr, min: number): boolean {
  return expr.kind === 'NumConst' && expr.value >= min;
}

/**
 * The code of a statement that the runtime implements differently from the other Python
 * runtimes, in lines; `null` for no code, `undefined` if the generic code fits.
 */
export function spikeStatement(
  stmt: NepoStmt,
  hardware: SpikeHardware,
  emitExpr: EmitExpr,
): string[] | null | undefined {
  const velocity = (expr: NepoExpr, sign = '') =>
    `${sign}${hardware.use('velocity')}(${emitExpr(expr)})`;
  /** The value as the integer that the firmware's functions take. */
  const integer = (expr: NepoExpr) =>
    expr.kind === 'NumConst' && Number.isInteger(expr.value)
      ? String(expr.value)
      : `int(${emitExpr(expr)})`;
  const hasDrive = hardware.driveMotors() !== undefined;
  // Motor blocks without a regulation setting are regulated.
  const regulated = (node: { regulated?: boolean }) => node.regulated ?? true;
  const negated = (expr: NepoExpr, negate: boolean) =>
    negate ? `-(${emitExpr(expr)})` : emitExpr(expr);
  const stopMode = (mode: 'FLOAT' | 'NONFLOAT' | undefined) =>
    `${hardware.module('motor')}.${mode === 'NONFLOAT' ? 'BRAKE' : 'COAST'}`;
  switch (stmt.kind) {
    case 'WaitTimeStmt':
      return isAtLeast(stmt.durationMs, 1)
        ? [`await runloop.sleep_ms(${integer(stmt.durationMs)})`]
        : [`await ${hardware.use('wait')}(${emitExpr(stmt.durationMs)})`];
    case 'DriveActionStmt': {
      if (!hasDrive) return null;
      const backward = stmt.direction === 'BACKWARD';
      if (stmt.distance) {
        const speed = negated(stmt.speed, backward);
        return [`await ${hardware.use('drive_straight')}(${emitExpr(stmt.distance)}, ${speed})`];
      }
      return regulated(stmt)
        ? [
            `motor_pair.move(motor_pair.PAIR_1, 0, velocity=${velocity(stmt.speed, backward ? '-' : '')})`,
          ]
        : [`${hardware.use('drive_power')}(${negated(stmt.speed, backward)}, 0)`];
    }
    case 'TurnActionStmt': {
      if (!hasDrive) return null;
      const left = stmt.direction === 'LEFT';
      if (stmt.angle) {
        const speed = negated(stmt.speed, left);
        return [`await ${hardware.use('turn')}(${emitExpr(stmt.angle)}, ${speed})`];
      }
      const steering = left ? -100 : 100;
      return regulated(stmt)
        ? [`motor_pair.move(motor_pair.PAIR_1, ${steering}, velocity=${velocity(stmt.speed)})`]
        : [`${hardware.use('drive_power')}(${emitExpr(stmt.speed)}, ${steering})`];
    }
    case 'CurveActionStmt': {
      if (!hasDrive) return null;
      const backward = stmt.direction === 'BACKWARD';
      const left = negated(stmt.speedLeft, backward);
      const right = negated(stmt.speedRight, backward);
      if (stmt.distance) {
        return [
          `await ${hardware.use('drive_curve')}(${emitExpr(stmt.distance)}, ${left}, ${right})`,
        ];
      }
      if (!regulated(stmt)) return [`${hardware.use('tank_power')}(${left}, ${right})`];
      const sign = backward ? '-' : '';
      return [
        `motor_pair.move_tank(motor_pair.PAIR_1, ${velocity(stmt.speedLeft, sign)}, ${velocity(stmt.speedRight, sign)})`,
      ];
    }
    case 'StopDriveStmt':
      return hasDrive ? [`motor_pair.stop(motor_pair.PAIR_1, stop=${stopMode(stmt.mode)})`] : null;
    case 'MotorOnActionStmt': {
      const port = hardware.portOf(stmt.port);
      if (!stmt.durationValue) {
        const motor = hardware.module('motor');
        return regulated(stmt)
          ? [`${motor}.run(${port}, ${velocity(stmt.speed)})`]
          : [`${motor}.set_duty_cycle(${port}, ${velocity(stmt.speed)} * 10)`];
      }
      const value = emitExpr(stmt.durationValue);
      const speed = emitExpr(stmt.speed);
      switch (stmt.durationMode) {
        case 'DEGREE':
          return [`await ${hardware.use('run_for_degrees')}(${port}, ${value}, ${speed})`];
        case 'MILLISECONDS':
          return [`await ${hardware.use('run_for_time')}(${port}, ${value}, ${speed})`];
        default:
          return [`await ${hardware.use('run_for_degrees')}(${port}, 360 * ${value}, ${speed})`];
      }
    }
    case 'MotorStopActionStmt':
      return [
        `${hardware.module('motor')}.stop(${hardware.portOf(stmt.port)}, stop=${stopMode(stmt.mode)})`,
      ];
    case 'SensorResetStmt':
      switch (stmt.sensorType) {
        case 'TIMER':
          return [`${hardware.timer(stmt.port)}.reset()`];
        case 'ENCODER':
          return [`${hardware.use('reset_encoder')}(${hardware.encoder(stmt.port)})`];
        case 'GYRO':
          return [`${hardware.module('motion_sensor')}.reset_yaw(0)`];
        default:
          return null;
      }
    case 'DisplayTextActionStmt':
      if (stmt.mode === 'CHARACTER') {
        return [`await ${hardware.use('show_characters')}(str(${emitExpr(stmt.text)}))`];
      }
      if (stmt.text.kind === 'StringConst' && stmt.text.value.length > 1) {
        return [`await light_matrix.write(${emitExpr(stmt.text)})`];
      }
      return [`await ${hardware.use('show_text')}(str(${emitExpr(stmt.text)}))`];
    case 'DisplayImageActionStmt':
      return stmt.mode === 'ANIMATION'
        ? [`await ${hardware.use('show_animation')}(${emitExpr(stmt.image)})`]
        : [`light_matrix.show(${emitExpr(stmt.image)})`];
    case 'ClearDisplayActionStmt':
      return ['light_matrix.clear()'];
    case 'DisplaySetPixelActionStmt':
      return [
        `${hardware.use('set_pixel')}(${emitExpr(stmt.x)}, ${emitExpr(stmt.y)}, ${emitExpr(stmt.brightness)})`,
      ];
    case 'LedOnActionStmt':
      hardware.module('color');
      return [
        `${hardware.use('set_status_light')}(${stmt.color ? emitExpr(stmt.color) : 'color.WHITE'})`,
      ];
    case 'LedOffActionStmt':
      hardware.module('color');
      return [`${hardware.module('light')}.color(light.POWER, color.BLACK)`];
    case 'ToneActionStmt':
      return isAtLeast(stmt.duration, MIN_BEEP_MS)
        ? [
            `await ${hardware.module('sound')}.beep(${integer(stmt.frequency)}, ${integer(stmt.duration)})`,
          ]
        : [
            `await ${hardware.use('beep')}(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)})`,
          ];
    case 'PlayNoteActionStmt':
      return [
        `await ${hardware.module('sound')}.beep(${Math.round(stmt.frequency)}, ${Math.max(stmt.duration, MIN_BEEP_MS)})`,
      ];
    default:
      return undefined;
  }
}
