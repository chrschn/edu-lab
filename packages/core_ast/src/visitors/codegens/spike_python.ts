/**
 * The `spike` runtime of the Python generator: code for the LEGO firmware of SPIKE Prime and
 * Robot Inventor hubs (the `spike` module of SPIKE 2), ported from the legacy lab's
 * `SpikePythonVisitor` and its helper methods.
 */
import type { ComponentType, ConfigurationModel } from '@edulab/protocol';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import type { HelperCode } from './hub_hardware.js';
import { SpikeHubHardware } from './hub_hardware.js';
import { SPIKE_COLOURS } from './colour_names.js';

/** Converts an expression to Python. */
type EmitExpr = (expr: NepoExpr) => string;

/** The sensor types the runtime reads. */
export const SPIKE_SENSOR_TYPES: readonly string[] = [
  'ULTRASONIC',
  'COLOR',
  'TOUCH',
  'GYRO',
  'ENCODER',
  'GESTURE',
  'TIMER',
  'KEYS',
];

/** The `spike` class of each sensor type. */
const SENSOR_CLASSES: Readonly<Partial<Record<ComponentType, string>>> = {
  TOUCH: 'ForceSensor',
  ULTRASONIC: 'DistanceSensor',
  COLOR: 'ColorSensor',
};

/** Helper functions of the generated code. */
export type SpikeHelper =
  | 'get_sample_ultrasonic'
  | 'set_status_light'
  | 'get_midi_from'
  | 'set_pixel'
  | 'get_pixel'
  | 'invert_image'
  | 'shift_image';

const SPIKE_HELPERS: Record<SpikeHelper, HelperCode<SpikeHelper>> = {
  get_sample_ultrasonic: {
    // Nothing in range is reported as 999 cm, as in the legacy lab.
    code: `def get_sample_ultrasonic(sensor):
    sample = sensor.get_distance_cm(False)
    return 999 if sample is None else sample`,
  },
  set_status_light: {
    code: `def set_status_light(color):
    hub.status_light.on('black' if color is None else color)`,
  },
  get_midi_from: {
    // The speaker plays the MIDI notes from 44 to 123.
    code: `def get_midi_from(frequency):
    midi = round(69 + math.log(frequency / 440, 2) * 12)
    return min(max(midi, 44), 123)`,
  },
  // Blocks use brightness 0 to 9, the hub percent: LEDs outside the display are ignored and read
  // as off, halves round up (Python's `round` rounds to even), as in the simulation.
  set_pixel: {
    code: `def set_pixel(x, y, brightness):
    x, y = int(x), int(y)
    if 0 <= x < 5 and 0 <= y < 5:
        hub.light_matrix.set_pixel(x, y, int(min(max(brightness, 0), 9) + 0.5) * 100 // 9)`,
  },
  get_pixel: {
    code: `def get_pixel(x, y):
    x, y = int(x), int(y)
    return int(hub.light_matrix.get_pixel(x, y) * 9 / 100 + 0.5) if 0 <= x < 5 and 0 <= y < 5 else 0`,
  },
  // The firmware's `Image` can't invert; its pixels are brightnesses from 0 to 9.
  invert_image: {
    code: `def invert_image(image):
    return Image(':'.join(''.join(str(9 - image.get_pixel(x, y)) for x in range(5)) for y in range(5)))`,
  },
  // Halves round up and negative counts shift the other way, as in the simulation.
  shift_image: {
    code: `def shift_image(image, direction, count):
    count = math.floor(min(max(count, -5), 5) + 0.5)
    dx, dy = {'up': (0, -count), 'down': (0, count), 'left': (-count, 0), 'right': (count, 0)}[direction]
    def level(x, y):
        return str(image.get_pixel(x, y)) if 0 <= x < 5 and 0 <= y < 5 else '0'
    return Image(':'.join(''.join(level(x - dx, y - dy) for x in range(5)) for y in range(5)))`,
  },
};

/** Runs the program; on an error the hub shows a sad face and the error ends the program. */
export const SPIKE_MAIN: readonly string[] = [
  'def main():',
  '    try:',
  '        run()',
  '    except Exception:',
  "        hub.light_matrix.show_image('SAD')",
  '        raise',
  '',
  'main()',
];

/** The orientations of the hub as `get_orientation` names them; left and right are swapped. */
const ORIENTATIONS: Readonly<Record<string, string>> = {
  FRONT: 'front',
  BACK: 'back',
  UP: 'up',
  DOWN: 'down',
  LEFT: 'rightside',
  RIGHT: 'leftside',
};

/** The gestures as `get_gesture` names them. */
const GESTURES: Readonly<Record<string, string>> = {
  TAPPED: 'tapped',
  SHAKE: 'shaken',
  FREEFALL: 'falling',
};

/** The motion sensor's angle about each axis. */
const ANGLES: Readonly<Record<string, string>> = {
  X: 'get_pitch_angle',
  Y: 'get_roll_angle',
  Z: 'get_yaw_angle',
};

/** What a program uses of the hub, and the `spike` code that sets it up. */
export class SpikeHardware extends SpikeHubHardware<SpikeHelper> {
  constructor(program: NepoProgram, config: ConfigurationModel) {
    super(program, config, SPIKE_HELPERS);
  }

  importLines(): string[] {
    const control = ['wait_for_seconds', 'wait_until', ...(this.timers.size > 0 ? ['Timer'] : [])];
    return [
      'import spike',
      'import math',
      'import random',
      `from spike.control import ${control.join(', ')}`,
      ...(this.usesMatrix ? ['import hub as _hub'] : []),
    ];
  }

  setupLines(): string[] {
    const lines: string[] = [];
    const drive = this.usesDrive ? this.driveMotors() : undefined;
    if (drive) {
      lines.push(
        `TRACKWIDTH = ${this.trackWidthCm()}`,
        `diff_drive = spike.MotorPair('${drive.left}', '${drive.right}')`,
        `diff_drive.set_motor_rotation(${this.wheelDiameterCm()} * math.pi, 'cm')`,
      );
    }
    for (const name of this.usedMotors()) {
      lines.push(`${this.motor(name)} = spike.Motor('${this.port(name)}')`);
    }
    for (const { name, type } of this.usedSensors()) {
      lines.push(
        `${this.sensor(name, type)} = spike.${SENSOR_CLASSES[type] ?? ''}('${this.port(name)}')`,
      );
    }
    if (this.usesMatrix) lines.push('display = _hub.display', 'Image = _hub.Image');
    for (const timer of this.timers) lines.push(`${this.timer(timer)} = Timer()`);
    lines.push('hub = spike.PrimeHub()');
    return lines;
  }
}

/** A colour constant as a colour name of the LEGO firmware. */
export function spikeColour(hexValue: string): string {
  return SPIKE_COLOURS[hexValue.toUpperCase()] ?? 'None';
}

/** An image as the firmware's `Image`, with brightnesses from 0 to 9 by row. */
export function spikeImage(grid: number[][]): string {
  return `Image('${grid.map((row) => row.join('')).join(':')}')`;
}

/** The MIDI note of a frequency in Hz. */
function midiNote(frequency: number): number {
  return Math.round(69 + Math.log2(frequency / 440) * 12);
}

/** The code that reads the sensor, or `undefined` for sensors the runtime doesn't have. */
export function spikeSensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  hardware: SpikeHardware,
): string | undefined {
  const { mode, port } = expr;
  switch (expr.sensorType) {
    case 'ULTRASONIC':
      return `${hardware.use('get_sample_ultrasonic')}(${hardware.sensor(port, 'ULTRASONIC')})`;
    case 'COLOR': {
      const sensor = hardware.sensor(port, 'COLOR');
      // The channels go up to 1024; they are read in percent.
      const channels: Readonly<Record<string, string>> = {
        LIGHT: `${sensor}.get_reflected_light()`,
        AMBIENTLIGHT: `${sensor}.get_ambient_light()`,
        REDCHANNEL: `(${sensor}.get_red() / 10.24)`,
        GREENCHANNEL: `(${sensor}.get_green() / 10.24)`,
        BLUECHANNEL: `(${sensor}.get_blue() / 10.24)`,
        RGB: `[int(v / 10.24) for v in ${sensor}.get_rgb_intensity()[:3]]`,
      };
      return channels[mode] ?? `${sensor}.get_color()`;
    }
    case 'TOUCH': {
      const sensor = hardware.sensor(port, 'TOUCH');
      return mode === 'FORCE' ? `${sensor}.get_force_percentage()` : `${sensor}.is_pressed()`;
    }
    case 'GYRO':
      return `hub.motion_sensor.${ANGLES[expr.slot ?? 'Z'] ?? ANGLES.Z}()`;
    case 'ENCODER': {
      const degrees = `${hardware.motor(port)}.get_degrees_counted()`;
      if (mode.startsWith('ROTATION')) return `(${degrees} / 360.0)`;
      if (mode === 'DISTANCE') {
        return `(${degrees} * math.pi * ${hardware.wheelDiameterCm()} / 360.0)`;
      }
      return degrees;
    }
    case 'GESTURE': {
      const orientation = ORIENTATIONS[mode];
      if (orientation) return `(hub.motion_sensor.get_orientation() == '${orientation}')`;
      return `(hub.motion_sensor.get_gesture() == '${GESTURES[mode] ?? 'tapped'}')`;
    }
    case 'TIMER':
      return `(${hardware.timer(port)}.now() * 1000)`;
    default:
      return undefined;
  }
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
  const power = (expr: NepoExpr) => `int(${emitExpr(expr)})`;
  const hasDrive = hardware.driveMotors() !== undefined;
  // Motor blocks without a regulation setting are regulated.
  const regulated = (node: { regulated?: boolean }) => node.regulated ?? true;
  /** Stops the motor or drive, braking or coasting. */
  const stop = (target: string, mode: 'FLOAT' | 'NONFLOAT' | undefined) => [
    `${target}.set_stop_action('${mode === 'NONFLOAT' ? 'brake' : 'coast'}')`,
    `${target}.stop()`,
  ];
  switch (stmt.kind) {
    case 'WaitTimeStmt':
      return [`wait_for_seconds(${emitExpr(stmt.durationMs)} / 1000)`];
    case 'DriveActionStmt': {
      if (!hasDrive) return null;
      const speed =
        stmt.direction === 'BACKWARD' ? `-(${emitExpr(stmt.speed)})` : emitExpr(stmt.speed);
      if (stmt.distance)
        return [`diff_drive.move(${emitExpr(stmt.distance)}, 'cm', 0, int(${speed}))`];
      return regulated(stmt)
        ? [`diff_drive.start(0, int(${speed}))`]
        : [`diff_drive.start_at_power(int(${speed}), 0)`];
    }
    case 'TurnActionStmt': {
      if (!hasDrive) return null;
      const steering = stmt.direction === 'LEFT' ? -100 : 100;
      if (stmt.angle) {
        // On the spot, each wheel moves along a circle with the track width as diameter.
        return [
          `diff_drive.move(${emitExpr(stmt.angle)} * math.pi / 360 * TRACKWIDTH, 'cm', ${steering}, ${power(stmt.speed)})`,
        ];
      }
      return regulated(stmt)
        ? [`diff_drive.start(${steering}, ${power(stmt.speed)})`]
        : [`diff_drive.start_at_power(${power(stmt.speed)}, ${steering})`];
    }
    case 'CurveActionStmt': {
      if (!hasDrive) return null;
      const sign = stmt.direction === 'BACKWARD' ? '-' : '';
      const left = power(stmt.speedLeft);
      const right = power(stmt.speedRight);
      if (stmt.distance) {
        return [
          `diff_drive.move_tank(${sign}(${emitExpr(stmt.distance)}), 'cm', ${left}, ${right})`,
        ];
      }
      const start = regulated(stmt) ? 'start_tank' : 'start_tank_at_power';
      return [`diff_drive.${start}(${sign}${left}, ${sign}${right})`];
    }
    case 'StopDriveStmt':
      return hasDrive ? stop('diff_drive', stmt.mode) : null;
    case 'MotorOnActionStmt': {
      const motor = hardware.motor(stmt.port);
      if (!stmt.durationValue) {
        return [`${motor}.${regulated(stmt) ? 'start' : 'start_at_power'}(${power(stmt.speed)})`];
      }
      const value = emitExpr(stmt.durationValue);
      switch (stmt.durationMode) {
        case 'DEGREE':
          return [`${motor}.run_for_degrees(${value}, ${power(stmt.speed)})`];
        case 'MILLISECONDS':
          return [`${motor}.run_for_seconds(${value} / 1000, ${power(stmt.speed)})`];
        default:
          return [`${motor}.run_for_rotations(${value}, ${power(stmt.speed)})`];
      }
    }
    case 'MotorStopActionStmt':
      return stop(hardware.motor(stmt.port), stmt.mode);
    case 'SensorResetStmt':
      switch (stmt.sensorType) {
        case 'TIMER':
          return [`${hardware.timer(stmt.port)}.reset()`];
        case 'ENCODER':
          return [`${hardware.motor(stmt.port)}.set_degrees_counted(0)`];
        case 'GYRO':
          return ['hub.motion_sensor.reset_yaw_angle()'];
        default:
          return null;
      }
    case 'DisplayTextActionStmt':
      return stmt.mode === 'CHARACTER'
        ? [`display.show(str(${emitExpr(stmt.text)}))`]
        : [`hub.light_matrix.write(str(${emitExpr(stmt.text)}))`];
    case 'DisplayImageActionStmt':
      // The display shows a list of images one after the other.
      return stmt.mode === 'ANIMATION'
        ? [`display.show(${emitExpr(stmt.image)})`]
        : [`display.show([${emitExpr(stmt.image)}])`];
    case 'ClearDisplayActionStmt':
      return ['hub.light_matrix.off()'];
    case 'DisplaySetPixelActionStmt':
      return [
        `${hardware.use('set_pixel')}(${emitExpr(stmt.x)}, ${emitExpr(stmt.y)}, ${emitExpr(stmt.brightness)})`,
      ];
    case 'LedOnActionStmt':
      return [
        `${hardware.use('set_status_light')}(${stmt.color ? emitExpr(stmt.color) : "'white'"})`,
      ];
    case 'LedOffActionStmt':
      return ['hub.status_light.off()'];
    case 'ToneActionStmt':
      return [
        `hub.speaker.beep(${hardware.use('get_midi_from')}(${emitExpr(stmt.frequency)}), ${emitExpr(stmt.duration)} / 1000)`,
      ];
    case 'PlayNoteActionStmt':
      return [`hub.speaker.beep(${midiNote(stmt.frequency)}, ${stmt.duration / 1000})`];
    default:
      return undefined;
  }
}
