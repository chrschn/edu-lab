/**
 * The `pybricks-ev3` runtime of the Python generator: code for the EV3 with Pybricks firmware
 * 4.1 or later, whose `EV3Brick` and `ev3devices` stand in for the ev3dev runtime's `Hal`.
 */
import type { EV3_COLOUR_NAMES, Ev3Picture } from '@edulab/platforms';
import { EV3_PICTURE_DATA } from '@edulab/platforms';
import type { ComponentType, ConfigComponentInstance, ConfigurationModel } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import { PYBRICKS_EV3_COLOURS } from './colour_names.js';
import type { HelperCode } from './hub_hardware.js';
import { HelperSet } from './hub_hardware.js';
import type { PybricksDriveHelper } from './pybricks_drive.js';
import { pybricksDriveHelpers } from './pybricks_drive.js';
import { safePinToken } from './safe_codegen.js';

/** Converts an expression to Python. */
type EmitExpr = (expr: NepoExpr) => string;

/** The Pybricks class of each sensor type, and its module. */
const SENSOR_CLASSES: Readonly<Partial<Record<ComponentType, readonly [string, string]>>> = {
  TOUCH: ['ev3devices', 'TouchSensor'],
  COLOR: ['ev3devices', 'ColorSensor'],
  ULTRASONIC: ['ev3devices', 'UltrasonicSensor'],
  INFRARED: ['ev3devices', 'InfraredSensor'],
  GYRO: ['ev3devices', 'GyroSensor'],
  SOUND: ['nxtdevices', 'SoundSensor'],
};

/** The sensor types the runtime reads, besides the keys. */
export const PYBRICKS_EV3_SENSOR_TYPES: readonly string[] = [
  ...Object.keys(SENSOR_CLASSES),
  'IRREMOTE',
  'ENCODER',
  'TIMER',
];

/** The firmware's names of the EV3 keys: Enter is the center button, Escape the back button. */
const BUTTONS: Readonly<Record<string, string>> = { ENTER: 'CENTER', ESCAPE: 'LEFT_UP' };

/** The pixels of the default font, by which text is placed on the 178×128 screen. */
const CHAR_WIDTH = 8;
const LINE_HEIGHT = 16;

/** Helper functions of the generated code. */
export type PybricksEv3Helper = PybricksDriveHelper | 'ir_seek' | 'read_colour' | 'show_picture';

const PYBRICKS_EV3_HELPERS: Record<PybricksEv3Helper, HelperCode<PybricksEv3Helper>> = {
  ...pybricksDriveHelpers({
    // Full speed is the motor's own: the large motor turns at up to 800 °/s.
    code: `def get_deg_sec_from_percent(percent, motor=None):
    percent = min(max(percent, -100), 100)
    return int((motor or left_motor).control.limits()[0] * percent / 100.0)`,
  }),
  // Heading in degrees and distance on each of the 4 channels; 0 and -128 without a beacon.
  ir_seek: {
    code: `def ir_seek(sensor):
    values = []
    for channel in range(1, 5):
        distance, heading = sensor.beacon(channel)
        values += [0 if heading is None else heading, -128 if distance is None else distance]
    return values`,
  },
  // The colour that the sensor's reading stands for, as in `EV3_COLOURS`.
  read_colour: {
    code: `def read_colour(sensor):
    seen = sensor.color()
    for measured, colour in EV3_COLOURS:
        if seen == measured:
            return colour
    return Color.NONE`,
  },
  // A picture is the rows of its black pixels, as triples of y, first and last x.
  show_picture: {
    code: `def show_picture(runs, x, y):
    ev3.screen.draw_box(x, y, x + 177, y + 127, fill=True, color=Color.WHITE)
    for i in range(0, len(runs), 3):
        ev3.screen.draw_line(x + runs[i + 1], y + runs[i], x + runs[i + 2], y + runs[i])`,
  },
};

// An error ends the program and its traceback reaches the lab. The brick shows its menu again at
// once, so it has no error screen.
export const PYBRICKS_EV3_MAIN: readonly string[] = ['run()'];

/** A colour the EV3 colour sensor tells apart. */
type Ev3ColourName = (typeof EV3_COLOUR_NAMES)[keyof typeof EV3_COLOUR_NAMES];

/**
 * Each colour as hue, saturation and value that the EV3 colour sensor sees about 1 cm away. The
 * firmware's own set expects full brightness, which the sensor never reaches, and has no black
 * or brown.
 */
const EV3_COLOURS: Readonly<Record<Ev3ColourName, string>> = {
  NONE: '0, 0, 0',
  BLACK: '0, 0, 5',
  BROWN: '42, 50, 11',
  RED: '13, 82, 41',
  YELLOW: '43, 79, 49',
  GREEN: '126, 68, 22',
  BLUE: '219, 78, 34',
  WHITE: '55, 7, 70',
};

/** How long the brick light is on and off when it flashes, in ms. */
const LED_PATTERNS: Readonly<Record<'FLASH' | 'DOUBLE_FLASH', string>> = {
  FLASH: '[500, 500]',
  DOUBLE_FLASH: '[150, 150, 150, 550]',
};

/** The rows of black pixels of a picture as a Python bytes literal; see `show_picture`. */
export function pictureRuns(picture: Ev3Picture): string {
  const data = Uint8Array.from(atob(EV3_PICTURE_DATA[picture]), (c) => c.charCodeAt(0));
  const bytesPerRow = Math.ceil(178 / 8);
  const black = (x: number, y: number) =>
    (((data[y * bytesPerRow + (x >> 3)] ?? 0) >> (x & 7)) & 1) === 1;
  const runs: number[] = [];
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 178; x++) {
      if (!black(x, y)) continue;
      const start = x;
      while (x + 1 < 178 && black(x + 1, y)) x++;
      runs.push(y, start, x);
    }
  }
  return `b'${runs.map((v) => `\\x${v.toString(16).padStart(2, '0')}`).join('')}'`;
}

/** What a program uses of the brick, and the Pybricks code that sets it up. */
export class Ev3PybricksHardware extends HelperSet<PybricksEv3Helper> {
  private readonly motors = new Set<string>();
  private readonly sensors = new Set<string>();
  private readonly timers = new Set<string>();
  private readonly colourSensors = new Set<string>();
  private readonly pictures = new Set<Ev3Picture>();
  private usesDrive = false;
  /** Names colours: colour constants, the light, and text and pictures on a white background. */
  private usesColours = false;
  private usesButtons = false;

  constructor(
    program: NepoProgram,
    private readonly config: ConfigurationModel,
  ) {
    super(PYBRICKS_EV3_HELPERS);
    forEachNode(program, (node) => {
      switch (node.kind) {
        case 'SensorExpr':
        case 'SensorResetStmt':
          if (node.sensorType === 'ENCODER') this.motors.add(node.port);
          else if (node.sensorType === 'TIMER') this.timers.add(node.port);
          else if (node.sensorType === 'KEYS') this.usesButtons = true;
          else this.sensors.add(node.port);
          // The remote's buttons are read by its infrared sensor.
          if (node.sensorType === 'IRREMOTE') this.usesButtons = true;
          if (node.kind === 'SensorExpr' && node.sensorType === 'COLOR' && readsColour(node.mode)) {
            this.colourSensors.add(node.port);
            this.usesColours = true;
          }
          break;
        case 'MotorOnActionStmt':
        case 'MotorStopActionStmt':
        case 'MotorSetPowerActionStmt':
        case 'MotorGetPowerExpr':
          this.motors.add(node.port);
          break;
        case 'DriveActionStmt':
        case 'CurveActionStmt':
        case 'TurnActionStmt':
        case 'StopDriveStmt':
          this.usesDrive = this.driveMotors() !== undefined;
          break;
        case 'ColorConst':
        case 'StatusLightActionStmt':
        case 'DisplayTextActionStmt':
          this.usesColours = true;
          break;
        case 'ShowPictureActionStmt':
          this.usesColours = true;
          this.pictures.add(node.picture);
          break;
      }
    });
  }

  /** The variable of a motor, by its port. */
  motor(name: string): string {
    return `motor_${this.port(name)}`;
  }

  /** The variable of a sensor, by its type and port. */
  sensor(name: string): string {
    const type = this.sensorType(name);
    const prefix = type ? `${type.toLowerCase()}_sensor` : 'sensor';
    return `${prefix}_${this.port(name)}`;
  }

  timer(port: string): string {
    return `timer_${port.replace(/\W/g, '_')}`;
  }

  /** The variable of a picture the program shows. */
  picture(picture: Ev3Picture): string {
    return `PICTURE_${picture}`;
  }

  /** The ports of the drive's motors, from the side each motor drives. */
  driveMotors(): { left: string; right: string } | undefined {
    const left = this.driveMotor('LEFT');
    const right = this.driveMotor('RIGHT');
    return left && right ? { left: this.port(left), right: this.port(right) } : undefined;
  }

  isRegulated(name: string): boolean {
    const comp = this.component(name);
    return String(comp?.properties.MOTOR_REGULATION ?? 'TRUE') === 'TRUE' && !this.isOther(comp);
  }

  /** The wheel diameter in cm, for distances driven by a motor. */
  wheelDiameterCm(): number {
    return this.config.wheelDiameterCm ?? 5.6;
  }

  /** The imports of the generated program. */
  importLines(): string[] {
    const ev3devices = new Set<string>();
    const nxtdevices = new Set<string>();
    if (this.motors.size > 0 || this.usesDrive) ev3devices.add('Motor');
    for (const name of this.sensors) {
      const [module, className] = SENSOR_CLASSES[this.sensorType(name) ?? 'KEYS'] ?? [];
      if (module === 'ev3devices' && className) ev3devices.add(className);
      if (module === 'nxtdevices' && className) nxtdevices.add(className);
    }
    const parameters: string[] = [];
    if (ev3devices.size + nxtdevices.size > 0) parameters.push('Port');
    if (this.usesColours) parameters.push('Color');
    if (this.usesButtons) parameters.push('Button');
    if (this.usesReversedMotor()) parameters.push('Direction');
    const tools = ['wait'];
    if (this.timers.size > 0) tools.push('StopWatch');
    return [
      'from pybricks.hubs import EV3Brick',
      ...(ev3devices.size > 0
        ? [`from pybricks.ev3devices import ${[...ev3devices].join(', ')}`]
        : []),
      ...(nxtdevices.size > 0
        ? [`from pybricks.nxtdevices import ${[...nxtdevices].join(', ')}`]
        : []),
      ...(parameters.length > 0
        ? [`from pybricks.parameters import ${parameters.join(', ')}`]
        : []),
      ...(this.usesDrive ? ['from pybricks.robotics import DriveBase'] : []),
      `from pybricks.tools import ${tools.join(', ')}`,
      'import umath as math',
      'import urandom as random',
    ];
  }

  /** The brick, the drive, motors and sensors the program uses, its timers and pictures. */
  setupLines(): string[] {
    const lines = ['ev3 = EV3Brick()'];
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    if (drive) {
      lines.push(
        `left_motor = ${this.newMotor(drive.left)}`,
        `right_motor = ${this.newMotor(drive.right)}`,
        `WHEEL_DIAMETER = ${millimetres(this.wheelDiameterCm())}`,
        `TRACKWIDTH = ${millimetres(this.config.trackWidthCm ?? 18)}`,
        'drive_base = DriveBase(left_motor, right_motor, wheel_diameter=WHEEL_DIAMETER, axle_track=TRACKWIDTH)',
      );
    }
    for (const name of this.motors) {
      if (!this.isType(name, 'MOTOR')) continue;
      const port = this.port(name);
      // A drive motor has a single object.
      if (drive && port === drive.left) lines.push(`${this.motor(name)} = left_motor`);
      else if (drive && port === drive.right) lines.push(`${this.motor(name)} = right_motor`);
      else lines.push(`${this.motor(name)} = ${this.newMotor(port)}`);
    }
    for (const name of this.sensors) {
      const className = SENSOR_CLASSES[this.sensorType(name) ?? 'KEYS']?.[1];
      if (className) lines.push(`${this.sensor(name)} = ${className}(Port.S${this.port(name)})`);
    }
    if (this.colourSensors.size > 0) {
      const colours = Object.entries(EV3_COLOURS).map(
        ([colour, hsv]) => `(Color(${hsv}), Color.${colour})`,
      );
      lines.push(`EV3_COLOURS = (${colours.join(', ')})`);
      for (const name of this.colourSensors) {
        lines.push(`${this.sensor(name)}.detectable_colors([seen for seen, _ in EV3_COLOURS])`);
      }
    }
    for (const timer of this.timers) lines.push(`${this.timer(timer)} = StopWatch()`);
    for (const picture of this.pictures) {
      lines.push(`${this.picture(picture)} = ${pictureRuns(picture)}`);
    }
    return lines;
  }

  /** The motor on the port, turning the way its configuration says. */
  private newMotor(port: string): string {
    const name = this.motorAt(port);
    return name && this.isReversed(name)
      ? `Motor(Port.${port}, Direction.COUNTERCLOCKWISE)`
      : `Motor(Port.${port})`;
  }

  private usesReversedMotor(): boolean {
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    const ports = [...this.motors].map((name) => this.port(name));
    if (drive) ports.push(drive.left, drive.right);
    return ports.some((port) => {
      const name = this.motorAt(port);
      return name !== undefined && this.isReversed(name);
    });
  }

  private isReversed(name: string): boolean {
    const comp = this.component(name);
    return String(comp?.properties.MOTOR_REVERSE ?? 'OFF') === 'ON' && !this.isOther(comp);
  }

  /** The name of the first motor that drives the side, if one does. */
  private driveMotor(side: 'LEFT' | 'RIGHT'): string | undefined {
    return Object.values(this.config.components).find(
      (c) => isOfType(c, ['MOTOR']) && String(c.properties.MOTOR_DRIVE ?? '') === side,
    )?.name;
  }

  private motorAt(port: string): string | undefined {
    return Object.values(this.config.components).find(
      (c) => isOfType(c, ['MOTOR']) && c.connections.PORT === port,
    )?.name;
  }

  private sensorType(name: string): ComponentType | undefined {
    const comp = this.component(name);
    return (Object.keys(SENSOR_CLASSES) as ComponentType[]).find(
      (type) => comp !== undefined && isOfType(comp, [type]),
    );
  }

  port(name: string): string {
    return safePinToken(this.component(name)?.connections.PORT ?? name, 'A');
  }

  private isType(name: string, type: ComponentType): boolean {
    const comp = this.component(name);
    return comp !== undefined && isOfType(comp, [type]);
  }

  /** Other consumers, such as lamps, run with their power like an unregulated motor. */
  private isOther(comp: ConfigComponentInstance | undefined): boolean {
    return String(comp?.properties.MOTOR_TYPE ?? 'LARGE') === 'OTHER';
  }

  private component(name: string): ConfigComponentInstance | undefined {
    return (
      (Object.hasOwn(this.config.components, name) ? this.config.components[name] : undefined) ??
      Object.values(this.config.components).find((c) => c.name === name)
    );
  }
}

/** Whether a colour sensor in the mode reads a colour rather than light. */
function readsColour(mode: string): boolean {
  return !['LIGHT', 'AMBIENTLIGHT', 'RGB'].includes(mode);
}

/** Centimetres as millimetres, without the rounding errors of floating point. */
function millimetres(cm: number): number {
  return Math.round(cm * 100) / 10;
}

/** A colour constant as a Pybricks colour. */
export function pybricksEv3Colour(hexValue: string): string {
  return PYBRICKS_EV3_COLOURS[hexValue.toUpperCase()] ?? 'Color.NONE';
}

/** The button that a key of the EV3 is in Pybricks. */
export function pybricksEv3Button(name: string): string {
  return `Button.${safePinToken(BUTTONS[name] ?? name, 'CENTER')}`;
}

/** The code that reads the sensor, or `undefined` for sensors the runtime doesn't have. */
export function pybricksEv3Sensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  hardware: Ev3PybricksHardware,
): string | undefined {
  const { mode, port } = expr;
  const sensor = hardware.sensor(port);
  switch (expr.sensorType) {
    case 'TOUCH':
      return `${sensor}.pressed()`;
    case 'ULTRASONIC':
      // In cm, as the simulation measures; the sensor measures mm.
      return mode === 'PRESENCE' ? `${sensor}.presence()` : `(${sensor}.distance() / 10)`;
    case 'COLOR':
      switch (mode) {
        case 'LIGHT':
          return `${sensor}.reflection()`;
        case 'AMBIENTLIGHT':
          return `${sensor}.ambient()`;
        // The firmware's values aren't percent: white reads about 230 to 280. The simulation
        // measures 0 to 255.
        case 'RGB':
          return `[min(int(v), 255) for v in ${sensor}.rgb()]`;
        default:
          return `${hardware.use('read_colour')}(${sensor})`;
      }
    case 'INFRARED':
      return mode === 'PRESENCE' ? `${hardware.use('ir_seek')}(${sensor})` : `${sensor}.distance()`;
    case 'IRREMOTE':
      return `(Button.${safePinToken(mode, 'LEFT_UP')} in ${sensor}.buttons(${Number(expr.slot ?? 1)}))`;
    case 'GYRO':
      return mode === 'RATE' ? `${sensor}.speed()` : `${sensor}.angle()`;
    case 'SOUND':
      return `${sensor}.intensity()`;
    case 'ENCODER': {
      const angle = `${hardware.motor(port)}.angle()`;
      if (mode.startsWith('ROTATION')) return `(${angle} / 360.0)`;
      if (mode === 'DISTANCE') {
        return `round(math.pi * ${hardware.wheelDiameterCm()} * ${angle} / 360.0)`;
      }
      return angle;
    }
    case 'TIMER':
      return `${hardware.timer(port)}.time()`;
    default:
      return undefined;
  }
}

/** The power of a running motor in percent of its full speed. */
export function pybricksEv3MotorPower(
  expr: Extract<NepoExpr, { kind: 'MotorGetPowerExpr' }>,
  hardware: Ev3PybricksHardware,
): string {
  const motor = hardware.motor(expr.port);
  return `(${motor}.speed() * 100.0 / ${motor}.control.limits()[0])`;
}

/**
 * The code of a statement that the runtime implements differently from the other Python
 * runtimes; `null` for no code, `undefined` if the generic code fits.
 */
export function pybricksEv3Statement(
  stmt: NepoStmt,
  hardware: Ev3PybricksHardware,
  emitExpr: EmitExpr,
): string | null | undefined {
  const percent = (expr: NepoExpr, motor?: string) =>
    `${hardware.use('get_deg_sec_from_percent')}(${emitExpr(expr)}${motor ? `, ${motor}` : ''})`;
  const hasDrive = hardware.driveMotors() !== undefined;
  // Blocks without a regulation setting are regulated.
  const regulated = (node: { regulated?: boolean }) => node.regulated ?? true;
  /** Text as a string: constants as they are, everything else converted with `str`. */
  const text = (expr: NepoExpr) =>
    expr.kind === 'StringConst' ? emitExpr(expr) : `str(${emitExpr(expr)})`;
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
      const runs = regulated(stmt) && hardware.isRegulated(stmt.port);
      if (!stmt.durationValue) {
        return runs
          ? `${motor}.run(${percent(stmt.speed, motor)})`
          : `${motor}.dc(${emitExpr(stmt.speed)})`;
      }
      const value = emitExpr(stmt.durationValue);
      if (stmt.durationMode === 'MILLISECONDS') {
        return `${motor}.run_time(${percent(stmt.speed, motor)}, ${value})`;
      }
      const angle = stmt.durationMode === 'DEGREE' ? value : `360 * ${value}`;
      return `${motor}.run_angle(${percent(stmt.speed, motor)}, ${angle})`;
    }
    case 'MotorSetPowerActionStmt': {
      const motor = hardware.motor(stmt.port);
      return hardware.isRegulated(stmt.port)
        ? `${motor}.run(${percent(stmt.power, motor)})`
        : `${motor}.dc(${emitExpr(stmt.power)})`;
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
          return `${hardware.sensor(stmt.port)}.reset_angle(0)`;
        default:
          return null;
      }
    case 'DisplayTextActionStmt': {
      const col = stmt.col ? emitExpr(stmt.col) : '0';
      const row = stmt.row ? emitExpr(stmt.row) : '0';
      return `ev3.screen.draw_text(${col} * ${CHAR_WIDTH}, ${row} * ${LINE_HEIGHT}, ${text(stmt.text)}, background_color=Color.WHITE)`;
    }
    case 'ClearDisplayActionStmt':
      return 'ev3.screen.clear()';
    case 'ShowPictureActionStmt':
      return `${hardware.use('show_picture')}(${hardware.picture(stmt.picture)}, ${emitExpr(stmt.x)}, ${emitExpr(stmt.y)})`;
    case 'StatusLightActionStmt': {
      if (stmt.mode === 'OFF' || stmt.mode === 'RESET') return 'ev3.light.off()';
      const color = `Color.${safePinToken(stmt.color ?? 'GREEN', 'GREEN')}`;
      return stmt.mode === 'ON'
        ? `ev3.light.on(${color})`
        : `ev3.light.blink(${color}, ${LED_PATTERNS[stmt.mode]})`;
    }
    case 'ToneActionStmt':
      return `ev3.speaker.beep(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)})`;
    case 'PlayNoteActionStmt':
      return `ev3.speaker.beep(${Math.round(stmt.frequency)}, ${stmt.duration})`;
    case 'SetVolumeActionStmt':
      return `ev3.speaker.volume(${emitExpr(stmt.volume)})`;
    // Not supported on the EV3, see `pythonSupports`.
    case 'DisplayImageActionStmt':
    case 'LedOnActionStmt':
    case 'LedOffActionStmt':
      return null;
    default:
      return undefined;
  }
}
