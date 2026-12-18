/**
 * The `ev3dev` runtime of the Python generator: code for the `roberta.ev3` library that the
 * robertalab-ev3dev connector runs on the EV3, ported from the legacy lab's `Ev3PythonVisitor`.
 */
import type { Ev3Picture } from '@edulab/platforms';
import { EV3_PICTURE_DATA } from '@edulab/platforms';
import type { ComponentType, ConfigComponentInstance, ConfigurationModel } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import { pyString, safePinToken, safeTimerPort } from './safe_codegen.js';
import { forEachNode } from '../../ast/children.js';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import { EV3_COLOURS } from './colour_names.js';

/** The `Hal` factory of each sensor type, as in `Hal.makeTouchSensor`. */
const SENSOR_FACTORIES: ReadonlyArray<readonly [ComponentType, string]> = [
  ['TOUCH', 'TouchSensor'],
  ['COLOR', 'ColorSensor'],
  ['ULTRASONIC', 'UltrasonicSensor'],
  ['INFRARED', 'InfraredSensor'],
  ['GYRO', 'GyroSensor'],
  ['SOUND', 'SoundSensor'],
  ['COMPASS', 'CompassSensor'],
  ['HT_COLOR', 'HTColorSensorV2'],
  ['IRSEEKER', 'IRSeekerSensor'],
];

/**
 * The codes of the sensor's `IR-REMOTE` mode in which each remote button is pressed, alone or
 * with another: left is the red side, right the blue.
 */
const IR_REMOTE_CODES: Readonly<Record<string, string>> = {
  LEFT_UP: '(1, 5, 6, 10)',
  LEFT_DOWN: '(2, 7, 8, 10)',
  RIGHT_UP: '(3, 5, 7, 11)',
  RIGHT_DOWN: '(4, 6, 8, 11)',
  BEACON: '(9,)',
};

/** The sensor types the runtime reads, besides the keys. */
export const EV3DEV_SENSOR_TYPES: readonly string[] = [
  ...SENSOR_FACTORIES.map(([type]) => type),
  'IRREMOTE',
  'ENCODER',
  'TIMER',
];

/** The `Hal` factory of a motor by its `MOTOR_TYPE`; large motors are the default. */
const MOTOR_FACTORIES = {
  LARGE: 'LargeMotor',
  MEDIUM: 'MediumMotor',
  OTHER: 'OtherConsumer',
} as const;

/** Converts an expression to Python. */
type EmitExpr = (expr: NepoExpr) => string;

/** The configured components the generated code needs, by the names the program uses. */
export class Ev3devHardware {
  private readonly motors = new Set<string>();
  private readonly sensors = new Set<string>();
  private readonly pictures = new Set<Ev3Picture>();
  private voice: string | undefined;
  private usesIrRemote = false;

  constructor(
    program: NepoProgram,
    private readonly config: ConfigurationModel,
  ) {
    forEachNode(program, (node) => {
      switch (node.kind) {
        case 'SensorExpr':
          // Timers and keys are part of the brick; a timer's port is its number.
          if (node.sensorType === 'IRREMOTE') this.usesIrRemote = true;
          if (node.sensorType === 'ENCODER') this.motors.add(node.port);
          else if (node.sensorType !== 'TIMER' && node.sensorType !== 'KEYS') {
            this.sensors.add(node.port);
          }
          break;
        case 'SensorResetStmt':
          if (node.sensorType === 'ENCODER') this.motors.add(node.port);
          if (node.sensorType === 'GYRO') this.sensors.add(node.port);
          break;
        case 'ShowPictureActionStmt':
          this.pictures.add(node.picture);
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
          for (const side of ['LEFT', 'RIGHT'] as const) {
            const motor = this.driveMotor(side);
            if (motor) this.motors.add(motor);
          }
          break;
      }
    });
  }

  /** The port of the motor or sensor, the key under which `_brickConfiguration` holds it. */
  port(name: string): string {
    return safePinToken(this.component(name)?.connections.PORT ?? name, 'A');
  }

  /** The name of the first motor that drives the side, if one does. */
  driveMotor(side: 'LEFT' | 'RIGHT'): string | undefined {
    return Object.values(this.config.components).find(
      (c) => isOfType(c, ['MOTOR']) && String(c.properties.MOTOR_DRIVE ?? '') === side,
    )?.name;
  }

  isRegulated(motor: string): boolean {
    const comp = this.component(motor);
    return String(comp?.properties.MOTOR_REGULATION ?? 'TRUE') === 'TRUE' && !this.isOther(comp);
  }

  /** Makes the robot speak with the espeak voice until the program sets another language. */
  speakIn(voice: string): void {
    this.voice = voice;
  }

  /** `_brickConfiguration` and `hal`, with the used motors and sensors. */
  configurationLines(): string[] {
    const lines = [...this.pictureLines()];
    lines.push(
      '_brickConfiguration = {',
      `    'wheel-diameter': ${pythonFloat(this.config.wheelDiameterCm ?? 5.6)},`,
      `    'track-width': ${pythonFloat(this.config.trackWidthCm ?? 18)},`,
      "    'actors': {",
    );
    for (const name of this.motors) {
      const comp = this.component(name);
      if (!comp || !isOfType(comp, ['MOTOR'])) continue;
      const port = this.port(name);
      const reverse =
        String(comp.properties.MOTOR_REVERSE ?? 'OFF') === 'ON' && !this.isOther(comp);
      lines.push(
        `        ${pyString(port)}: Hal.make${motorFactory(comp)}(ev3dev.OUTPUT_${safePinToken(port, 'A')}, ` +
          `'${this.isRegulated(name) ? 'on' : 'off'}', '${reverse ? 'backward' : 'foreward'}'),`,
      );
    }
    lines.push('    },', "    'sensors': {");
    for (const name of this.sensors) {
      const comp = this.component(name);
      const factory = comp && SENSOR_FACTORIES.find(([type]) => isOfType(comp, [type]))?.[1];
      if (!factory) continue;
      const port = this.port(name);
      lines.push(
        `        ${pyString(port)}: Hal.make${factory}(ev3dev.INPUT_${safePinToken(port, '1')}),`,
      );
    }
    lines.push('    },', '}', 'hal = Hal(_brickConfiguration)');
    if (this.voice) lines.push(`hal.setLanguage("${this.voice}")`);
    // The runtime has no call for the remote; its mode gives a code per channel.
    if (this.usesIrRemote) {
      lines.push(
        'def ir_remote(port, channel, codes):',
        "    s = hal.cfg['sensors'][port]",
        "    if s.mode != 'IR-REMOTE':",
        "        s.mode = 'IR-REMOTE'",
        '    return s.value(channel - 1) in codes',
      );
    }
    return lines;
  }

  /** `predefinedImages` with the pictures the program shows, as the runtime's `drawPicture` reads them. */
  private pictureLines(): string[] {
    if (this.pictures.size === 0) return [];
    const literal = (picture: Ev3Picture) =>
      Array.from(
        atob(EV3_PICTURE_DATA[picture]),
        (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`,
      ).join('');
    return [
      'predefinedImages = {',
      ...[...this.pictures].map((picture) => `    '${picture}': u'${literal(picture)}',`),
      '}',
    ];
  }

  private component(name: string): ConfigComponentInstance | undefined {
    return (
      (Object.hasOwn(this.config.components, name) ? this.config.components[name] : undefined) ??
      Object.values(this.config.components).find((c) => c.name === name)
    );
  }

  private isOther(comp: ConfigComponentInstance | undefined): boolean {
    return comp ? motorFactory(comp) === MOTOR_FACTORIES.OTHER : false;
  }
}

/** A number as a Python float literal, as the legacy lab writes the wheel dimensions. */
function pythonFloat(value: number): string {
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

function motorFactory(comp: ConfigComponentInstance): string {
  const type = String(comp.properties.MOTOR_TYPE ?? 'LARGE');
  return type === 'MEDIUM' || type === 'OTHER' ? MOTOR_FACTORIES[type] : MOTOR_FACTORIES.LARGE;
}

/** The imports of the generated program. */
export const EV3DEV_IMPORTS: readonly string[] = [
  '#!/usr/bin/python3',
  'from roberta.ev3 import Hal',
  'from ev3dev import auto as ev3dev',
  'import math',
  'import random',
  'import time',
];

/**
 * Runs the program and shows an error on the brick until a key is pressed. The single underscore
 * keeps these apart from user functions, which have four.
 */
export const EV3DEV_MAIN: readonly string[] = [
  'def _main():',
  '    try:',
  '        _run()',
  '    except Exception as e:',
  "        hal.drawText('Error', 0, 0)",
  '        hal.drawText(e.__class__.__name__, 0, 1)',
  '        hal.drawText(str(e), 0, 2)',
  "        hal.drawText('Press any key', 0, 4)",
  "        while not hal.isKeyPressed('any'): hal.waitFor(500)",
  '        raise',
  '',
  "if __name__ == '__main__':",
  '    _main()',
];

/** A colour constant as the name the colour sensor returns, e.g. `'red'`. */
export function ev3devColour(hexValue: string): string {
  return `'${(EV3_COLOURS[hexValue.toUpperCase()] ?? 'NONE').toLowerCase()}'`;
}

/** The `Hal` call that reads the sensor, or `undefined` for sensors the runtime doesn't have. */
export function ev3devSensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  hardware: Ev3devHardware,
): string | undefined {
  const port = pyString(hardware.port(expr.port));
  const mode = expr.mode.toLowerCase();
  switch (expr.sensorType) {
    case 'TOUCH':
      return `hal.isPressed(${port})`;
    case 'ULTRASONIC':
      return expr.mode === 'PRESENCE'
        ? `hal.getUltraSonicSensorPresence(${port})`
        : `hal.getUltraSonicSensorDistance(${port})`;
    case 'COLOR': {
      const reads: Record<string, string> = {
        LIGHT: 'Red',
        AMBIENTLIGHT: 'Ambient',
        RGB: 'Rgb',
      };
      return `hal.getColorSensor${reads[expr.mode] ?? 'Colour'}(${port})`;
    }
    case 'INFRARED':
      return expr.mode === 'PRESENCE'
        ? // The sensor's headings are steps of 3°, turned into degrees as Pybricks does.
          `[v * 3 if i % 2 == 0 else v for i, v in enumerate(hal.getInfraredSensorSeek(${port}))]`
        : `hal.getInfraredSensorDistance(${port})`;
    case 'IRREMOTE':
      return `ir_remote(${port}, ${Number(expr.slot ?? 1)}, ${IR_REMOTE_CODES[expr.mode] ?? '()'})`;
    case 'GYRO':
      return `hal.getGyroSensorValue(${port}, '${mode === 'rate' ? 'rate' : 'angle'}')`;
    case 'COMPASS':
      return `hal.getHiTecCompassSensorValue(${port}, '${mode === 'compass' ? 'compass' : 'angle'}')`;
    case 'SOUND':
      return `hal.getSoundLevel(${port})`;
    case 'HT_COLOR': {
      const reads: Record<string, string> = {
        LIGHT: 'Light',
        AMBIENTLIGHT: 'Ambient',
        RGB: 'Rgb',
      };
      return `hal.getHiTecColorSensorV2${reads[expr.mode] ?? 'Colour'}(${port})`;
    }
    case 'IRSEEKER':
      // Modulated is the 1200 Hz light of IR beacons (`AC`), unmodulated any light (`DC`).
      return `hal.getHiTecIRSeekerSensorValue(${port}, '${expr.mode === 'UNMODULATED' ? 'DC' : 'AC'}')`;
    case 'ENCODER': {
      // The legacy runtime calls a rotation `rotation`, the blocks `ROTATIONS`.
      const tacho = mode.startsWith('rotation')
        ? 'rotation'
        : mode === 'distance'
          ? 'distance'
          : 'degree';
      return `hal.getMotorTachoValue(${port}, '${tacho}')`;
    }
    case 'TIMER':
      return `hal.getTimerValue(${safeTimerPort(expr.port)})`;
    default:
      return undefined;
  }
}

/** The `Hal` call that reads the power of a motor in percent. */
export function ev3devMotorPower(
  expr: Extract<NepoExpr, { kind: 'MotorGetPowerExpr' }>,
  hardware: Ev3devHardware,
): string {
  const regulation = hardware.isRegulated(expr.port) ? 'Regulated' : 'Unregulated';
  return `hal.get${regulation}MotorSpeed(${pyString(hardware.port(expr.port))})`;
}

/**
 * The code of a statement that the runtime implements differently from the other Python
 * runtimes; `null` for no code, `undefined` if the generic code fits.
 */
export function ev3devStatement(
  stmt: NepoStmt,
  hardware: Ev3devHardware,
  emitExpr: EmitExpr,
): string | null | undefined {
  /** The drive motors' ports as call arguments, or null if the robot has no drive. */
  const drive = (): string | null => {
    const left = hardware.driveMotor('LEFT');
    const right = hardware.driveMotor('RIGHT');
    return left && right ? `'${hardware.port(left)}', '${hardware.port(right)}'` : null;
  };
  /** A text argument: constants as they are, everything else converted with `str`. */
  const text = (expr: NepoExpr) =>
    expr.kind === 'StringConst' ? emitExpr(expr) : `str(${emitExpr(expr)})`;

  switch (stmt.kind) {
    case 'WaitTimeStmt':
      return `hal.waitFor(${emitExpr(stmt.durationMs)})`;
    case 'DriveActionStmt': {
      const motors = drive();
      if (!motors) return null;
      const direction = stmt.direction.toLowerCase();
      const speed = emitExpr(stmt.speed);
      return stmt.distance
        ? `hal.driveDistance(${motors}, False, '${direction}', ${speed}, ${emitExpr(stmt.distance)})`
        : `hal.regulatedDrive(${motors}, False, '${direction}', ${speed})`;
    }
    case 'TurnActionStmt': {
      const motors = drive();
      if (!motors) return null;
      const direction = stmt.direction.toLowerCase();
      const speed = emitExpr(stmt.speed);
      // The runtime turns regulated also for unregulated motors; it has no unregulated turn.
      return stmt.angle
        ? `hal.rotateDirectionAngle(${motors}, False, '${direction}', ${speed}, ${emitExpr(stmt.angle)})`
        : `hal.rotateDirectionRegulated(${motors}, False, '${direction}', ${speed})`;
    }
    case 'CurveActionStmt': {
      const left = hardware.driveMotor('LEFT');
      const right = hardware.driveMotor('RIGHT');
      if (!left || !right) return null;
      const distance = stmt.distance ? `, ${emitExpr(stmt.distance)}` : '';
      return (
        `hal.driveInCurve('${stmt.direction.toLowerCase()}', '${hardware.port(left)}', ` +
        `${emitExpr(stmt.speedLeft)}, '${hardware.port(right)}', ${emitExpr(stmt.speedRight)}${distance})`
      );
    }
    case 'StopDriveStmt': {
      const motors = drive();
      return motors ? `hal.stopMotors(${motors})` : null;
    }
    case 'MotorOnActionStmt': {
      const port = pyString(hardware.port(stmt.port));
      const regulation = hardware.isRegulated(stmt.port) ? 'Regulated' : 'Unregulated';
      const speed = emitExpr(stmt.speed);
      if (!stmt.durationValue) return `hal.turnOn${regulation}Motor(${port}, ${speed})`;
      const unit = stmt.durationMode === 'DEGREE' ? 'degree' : 'rotations';
      return `hal.rotate${regulation}Motor(${port}, ${speed}, '${unit}', ${emitExpr(stmt.durationValue)})`;
    }
    case 'MotorSetPowerActionStmt': {
      const regulation = hardware.isRegulated(stmt.port) ? 'Regulated' : 'Unregulated';
      return `hal.set${regulation}MotorSpeed(${pyString(hardware.port(stmt.port))}, ${emitExpr(stmt.power)})`;
    }
    case 'MotorStopActionStmt':
      return `hal.stopMotor(${pyString(hardware.port(stmt.port))}, '${stmt.mode === 'NONFLOAT' ? 'nonfloat' : 'float'}')`;
    case 'DisplayTextActionStmt': {
      const col = stmt.col ? emitExpr(stmt.col) : '0';
      const row = stmt.row ? emitExpr(stmt.row) : '0';
      return `hal.drawText(${text(stmt.text)}, ${col}, ${row})`;
    }
    case 'ClearDisplayActionStmt':
      return 'hal.clearDisplay()';
    case 'ToneActionStmt':
      return `hal.playTone(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)})`;
    case 'PlayNoteActionStmt':
      return `hal.playTone(float(${stmt.frequency}), float(${stmt.duration}))`;
    // Not supported on the EV3, see `pythonSupports`.
    case 'DisplayImageActionStmt':
    case 'LedOnActionStmt':
    case 'LedOffActionStmt':
      return null;
    default:
      return undefined;
  }
}
