/**
 * The `pybricks-movehub` runtime of the Python generator: code for the LEGO BOOST Move hub with
 * Pybricks firmware. The hub has no floating point, display, speaker or gyro, so the code
 * calculates with whole numbers only and reads the hub's tilt from its accelerometer.
 */
import type { ConfigurationModel } from '@edulab/protocol';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import { NO_MATRIX } from './images.js';
import type { HelperCode } from './hub_hardware.js';
import { trackWidthCm, wheelDiameterCm } from './hub_hardware.js';
import { pybricksIntegerDriveHelpers } from './pybricks_drive.js';
import type { IntegerDriveGeometry } from './pybricks_drive.js';
import type { PybricksHelper } from './pybricks_python.js';
import {
  PYBRICKS_HELPERS,
  PybricksHardware,
  pybricksSensor,
  pybricksStatement,
} from './pybricks_python.js';
import { MOVE_HUB_COLOURS } from './colour_names.js';

/** The speed in °/s that all motors of the hub reach. */
const MOTOR_SPEED = 1200;

/** The motors' acceleration in °/s²: full speed in a tenth of a second, below Pybricks' 20000. */
const MOTOR_ACCELERATION = 12000;

/** Converts an expression to Python. */
type EmitExpr = (expr: NepoExpr) => string;

/** The sensor types the runtime reads; the tilt is read through the gyro's x and y axes. */
export const MOVE_HUB_SENSOR_TYPES: readonly string[] = [
  'COLOR',
  'GYRO',
  'ENCODER',
  'GESTURE',
  'TIMER',
  'KEYS',
];

/** Whether the runtime reads the sensor: of the gyro only the tilt, as the hub has no gyro. */
export function moveHubSupportsSensor(expr: Extract<NepoExpr, { kind: 'SensorExpr' }>): boolean {
  if (expr.sensorType === 'GYRO') {
    return expr.mode !== 'RATE' && (expr.slot === 'X' || expr.slot === 'Y');
  }
  return MOVE_HUB_SENSOR_TYPES.includes(expr.sensorType);
}

/** The drive's figures in whole millimetres and degrees, written into the code as numbers. */
interface MoveHubGeometry extends IntegerDriveGeometry {
  wheelDiameterMm: number;
  trackWidthMm: number;
  /** In mm/s², at which the motors reach full speed within a tenth of a second. */
  straightAcceleration: number;
  /** In °/s², at which the motors reach full speed within a tenth of a second. */
  turnAcceleration: number;
}

/** The figures of the configured drive; the accelerations stay below the firmware's limit. */
function moveHubGeometry(config: ConfigurationModel): MoveHubGeometry {
  const wheel = wholeMillimetres(wheelDiameterCm(config));
  const track = Math.max(1, wholeMillimetres(trackWidthCm(config)));
  const circumference = Math.round((wheel * 355) / 113);
  return {
    wheelDiameterMm: wheel,
    trackWidthMm: track,
    wheelCircumferenceMm: circumference,
    fullSpeedMmSec: Math.floor((MOTOR_SPEED * circumference) / 360),
    fullTurnRate: Math.floor((MOTOR_SPEED * wheel) / track),
    straightAcceleration: Math.floor((MOTOR_ACCELERATION * circumference) / 360),
    turnAcceleration: Math.floor((MOTOR_ACCELERATION * wheel) / track),
  };
}

/** The sensor helpers in whole numbers; accelerations are in mm/s², colour channels in percent. */
const MOVE_HUB_SENSOR_HELPERS: Partial<Record<PybricksHelper, HelperCode<PybricksHelper>>> = {
  // In free fall the hub measures almost no acceleration; the axes are added up, as their
  // squares would overflow the hub's whole numbers.
  is_free_fall: {
    code: `def is_free_fall():
    start = _gesture_watch.time()
    while _gesture_watch.time() - start < 333:
        if sum(abs(a) for a in hub.imu.acceleration()) < 3000:
            return True
    return False`,
  },
  // A tap is a sudden change against the low-pass filtered acceleration.
  is_tapped: {
    code: `def is_tapped(threshold=5000):
    low_pass = hub.imu.acceleration()
    start = _gesture_watch.time()
    while _gesture_watch.time() - start < 333:
        a = hub.imu.acceleration()
        low_pass = [(low_pass[i] + a[i]) // 2 for i in range(3)]
        if sum(abs(a[i] - low_pass[i]) for i in range(3)) > threshold:
            return True
    wait(20)
    return False`,
  },
  hsv2rgb: {
    code: `def hsv2rgb(color):
    h = color.h % 360
    c = color.v * color.s // 100
    x = c * (60 - abs(h % 120 - 60)) // 60
    m = color.v - c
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
    return [n + m for n in rgb]`,
  },
};

/** The helpers in whole numbers, those that drive for the configured drive. */
function moveHubHelpers(
  geometry: MoveHubGeometry,
): Record<PybricksHelper, HelperCode<PybricksHelper>> {
  const getDegSecFromPercent = {
    // `percent` is clamped to ±100.
    code: `def get_deg_sec_from_percent(percent):
    return min(max(percent, -100), 100) * ${MOTOR_SPEED / 100}`,
  };
  return {
    ...PYBRICKS_HELPERS,
    ...pybricksIntegerDriveHelpers(getDegSecFromPercent, geometry),
    ...MOVE_HUB_SENSOR_HELPERS,
  };
}

/** Runs the program; on an error the hub light blinks red, and the error ends the program. */
export const MOVE_HUB_MAIN: readonly string[] = [
  'def main():',
  '    try:',
  '        run()',
  '    except Exception:',
  '        hub.light.blink(Color.RED, [250, 250])',
  '        raise',
  '',
  'main()',
];

/** What a program uses of the Move hub, and the Pybricks code that sets it up. */
export class MoveHubHardware extends PybricksHardware {
  readonly geometry: MoveHubGeometry;

  constructor(program: NepoProgram, config: ConfigurationModel) {
    const geometry = moveHubGeometry(config);
    super(program, config, NO_MATRIX, moveHubHelpers(geometry));
    this.geometry = geometry;
  }

  /**
   * The imports of the generated program; `Color` is always needed for the error light. Every
   * name costs upload time, so `wait` is only imported if the code calls it.
   */
  override importLines(callsWait = true): string[] {
    const devices: string[] = [];
    if (this.motors.size > 0 || this.usesDrive) devices.push('Motor');
    if (this.usedSensors().some((s) => s.type === 'COLOR')) devices.push('ColorDistanceSensor');
    const parameters: string[] = [];
    if (devices.length > 0) parameters.push('Port');
    parameters.push('Color');
    if (this.usesButtons) parameters.push('Button');
    if (this.usesDrive) parameters.push('Direction');
    if (this.usesGestures) parameters.push('Side');
    const tools: string[] = [];
    if (callsWait) tools.push('wait');
    if (this.timers.size > 0 || this.usesGestures) tools.push('StopWatch');
    return [
      'from pybricks.hubs import MoveHub',
      ...(devices.length > 0 ? [`from pybricks.pupdevices import ${devices.join(', ')}`] : []),
      `from pybricks.parameters import ${parameters.join(', ')}`,
      ...(this.usesDrive ? ['from pybricks.robotics import DriveBase'] : []),
      ...(tools.length > 0 ? [`from pybricks.tools import ${tools.join(', ')}`] : []),
    ];
  }

  /** The hub, the drive, motors and sensors the program uses. */
  override setupLines(): string[] {
    const lines = ['hub = MoveHub()'];
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    if (drive) {
      const { wheelDiameterMm, trackWidthMm, straightAcceleration, turnAcceleration } =
        this.geometry;
      // The figures are numbers rather than variables, which keeps the program small.
      lines.push(
        `left_motor = Motor(Port.${drive.left}, Direction.COUNTERCLOCKWISE)`,
        `right_motor = Motor(Port.${drive.right})`,
        `drive_base = DriveBase(left_motor, right_motor, wheel_diameter=${wheelDiameterMm}, axle_track=${trackWidthMm})`,
        `drive_base.settings(straight_acceleration=${straightAcceleration}, turn_acceleration=${turnAcceleration})`,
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
      if (type !== 'COLOR') continue;
      const variable = this.sensor(name, type);
      lines.push(`${variable} = ColorDistanceSensor(Port.${this.port(name)})`);
      if (this.usesColours) {
        lines.push(
          `${variable}.detectable_colors([Color.RED, Color.YELLOW, Color.GREEN, Color.BLUE, ` +
            'Color.WHITE, Color.BLACK, Color.NONE])',
        );
      }
    }
    for (const timer of this.timers) lines.push(`${this.timer(timer)} = StopWatch()`);
    if (this.usesGestures) lines.push('_gesture_watch = StopWatch()');
    // The button would stop the program, so the program can read it; the lab still stops it.
    if (this.usesButtons) lines.push('hub.system.set_stop_button(None)');
    return lines;
  }
}

/** Centimetres as whole millimetres. */
function wholeMillimetres(cm: number): number {
  return Math.round(cm * 10);
}

/** A colour constant as a Pybricks colour that the Color & Distance sensor detects. */
export function moveHubColour(hexValue: string): string {
  return MOVE_HUB_COLOURS[hexValue.toUpperCase()] ?? 'Color.NONE';
}

/** The code that reads the sensor, or `undefined` for sensors the runtime doesn't have. */
export function moveHubSensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  hardware: MoveHubHardware,
): string | undefined {
  const { mode, port } = expr;
  switch (expr.sensorType) {
    case 'COLOR': {
      const sensor = hardware.sensor(port, 'COLOR');
      const rgb = () => `${hardware.use('hsv2rgb')}(${sensor}.hsv())`;
      switch (mode) {
        case 'LIGHT':
          return `${sensor}.reflection()`;
        case 'AMBIENTLIGHT':
          return `${sensor}.ambient()`;
        case 'REDCHANNEL':
          return `${rgb()}[0]`;
        case 'GREENCHANNEL':
          return `${rgb()}[1]`;
        case 'BLUECHANNEL':
          return `${rgb()}[2]`;
        case 'RGB':
          return rgb();
        // Relative, from 0 (close) to 100 % (far).
        case 'DISTANCE':
          return `${sensor}.distance()`;
        default:
          return `${sensor}.color()`;
      }
    }
    case 'ENCODER': {
      const angle = `${hardware.motor(port)}.angle()`;
      if (mode.startsWith('ROTATION')) return `(${angle} // 360)`;
      if (mode === 'DISTANCE')
        return `(${angle} * ${hardware.geometry.wheelCircumferenceMm} // 3600)`;
      return angle;
    }
    case 'ULTRASONIC':
    case 'TOUCH':
      return undefined;
    default:
      return pybricksSensor(expr, hardware);
  }
}

/**
 * The code of a statement that the runtime implements differently from the other Python
 * runtimes; `null` for no code, `undefined` if the generic code fits.
 */
export function moveHubStatement(
  stmt: NepoStmt,
  hardware: MoveHubHardware,
  emitExpr: EmitExpr,
): string | null | undefined {
  const hasDrive = hardware.driveMotors() !== undefined;
  const { fullSpeedMmSec, fullTurnRate } = hardware.geometry;
  /** The share of the drive's full speed or turn rate, for a speed in percent. */
  const ofFullSpeed = (speed: NepoExpr, full: number) =>
    `(min(max(${emitExpr(speed)}, -100), 100) * ${full} // 100)`;
  switch (stmt.kind) {
    case 'DriveActionStmt': {
      if (!hasDrive || stmt.distance || stmt.regulated === false) break;
      const sign = stmt.direction === 'BACKWARD' ? '-' : '';
      return `drive_base.drive(${sign}${ofFullSpeed(stmt.speed, fullSpeedMmSec)}, 0)`;
    }
    case 'TurnActionStmt': {
      if (!hasDrive) return null;
      if (stmt.angle || stmt.regulated === false) break;
      const sign = stmt.direction === 'RIGHT' ? '' : '-';
      return `drive_base.drive(0, ${sign}${ofFullSpeed(stmt.speed, fullTurnRate)})`;
    }
    // The helper drives the distance on its own, without `drive_straight`.
    case 'CurveActionStmt': {
      if (!hasDrive || !stmt.distance) break;
      const sign = stmt.direction === 'BACKWARD' ? '-' : '';
      return `${hardware.use('tank_drive_dist')}(${sign}${emitExpr(stmt.distance)}, ${emitExpr(stmt.speedLeft)}, ${emitExpr(stmt.speedRight)})`;
    }
    // The hub has neither a display nor a speaker; validation reports these blocks.
    case 'DisplayTextActionStmt':
    case 'DisplayImageActionStmt':
    case 'ClearDisplayActionStmt':
    case 'DisplaySetPixelActionStmt':
    case 'ToneActionStmt':
    case 'PlayNoteActionStmt':
      return null;
    default:
      break;
  }
  return pybricksStatement(stmt, hardware, emitExpr);
}
