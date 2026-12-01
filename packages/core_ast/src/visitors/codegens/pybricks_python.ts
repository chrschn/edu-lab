/**
 * The `pybricks` runtime of the Python generator: code for hubs with Pybricks firmware, ported
 * from the legacy lab's `SpikePybricksPythonVisitor` and its helper methods.
 */
import type { ComponentType, ConfigurationModel, MatrixSize } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import type { HelperCode } from './hub_hardware.js';
import { SpikeHubHardware } from './hub_hardware.js';
import { PYBRICKS_COLOURS } from './colour_names.js';

/** Converts an expression to Python. */
type EmitExpr = (expr: NepoExpr) => string;

/** The sensor types the runtime reads. */
export const PYBRICKS_SENSOR_TYPES: readonly string[] = [
  'ULTRASONIC',
  'COLOR',
  'TOUCH',
  'GYRO',
  'ENCODER',
  'GESTURE',
  'TIMER',
  'KEYS',
];

/** Helper functions of the generated code. */
export type PybricksHelper =
  | 'circle_circumference'
  | 'get_deg_sec_from_percent'
  | 'deg_sec_to_mm_sec'
  | 'diff_drive'
  | 'drive_straight'
  | 'tank_drive_dist'
  | 'turn_for'
  | 'get_acceleration'
  | 'is_free_fall'
  | 'is_tapped'
  | 'is_shaken'
  | 'show_animation'
  | 'set_pixel'
  | 'screen'
  | 'get_pixel'
  | 'invert_image'
  | 'shift_image'
  | 'get_color'
  | 'hub_light_on'
  | 'display_text'
  | 'get_dist'
  | 'hsv2rgb';

/** The helpers' code and the helpers each one calls; they are emitted in this order. */
const PYBRICKS_HELPERS: Record<PybricksHelper, HelperCode<PybricksHelper>> = {
  circle_circumference: {
    code: `def circle_circumference(diameter):
    return math.pi * diameter`,
  },
  get_deg_sec_from_percent: {
    // The SPIKE motors turn at up to 810 °/s (`percent` is clamped to ±100).
    code: `def get_deg_sec_from_percent(percent):
    percent = min(max(percent, -100), 100)
    return int(810.0 * (percent / 100.0))`,
  },
  deg_sec_to_mm_sec: {
    uses: ['circle_circumference'],
    code: `def deg_sec_to_mm_sec(deg_sec):
    return (deg_sec / 360) * circle_circumference(WHEEL_DIAMETER)`,
  },
  diff_drive: {
    uses: ['get_deg_sec_from_percent'],
    code: `def diff_drive(left_speed, right_speed, regulated):
    if regulated:
        left_motor.run(get_deg_sec_from_percent(left_speed))
        right_motor.run(get_deg_sec_from_percent(right_speed))
    else:
        left_motor.dc(left_speed)
        right_motor.dc(right_speed)`,
  },
  drive_straight: {
    uses: ['get_deg_sec_from_percent', 'deg_sec_to_mm_sec'],
    // Speeds near 0 would never arrive, so they are raised to 1.5 %.
    code: `def drive_straight(speed, dist):
    if speed == 0 or dist == 0:
        return
    if abs(speed) < 1.5:
        speed = (abs(speed) / speed) * 1.5
    drive_base.settings(straight_speed=abs(deg_sec_to_mm_sec(get_deg_sec_from_percent(speed))))
    drive_base.straight((abs(speed) / speed) * dist * 10)`,
  },
  tank_drive_dist: {
    uses: ['get_deg_sec_from_percent', 'deg_sec_to_mm_sec', 'circle_circumference'],
    code: `def tank_drive_dist(dist, left_speed, right_speed):
    near_zero = 0.5
    # Speeds that cancel out drive no distance.
    if abs(dist) < near_zero or abs(left_speed + right_speed) < near_zero:
        return
    if abs(left_speed - right_speed) < near_zero:
        drive_straight(left_speed, dist)
        return
    sign = abs(dist) / dist
    dist = abs(dist) * 10
    deg_sec_left = get_deg_sec_from_percent(left_speed)
    deg_sec_right = get_deg_sec_from_percent(right_speed)
    speed_left = deg_sec_to_mm_sec(deg_sec_left)
    speed_right = deg_sec_to_mm_sec(deg_sec_right)
    # The faster wheel drives the outer circle.
    if abs(deg_sec_right) > abs(deg_sec_left):
        radius = (TRACKWIDTH / 2.0) * ((speed_left + speed_right) / (speed_right - speed_left))
        left_circle = circle_circumference(radius - TRACKWIDTH / 2)
        right_circle = circle_circumference(radius + TRACKWIDTH / 2)
    else:
        radius = (TRACKWIDTH / 2.0) * ((speed_left + speed_right) / (speed_left - speed_right))
        left_circle = circle_circumference(radius + TRACKWIDTH / 2)
        right_circle = circle_circumference(radius - TRACKWIDTH / 2)
    share = dist / circle_circumference(radius)
    angle_left = share * left_circle / circle_circumference(WHEEL_DIAMETER) * 360
    angle_right = share * right_circle / circle_circumference(WHEEL_DIAMETER) * 360
    left_motor.run_angle(deg_sec_left or 1, sign * abs(angle_left), wait=False)
    right_motor.run_angle(deg_sec_right or 1, sign * abs(angle_right), wait=False)
    while not (left_motor.done() and right_motor.done()):
        wait(10)`,
  },
  turn_for: {
    uses: ['get_deg_sec_from_percent'],
    code: `def turn_for(power, degrees, direction):
    if power == 0 or degrees == 0:
        return
    sign = abs(power) / power
    turn_rate = abs(get_deg_sec_from_percent(power) * WHEEL_DIAMETER / TRACKWIDTH)
    drive_base.settings(turn_rate=max(turn_rate, 5))
    drive_base.turn(sign * degrees * direction)`,
  },
  get_acceleration: {
    code: `def get_acceleration():
    x, y, z = hub.imu.acceleration()
    return math.sqrt(x ** 2 + y ** 2 + z ** 2)`,
  },
  is_free_fall: {
    uses: ['get_acceleration'],
    // In free fall the hub measures almost no acceleration (mm/s²).
    code: `def is_free_fall():
    start = _gesture_watch.time()
    while _gesture_watch.time() - start < 333:
        if get_acceleration() < 350:
            return True
    return False`,
  },
  is_tapped: {
    // A tap is a sudden change against the low-pass filtered acceleration.
    code: `def is_tapped(threshold=5000):
    low_pass = hub.imu.acceleration()
    start = _gesture_watch.time()
    while _gesture_watch.time() - start < 333:
        a = hub.imu.acceleration()
        low_pass = [(low_pass[i] + a[i]) / 2 for i in range(3)]
        delta = [a[i] - low_pass[i] for i in range(3)]
        if math.sqrt(delta[0] ** 2 + delta[1] ** 2 + delta[2] ** 2) > threshold:
            return True
    wait(20)
    return False`,
  },
  is_shaken: {
    uses: ['is_tapped'],
    code: `def is_shaken():
    taps = 0
    while is_tapped(1000):
        taps += 1
        wait(75)
        if taps >= 10:
            return True
    return False`,
  },
  show_animation: {
    code: `def show_animation(images):
    hub.display.animate(images, 500)
    wait(500 * len(images) - 10)
    hub.display.icon(images[-1])`,
  },
  // Blocks use brightness 0 to 9, the hub percent and the row first; LEDs outside it are ignored.
  // `{columns}`, `{rows}` and `{shift}` stand for the matrix's size (`sizedMatrixCode`).
  set_pixel: {
    code: `def set_pixel(x, y, brightness):
    x, y = int(x), int(y)
    if 0 <= x < {columns} and 0 <= y < {rows}:
        hub.display.pixel(y, x, int(min(max(brightness, 0), 9) + 0.5) * 100 // 9)`,
  },
  // The display can't be read, so a program that reads pixels shows everything through `screen`.
  screen: {
    code: `class Screen:
    def __init__(self, display):
        self.display = display
        self.levels = [[0] * {columns} for _ in range({rows})]

    def set_levels(self, level_at):
        for row in range({rows}):
            for column in range({columns}):
                self.levels[row][column] = level_at(row, column)

    def icon(self, matrix):
        self.display.icon(matrix)
        self.set_levels(lambda row, column: int(matrix[row, column] * 9 / 100 + 0.5))

    def pixel(self, row, column, brightness):
        self.display.pixel(row, column, brightness)
        self.levels[row][column] = int(brightness * 9 / 100 + 0.5)

    def off(self):
        self.display.off()
        self.set_levels(lambda row, column: 0)

    # The text scrolls by and leaves the display dark.
    def text(self, text):
        self.display.text(text)
        self.set_levels(lambda row, column: 0)

    # Shows the images in a loop; \`show_animation\` ends with the last one.
    def animate(self, matrices, interval):
        self.display.animate(matrices, interval)


screen = Screen(hub.display)`,
  },
  get_pixel: {
    code: `def get_pixel(x, y):
    x, y = int(x), int(y)
    return screen.levels[y][x] if 0 <= x < {columns} and 0 <= y < {rows} else 0`,
    uses: ['screen'],
  },
  // Images are matrices of percent, by row and column.
  invert_image: {
    code: `def invert_image(image):
    return Matrix([[100 - image[y, x] for x in range({columns})] for y in range({rows})])`,
  },
  // Halves round up and negative counts shift the other way, as in the simulation.
  shift_image: {
    code: `def shift_image(image, direction, count):
    count = math.floor(min(max(count, -{shift}), {shift}) + 0.5)
    dx, dy = {'up': (0, -count), 'down': (0, count), 'left': (-count, 0), 'right': (count, 0)}[direction]
    def level(x, y):
        return image[y, x] if 0 <= x < {columns} and 0 <= y < {rows} else 0
    return Matrix([[level(x - dx, y - dy) for x in range({columns})] for y in range({rows})])`,
  },
  get_color: {
    // Colours whose hue is far from the measured one are none, dim greys are black.
    code: `def get_color(color_sensor):
    hsv = color_sensor.hsv()
    color = color_sensor.color()
    if color == Color.BLACK or color == Color.NONE:
        if hsv.v > 5 or hsv.s > 10:
            return Color.BLACK
    elif abs(abs(hsv.h) - abs(color.h)) % 330 < 30 or color == Color.WHITE:
        return color
    return Color.NONE`,
  },
  hub_light_on: {
    code: `def hub_light_on(color):
    if color == Color.BLACK or color == Color.NONE:
        hub.light.on(Color(0, 0, 0))
    elif color == Color.WHITE:
        hub.light.on(Color(0, 0, 100))
    else:
        hub.light.on(Color(color.h, 100, 100))`,
  },
  display_text: {
    // The display shows no characters outside printable ASCII.
    code: `def display_text(text):
    hub.display.text("".join(c if 33 <= ord(c) <= 125 else "?" for c in text))`,
  },
  get_dist: {
    // The sensor measures up to 2 m; farther is reported as 999 cm, as in the legacy lab.
    code: `def get_dist(distance_sensor):
    dist = distance_sensor.distance() / 10
    return 999 if dist >= 200 else int(dist)`,
  },
  hsv2rgb: {
    code: `def hsv2rgb(color):
    h = float(color.h)
    s = color.s / 100.0
    v = color.v / 100.0
    c = v * s
    x = c * (1 - abs(((h / 60.0) % 2) - 1))
    m = v - c
    if h < 60:
        rgb = (c, x, 0)
    elif h < 120:
        rgb = (x, c, 0)
    elif h < 180:
        rgb = (0, c, x)
    elif h < 240:
        rgb = (0, x, c)
    elif h < 300:
        rgb = (x, 0, c)
    else:
        rgb = (c, 0, x)
    return [(n + m) * 255 for n in rgb]`,
  },
};

/** The hub's sad face, shown when the program fails. */
const SAD_FACE =
  'Matrix([[0, 0, 0, 0, 0], [0, 100, 0, 100, 0], [0, 0, 0, 0, 0], [0, 100, 100, 100, 0], [100, 0, 0, 0, 100]])';

/** The helpers that show something on the display. */
const DISPLAY_HELPERS = [
  'show_animation',
  'set_pixel',
  'display_text',
] as const satisfies readonly PybricksHelper[];

/** The helpers of a program that reads pixels: they show everything through `screen`. */
function screenHelpers(): Record<PybricksHelper, HelperCode<PybricksHelper>> {
  const helpers = { ...PYBRICKS_HELPERS };
  for (const name of DISPLAY_HELPERS) {
    helpers[name] = {
      code: helpers[name].code.replaceAll('hub.display.', 'screen.'),
      uses: ['screen'],
    };
  }
  return helpers;
}

/** Whether the program reads the brightness of pixels of the display. */
function readsPixels(program: NepoProgram): boolean {
  let reads = false;
  forEachNode(program, (node) => {
    if (node.kind === 'DisplayGetPixelExpr') reads = true;
  });
  return reads;
}

/**
 * Runs the program; on an error the hub shows a sad face and the error ends the program, so its
 * traceback reaches the lab.
 */
export const PYBRICKS_MAIN: readonly string[] = [
  'def main():',
  '    try:',
  '        run()',
  '    except Exception:',
  `        hub.display.icon(${SAD_FACE})`,
  '        raise',
  '',
  'main()',
];

/** Which side of the hub points up for each gesture; left and right are swapped, as on SPIKE. */
const GESTURE_SIDES: Readonly<Record<string, string>> = {
  FRONT: 'TOP',
  BACK: 'BOTTOM',
  UP: 'FRONT',
  DOWN: 'BACK',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

/** The index of the hub's tilt axes. */
const TILT_AXES: Readonly<Record<string, number>> = { X: 0, Y: 1 };

/** The Pybricks class of each sensor type. */
const SENSOR_CLASSES: Readonly<Partial<Record<ComponentType, string>>> = {
  TOUCH: 'ForceSensor',
  ULTRASONIC: 'UltrasonicSensor',
  COLOR: 'ColorSensor',
};

/** What a program uses of the hub, and the Pybricks code that sets it up. */
export class PybricksHardware extends SpikeHubHardware<PybricksHelper> {
  /** The program reads pixels, so it shows everything through `screen`, which remembers them. */
  private readonly readsPixels: boolean;

  constructor(program: NepoProgram, config: ConfigurationModel, matrix: MatrixSize) {
    const reads = readsPixels(program);
    super(program, config, reads ? screenHelpers() : PYBRICKS_HELPERS, matrix);
    this.readsPixels = reads;
  }

  /** The display, as the program shows things on it. */
  display(): string {
    return this.readsPixels ? this.use('screen') : 'hub.display';
  }

  /** The imports of the generated program. */
  importLines(): string[] {
    const devices: string[] = [];
    if (this.motors.size > 0 || this.usesDrive) devices.push('Motor');
    for (const type of ['TOUCH', 'ULTRASONIC', 'COLOR'] as const) {
      const className = SENSOR_CLASSES[type];
      if (className && this.usedSensors().some((s) => s.type === type)) devices.push(className);
    }
    const parameters: string[] = [];
    if (devices.length > 0) parameters.push('Port');
    if (this.usesColours) parameters.push('Color');
    if (this.usesButtons) parameters.push('Button');
    if (this.usesDrive) parameters.push('Direction');
    if (this.usesGestures) parameters.push('Side');
    const tools = ['Matrix', 'wait'];
    if (this.timers.size > 0 || this.usesGestures) tools.push('StopWatch');
    return [
      'from pybricks.hubs import PrimeHub',
      ...(devices.length > 0 ? [`from pybricks.pupdevices import ${devices.join(', ')}`] : []),
      ...(parameters.length > 0
        ? [`from pybricks.parameters import ${parameters.join(', ')}`]
        : []),
      ...(this.usesDrive ? ['from pybricks.robotics import DriveBase'] : []),
      `from pybricks.tools import ${tools.join(', ')}`,
      'import umath as math',
      'import urandom as random',
    ];
  }

  /** The hub, the drive, motors and sensors the program uses, and the colours it detects. */
  setupLines(): string[] {
    const lines = ['hub = PrimeHub()'];
    if (this.usesColours) {
      // Hues, saturations and values that the SPIKE colour sensor measures for the LEGO colours.
      lines.push(
        'Color.MAGENTA = Color(315, 50, 15)',
        'Color.BLUE = Color(225, 20, 20)',
        'Color.AZURE = Color(200, 20, 20)',
        'Color.CYAN = Color(150, 20, 20)',
        'Color.YELLOW = Color(55, 35, 35)',
        'Color.RED = Color(350, 35, 35)',
        'Color.BLACK = Color(0, 10, 10)',
        'Color.WHITE = Color(0, 0, 70)',
      );
    }
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    if (drive) {
      lines.push(
        `left_motor = Motor(Port.${drive.left}, Direction.COUNTERCLOCKWISE)`,
        `right_motor = Motor(Port.${drive.right})`,
        `WHEEL_DIAMETER = ${millimetres(this.wheelDiameterCm())}`,
        `TRACKWIDTH = ${millimetres(this.trackWidthCm())}`,
        'drive_base = DriveBase(left_motor, right_motor, wheel_diameter=WHEEL_DIAMETER, axle_track=TRACKWIDTH)',
        // Full speed within a tenth of a second.
        'drive_base.settings(straight_acceleration=8100, turn_acceleration=8100)',
      );
    }
    for (const name of this.usedMotors()) {
      const port = this.port(name);
      // A drive motor has a single object, which turns its way.
      if (drive && port === drive.left) lines.push(`${this.motor(name)} = left_motor`);
      else if (drive && port === drive.right) lines.push(`${this.motor(name)} = right_motor`);
      else lines.push(`${this.motor(name)} = Motor(Port.${port})`);
    }
    for (const { name, type } of this.usedSensors()) {
      const variable = this.sensor(name, type);
      lines.push(`${variable} = ${SENSOR_CLASSES[type] ?? ''}(Port.${this.port(name)})`);
      if (type === 'COLOR' && this.usesColours) {
        lines.push(
          `${variable}.detectable_colors([Color.MAGENTA, Color.BLUE, Color.AZURE, Color.CYAN, ` +
            'Color.YELLOW, Color.RED, Color.BLACK, Color.WHITE, Color.NONE])',
        );
      }
    }
    for (const timer of this.timers) lines.push(`${this.timer(timer)} = StopWatch()`);
    if (this.usesGestures) lines.push('_gesture_watch = StopWatch()');
    if (this.usesGyro) lines.push('hub.imu.reset_heading(0)');
    if (this.usesSpeaker) lines.push('hub.speaker.volume(15)');
    return lines;
  }
}

/** Centimetres as millimetres, without the rounding errors of floating point. */
function millimetres(cm: number): number {
  return Math.round(cm * 100) / 10;
}

/** A colour constant as a Pybricks colour. */
export function pybricksColour(hexValue: string): string {
  return PYBRICKS_COLOURS[hexValue.toUpperCase()] ?? 'Color.NONE';
}

/** An image as a `Matrix` of brightnesses from 0 to 100; the image's are 0 to 9. */
export function pybricksImage(grid: number[][]): string {
  const rows = grid.map((row) => `[${row.map((v) => Math.round((v * 100) / 9)).join(', ')}]`);
  return `Matrix([${rows.join(', ')}])`;
}

/** The code that reads the sensor, or `undefined` for sensors the runtime doesn't have. */
export function pybricksSensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  hardware: PybricksHardware,
): string | undefined {
  const { mode, port } = expr;
  switch (expr.sensorType) {
    case 'ULTRASONIC':
      return `${hardware.use('get_dist')}(${hardware.sensor(port, 'ULTRASONIC')})`;
    case 'COLOR': {
      const sensor = hardware.sensor(port, 'COLOR');
      const rgb = () => `${hardware.use('hsv2rgb')}(${sensor}.hsv())`;
      switch (mode) {
        case 'LIGHT':
          return `${sensor}.reflection()`;
        case 'AMBIENTLIGHT':
          return `int(${sensor}.ambient())`;
        case 'REDCHANNEL':
          return `int(${rgb()}[0] / 2.55)`;
        case 'GREENCHANNEL':
          return `int(${rgb()}[1] / 2.55)`;
        case 'BLUECHANNEL':
          return `int(${rgb()}[2] / 2.55)`;
        case 'RGB':
          return `[int(v / 2.55) for v in ${rgb()}]`;
        default:
          return `${hardware.use('get_color')}(${sensor})`;
      }
    }
    case 'TOUCH': {
      const sensor = hardware.sensor(port, 'TOUCH');
      // The force sensor measures up to 10 N, read as percent.
      return mode === 'FORCE' ? `int(min(${sensor}.force() * 10.0, 100.0))` : `${sensor}.pressed()`;
    }
    case 'GYRO': {
      const axis = TILT_AXES[expr.slot ?? 'Z'];
      if (mode === 'RATE') return `hub.imu.angular_velocity()[${axis ?? 2}]`;
      if (axis !== undefined) return `hub.imu.tilt()[${axis}]`;
      // The heading from -180 to 180 degrees, as the SPIKE app shows it.
      return 'int(hub.imu.heading() % 180 if abs(hub.imu.heading() % 360) < 180 else -abs(hub.imu.heading() % 360 - 360))';
    }
    case 'ENCODER': {
      const angle = `${hardware.motor(port)}.angle()`;
      if (mode.startsWith('ROTATION')) return `(${angle} / 360.0)`;
      if (mode === 'DISTANCE')
        return `(${angle} * math.pi * ${hardware.wheelDiameterCm()} / 360.0)`;
      return angle;
    }
    case 'GESTURE': {
      const side = GESTURE_SIDES[mode];
      if (side) return `(hub.imu.up() == Side.${side})`;
      if (mode === 'SHAKE') return `${hardware.use('is_shaken')}()`;
      if (mode === 'FREEFALL') return `${hardware.use('is_free_fall')}()`;
      return `${hardware.use('is_tapped')}()`;
    }
    case 'TIMER':
      return `${hardware.timer(port)}.time()`;
    default:
      return undefined;
  }
}

/**
 * The code of a statement that the runtime implements differently from the other Python
 * runtimes; `null` for no code, `undefined` if the generic code fits.
 */
export function pybricksStatement(
  stmt: NepoStmt,
  hardware: PybricksHardware,
  emitExpr: EmitExpr,
): string | null | undefined {
  const percent = (expr: NepoExpr) =>
    `${hardware.use('get_deg_sec_from_percent')}(${emitExpr(expr)})`;
  const hasDrive = hardware.driveMotors() !== undefined;
  // Motor blocks without a regulation setting are regulated.
  const regulated = (node: { regulated?: boolean }) => node.regulated ?? true;
  switch (stmt.kind) {
    case 'WaitTimeStmt':
      return `wait(${emitExpr(stmt.durationMs)})`;
    case 'DriveActionStmt': {
      if (!hasDrive) return null;
      const sign = stmt.direction === 'BACKWARD' ? '-' : '';
      if (stmt.distance) {
        return `${hardware.use('drive_straight')}(${emitExpr(stmt.speed)}, ${sign}${emitExpr(stmt.distance)})`;
      }
      if (!regulated(stmt)) {
        return `${hardware.use('diff_drive')}(${sign}${emitExpr(stmt.speed)}, ${sign}${emitExpr(stmt.speed)}, False)`;
      }
      hardware.use('deg_sec_to_mm_sec');
      return `drive_base.drive(${sign}deg_sec_to_mm_sec(${percent(stmt.speed)}), 0)`;
    }
    case 'TurnActionStmt': {
      if (!hasDrive) return null;
      const right = stmt.direction === 'RIGHT';
      if (stmt.angle) {
        return `${hardware.use('turn_for')}(${emitExpr(stmt.speed)}, ${emitExpr(stmt.angle)}, ${right ? 1 : -1})`;
      }
      if (!regulated(stmt)) {
        const speed = emitExpr(stmt.speed);
        return `${hardware.use('diff_drive')}(${right ? '' : '-'}${speed}, ${right ? '-' : ''}${speed}, False)`;
      }
      return `drive_base.drive(0, ${right ? '' : '-'}${percent(stmt.speed)} * WHEEL_DIAMETER / TRACKWIDTH)`;
    }
    case 'CurveActionStmt': {
      if (!hasDrive) return null;
      const sign = stmt.direction === 'BACKWARD' ? '-' : '';
      const left = emitExpr(stmt.speedLeft);
      const right = emitExpr(stmt.speedRight);
      if (stmt.distance) {
        hardware.use('drive_straight');
        return `${hardware.use('tank_drive_dist')}(${sign}${emitExpr(stmt.distance)}, ${left}, ${right})`;
      }
      return `${hardware.use('diff_drive')}(${sign}(${left}), ${sign}(${right}), ${regulated(stmt) ? 'True' : 'False'})`;
    }
    case 'StopDriveStmt':
      if (!hasDrive) return null;
      // Driving at speed 0 holds the robot; stopping lets it coast.
      return stmt.mode === 'NONFLOAT' ? 'drive_base.drive(0, 0)' : 'drive_base.stop()';
    case 'MotorOnActionStmt': {
      const motor = hardware.motor(stmt.port);
      if (!stmt.durationValue) {
        return regulated(stmt)
          ? `${motor}.run(${percent(stmt.speed)})`
          : `${motor}.dc(${emitExpr(stmt.speed)})`;
      }
      const value = emitExpr(stmt.durationValue);
      if (stmt.durationMode === 'MILLISECONDS')
        return `${motor}.run_time(${percent(stmt.speed)}, ${value})`;
      const angle = stmt.durationMode === 'DEGREE' ? value : `360 * ${value}`;
      return `${motor}.run_angle(${percent(stmt.speed)}, ${angle})`;
    }
    case 'MotorStopActionStmt':
      return `${hardware.motor(stmt.port)}.${stmt.mode === 'NONFLOAT' ? 'brake' : 'stop'}()`;
    case 'SensorResetStmt':
      switch (stmt.sensorType) {
        case 'TIMER':
          return `${hardware.timer(stmt.port)}.reset()`;
        case 'ENCODER':
          return `${hardware.motor(stmt.port)}.reset_angle(0)`;
        case 'GYRO':
          return 'hub.imu.reset_heading(0)';
        default:
          return null;
      }
    case 'DisplayTextActionStmt':
      return `${hardware.use('display_text')}(str(${emitExpr(stmt.text)}))`;
    case 'DisplayImageActionStmt':
      return stmt.mode === 'ANIMATION'
        ? `${hardware.use('show_animation')}(list(${emitExpr(stmt.image)}))`
        : `${hardware.display()}.icon(${emitExpr(stmt.image)})`;
    case 'ClearDisplayActionStmt':
      return `${hardware.display()}.off()`;
    case 'DisplaySetPixelActionStmt':
      return `${hardware.use('set_pixel')}(${emitExpr(stmt.x)}, ${emitExpr(stmt.y)}, ${emitExpr(stmt.brightness)})`;
    case 'LedOnActionStmt':
      return `${hardware.use('hub_light_on')}(${stmt.color ? emitExpr(stmt.color) : 'Color.WHITE'})`;
    case 'LedOffActionStmt':
      return 'hub.light.off()';
    case 'ToneActionStmt':
      return `hub.speaker.beep(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)})`;
    case 'PlayNoteActionStmt':
      return `hub.speaker.beep(${Math.round(stmt.frequency)}, ${stmt.duration})`;
    default:
      return undefined;
  }
}
