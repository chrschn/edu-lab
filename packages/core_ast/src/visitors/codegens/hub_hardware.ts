/** What a program uses of a SPIKE hub, for the Python runtimes of both its firmwares. */
import type {
  ComponentType,
  ConfigComponentInstance,
  ConfigurationModel,
  MatrixSize,
} from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoProgram } from '../../ast/nodes.js';
import { sizedMatrixCode } from './images.js';
import { safePinToken } from './safe_codegen.js';

/** The configured wheel diameter in cm. */
export function wheelDiameterCm(config: ConfigurationModel): number {
  return config.wheelDiameterCm ?? 5.6;
}

/** The configured track width in cm. */
export function trackWidthCm(config: ConfigurationModel): number {
  return config.trackWidthCm ?? 11.5;
}

/** A helper function of the generated code, and the helpers it calls. */
export interface HelperCode<H extends string> {
  code: string;
  uses?: H[];
}

/** The helpers that a program calls, from a table whose order they are emitted in. */
export class HelperSet<H extends string> {
  /** Helper names; `string` so that the table's keys can be looked up. */
  private readonly helpers = new Set<string>();

  constructor(
    private readonly helperTable: Record<H, HelperCode<H>>,
    private readonly adapt: (code: string) => string = (code) => code,
  ) {}

  /** Records that the code calls the helper, and the helpers it calls in turn. */
  use(helper: H): string {
    for (const dependency of this.helperTable[helper].uses ?? []) this.use(dependency);
    this.helpers.add(helper);
    return helper;
  }

  /** The helpers the code calls, in the order of the table. */
  helperCode(): string[] {
    return Object.entries<HelperCode<H>>(this.helperTable)
      .filter(([name]) => this.helpers.has(name))
      .flatMap(([, helper]) => [this.adapt(helper.code), '']);
  }
}

/** The prefix of the variables of each sensor type, followed by the port. */
const SENSOR_PREFIXES: ReadonlyArray<readonly [ComponentType, string]> = [
  ['TOUCH', 'touch_sensor'],
  ['ULTRASONIC', 'ultrasonic_sensor'],
  ['COLOR', 'color_sensor'],
];

/** The motors, sensors and features of the hub that a program uses, and the helpers it calls. */
export class SpikeHubHardware<H extends string> extends HelperSet<H> {
  protected readonly motors = new Set<string>();
  protected readonly sensors = new Set<string>();
  protected readonly timers = new Set<string>();
  protected usesDrive = false;
  protected usesColours = false;
  protected usesButtons = false;
  protected usesGyro = false;
  protected usesGestures = false;
  protected usesSpeaker = false;
  /** Shows images, animations or single characters. */
  protected usesMatrix = false;

  constructor(
    program: NepoProgram,
    protected readonly config: ConfigurationModel,
    helperTable: Record<H, HelperCode<H>>,
    matrix: MatrixSize,
  ) {
    super(helperTable, (code) => sizedMatrixCode(code, matrix));
    forEachNode(program, (node) => {
      switch (node.kind) {
        case 'SensorExpr':
          this.noteSensor(node.sensorType, node.port, node.mode);
          break;
        case 'SensorResetStmt':
          this.noteSensor(node.sensorType, node.port, '');
          break;
        case 'MotorOnActionStmt':
        case 'MotorStopActionStmt':
          this.motors.add(node.port);
          break;
        case 'DriveActionStmt':
        case 'CurveActionStmt':
        case 'TurnActionStmt':
        case 'StopDriveStmt':
          this.usesDrive = this.driveMotors() !== undefined;
          break;
        case 'ColorConst':
        case 'LedOnActionStmt':
          this.usesColours = true;
          break;
        case 'ToneActionStmt':
        case 'PlayNoteActionStmt':
          this.usesSpeaker = true;
          break;
        case 'ImageConst':
        case 'ImageInvertExpr':
        case 'ImageShiftExpr':
        case 'DisplayImageActionStmt':
          this.usesMatrix = true;
          break;
        case 'DisplayTextActionStmt':
          if (node.mode === 'CHARACTER') this.usesMatrix = true;
          break;
      }
    });
  }

  private noteSensor(sensorType: string, port: string, mode: string): void {
    switch (sensorType) {
      case 'ENCODER':
        this.motors.add(port);
        break;
      case 'TIMER':
        this.timers.add(port);
        break;
      case 'KEYS':
        this.usesButtons = true;
        break;
      case 'GYRO':
        this.usesGyro = true;
        break;
      case 'GESTURE':
        this.usesGestures = true;
        break;
      default:
        this.sensors.add(port);
        if (sensorType === 'COLOR' && (mode === 'COLOUR' || mode === '')) this.usesColours = true;
    }
  }

  /** The variable of a motor, by its port. */
  motor(name: string): string {
    return `motor_${this.port(name)}`;
  }

  /** The variable of a sensor of the type, by its port. */
  sensor(name: string, type: ComponentType): string {
    const prefix = SENSOR_PREFIXES.find(([t]) => t === type)?.[1] ?? 'sensor';
    return `${prefix}_${this.port(name)}`;
  }

  timer(port: string): string {
    return `timer_${port.replace(/\W/g, '_')}`;
  }

  /** The ports of the drive's motors, if the robot has a drive with two motors. */
  driveMotors(): { left: string; right: string } | undefined {
    const drive = Object.values(this.config.components).find((c) =>
      isOfType(c, ['DIFFERENTIALDRIVE']),
    );
    // The drive names the ports of its motors, which the configuration validator checks.
    const left = drive?.connections.MOTOR_L;
    const right = drive?.connections.MOTOR_R;
    return left && right
      ? { left: safePinToken(left, 'A'), right: safePinToken(right, 'B') }
      : undefined;
  }

  /** The wheel diameter in cm, for distances driven by a motor. */
  wheelDiameterCm(): number {
    return wheelDiameterCm(this.config);
  }

  trackWidthCm(): number {
    return trackWidthCm(this.config);
  }

  /** The configured sensors the program reads, with their type. */
  protected usedSensors(): Array<{ name: string; type: ComponentType }> {
    const used: Array<{ name: string; type: ComponentType }> = [];
    for (const name of this.sensors) {
      const type = SENSOR_PREFIXES.find(([t]) => this.isType(name, t))?.[0];
      if (type) used.push({ name, type });
    }
    return used;
  }

  /** The configured motors the program uses. */
  protected usedMotors(): string[] {
    return [...this.motors].filter((name) => this.isType(name, 'MOTOR'));
  }

  protected port(name: string): string {
    return safePinToken(this.component(name)?.connections.PORT ?? name, 'A');
  }

  private isType(name: string, type: ComponentType): boolean {
    const comp = this.component(name);
    return comp !== undefined && isOfType(comp, [type]);
  }

  private component(name: string): ConfigComponentInstance | undefined {
    return (
      (Object.hasOwn(this.config.components, name) ? this.config.components[name] : undefined) ??
      Object.values(this.config.components).find((c) => c.name === name)
    );
  }
}
